import express from "express";
import { WebSocket, WebSocketServer } from "ws";
import { type ErrorRequestHandler } from "express";
import { pool } from "./db";
import { addDemoPlayer, getMatchSummaries, getSession, updatePlayerScore } from "./sessions";
import { type SessionData } from "./types";

const app = express();
const port = Number(process.env.PORT ?? 3001);
const subscriptions = new Map<WebSocket, string>();

function broadcastSession(session: SessionData) {
  const message = JSON.stringify(session);
  for (const [socket, sessionID] of subscriptions) {
    if (sessionID === session.sessionID && socket.readyState === WebSocket.OPEN) {
      socket.send(message);
    }
  }
}

app.use(express.json());

app.get("/", (_req, res) => {
  res.json({ message: "Welcome to the API" });
});

app.get("/health", async (_req, res) => {
  try {
    await pool.query("SELECT 1");
    res.json({ status: "ok", database: "connected" });
  } catch {
    res.status(503).json({ status: "unavailable", database: "disconnected" });
  }
});

app.get("/match-summaries", async (_req, res) => {
  res.json(await getMatchSummaries());
});

app.get("/sessions/:id", async (req, res) => {
  const session = await getSession(req.params.id);
  if (!session) {
    res.status(404).json({ error: "Session not found" });
    return;
  }
  res.json(session);
});

app.patch("/sessions/:sessionID/players/:playerID", async (req, res) => {
  const gameScore: unknown = req.body?.gameScore;
  if (typeof gameScore !== "number" || !Number.isInteger(gameScore)
      || gameScore < 0 || gameScore > 2147483647) {
    res.status(400).json({ error: "Score must be a whole number between 0 and 2147483647" });
    return;
  }

  const { sessionID, playerID } = req.params;
  const session = await getSession(sessionID);
  if (!session || !session.players.some((player) => player.playerID === playerID)) {
    res.status(404).json({ error: "Session or player not found" });
    return;
  }
  if (session.status === "completed") {
    res.status(409).json({ error: "Completed matches cannot be edited" });
    return;
  }
  if (!await updatePlayerScore(sessionID, playerID, gameScore)) {
    res.status(409).json({ error: "Match is no longer editable" });
    return;
  }

  const updatedSession = await getSession(sessionID);
  if (!updatedSession) {
    res.status(404).json({ error: "Session not found" });
    return;
  }
  broadcastSession(updatedSession);
  res.json(updatedSession);
});

app.use((_req, res) => {
  res.status(404).json({ error: "Not found" });
});

const handleError: ErrorRequestHandler = (error, _req, res, next) => {
  if (res.headersSent) {
    next(error);
    return;
  }
  if (error instanceof SyntaxError && "status" in error && error.status === 400) {
    res.status(400).json({ error: "Invalid JSON" });
    return;
  }
  // Do not expose SQL, connection details or credentials to clients.
  console.error("API request failed.");
  res.status(500).json({ error: "Internal server error" });
};
app.use(handleError);

const server = app.listen(port, () => {
  console.log(`API listening on http://localhost:${port}`);
  console.log(`WebSocket listening on ws://localhost:${port}`);
});

const wss = new WebSocketServer({
  server,
  path: "/live-session",
  maxPayload: 1024 * 1024,
});

wss.on("connection", (socket) => {
  socket.on("close", () => subscriptions.delete(socket));
  socket.on("error", (error) => {
    console.error("WebSocket connection error:", error);
  });

  // A client subscribes once; subsequent updates come from saved changes.
  socket.once("message", (data, isBinary) => {
    if (isBinary) {
      socket.close(1008, "A JSON session message is required");
      return;
    }

    void (async () => {
      let id: unknown;

      try {
        id = (JSON.parse(data.toString()) as { sessionID?: unknown })?.sessionID;
      } catch {
        socket.close(1008, "Invalid session message");
        return;
      }

      if (typeof id !== "string") {
        socket.close(1008, "A session ID is required");
        return;
      }

      // Register before loading, so an edit during the query is not missed.
      subscriptions.set(socket, id);
      const matchData = await getSession(id);
      
      if (!matchData) {
        socket.close(1008, "Session not found");
        return;
      }

      if (socket.readyState !== WebSocket.OPEN) return;

      socket.send(JSON.stringify(matchData));
    })().catch(() => {
      socket.close(1011, "Unable to load session");
    });
  });
});

wss.on("error", (error) => {
  console.error("WebSocket server error:", error);
});

// One timer per API process, not per viewer. Scores remain manually editable.
let addingPlayers = false;
const joinTimer = setInterval(async () => {
  if (addingPlayers) return;
  addingPlayers = true;
  try {
    for (const sessionID of new Set(subscriptions.values())) {
      if (await addDemoPlayer(sessionID)) {
        const session = await getSession(sessionID);
        if (session) broadcastSession(session);
      }
    }
  } catch {
    console.error("Unable to add a demo player.");
  } finally {
    addingPlayers = false;
  }
}, 10000);

function shutdown() {
  clearInterval(joinTimer);
  for (const socket of wss.clients) socket.terminate();
  wss.close();
  server.close(() => {
    void pool.end();
  });
}

process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);
