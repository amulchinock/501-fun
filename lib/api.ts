import express from "express";
import { WebSocket, WebSocketServer } from "ws";
import { type ErrorRequestHandler } from "express";
import { pool } from "./db";
import { getMatchSummaries, getSession } from "./sessions";

const app = express();
const port = Number(process.env.PORT ?? 3001);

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

app.use((_req, res) => {
  res.status(404).json({ error: "Not found" });
});

const handleError: ErrorRequestHandler = (error, _req, res, next) => {
  if (res.headersSent) {
    next(error);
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
  let timer: ReturnType<typeof setInterval> | undefined;
  socket.on("close", () => clearInterval(timer));
  socket.on("error", (error) => {
    console.error("WebSocket connection error:", error);
  });

  // Each connection runs an independent demo, not a shared gameplay engine.
  socket.once("message", (data, isBinary) => {
    if (isBinary) {
      socket.close(1008, "A JSON session message is required");
      return;
    }

    // The client supplies only the session ID; stored data is authoritative.
    // Simulation changes remain in memory and never write to PostgreSQL.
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

      const matchData = await getSession(id);
      
      if (!matchData) {
        socket.close(1008, "Session not found");
        return;
      }

      if (socket.readyState !== WebSocket.OPEN) return;

      timer = setInterval(() => {
        const names = ["Sarah", "Leisse", "Dom", "Alfie", "Dan", "Richard", "Lauren", "Joe"];
        const availableNames = names.filter(
          (name) => !matchData.players.some((player) => player.name === name),
        );

        if (matchData.status === "active") {
          if (matchData.players.length > 0) {
            matchData.players[Math.floor(Math.random() * matchData.players.length)].gameScore++;
          }

          // Roughly a 4% chance of a new demo player joining.
          if (Math.random() < 0.04 && availableNames.length > 0) {
            matchData.players.push({
              gameScore: 0,
              photoURL: "profile.png",
              name: availableNames[Math.floor(Math.random() * availableNames.length)],
            });
          }
        }

        if (socket.readyState === WebSocket.OPEN) {
          socket.send(JSON.stringify(matchData));
        }
      }, 2000);
    })().catch(() => {
      socket.close(1011, "Unable to load session");
    });
  });
});

wss.on("error", (error) => {
  console.error("WebSocket server error:", error);
});

function shutdown() {
  for (const socket of wss.clients) socket.terminate();
  wss.close();
  server.close(() => {
    void pool.end();
  });
}

process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);
