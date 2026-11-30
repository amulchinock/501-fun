import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { pool } from "../lib/db";
import { addDemoPlayer, getMatchSummaries, getSession, updatePlayerScore } from "../lib/sessions";

test("PostgreSQL session queries", async (t) => {
  const client = await pool.connect();
  const id = `test-${randomUUID()}`;
  const emptyId = `${id}-empty`;
  try {
    await client.query("BEGIN");
    await client.query(
      `INSERT INTO sessions (id, date, status, video_url)
       VALUES ($1, '2026-01-02', 'active', 'https://example.com/video'),
              ($2, '2026-01-01', 'completed', NULL)`,
      [id, emptyId],
    );
    await client.query(
      "INSERT INTO players (id, name) VALUES ($1, 'First'), ($2, 'Second')",
      [`${id}-one`, `${id}-two`],
    );
    await client.query(
      `INSERT INTO session_players (session_id, player_id, game_score)
       VALUES ($1, $2, 1), ($1, $3, 2)`,
      [id, `${id}-one`, `${id}-two`],
    );

    await t.test("returns the requested session with ordered, numeric player data", async () => {
      assert.deepEqual(await getSession(id, client), {
        sessionID: id,
        date: "2026-01-02",
        status: "active",
        videoURL: "https://example.com/video",
        players: [
          { playerID: `${id}-one`, name: "First", photoURL: "profile.png", gameScore: 1 },
          { playerID: `${id}-two`, name: "Second", photoURL: "profile.png", gameScore: 2 },
        ],
      });
    });

    await t.test("calculates numeric counts and fractional averages", async () => {
      const summaries = await getMatchSummaries(client);
      assert.deepEqual(summaries.find((session) => session.sessionID === id), {
        sessionID: id,
        status: "active",
        playerCount: 2,
        averagePlayerScore: 1.5,
      });
      assert.deepEqual(summaries.find((session) => session.sessionID === emptyId), {
        sessionID: emptyId,
        status: "completed",
        playerCount: 0,
        averagePlayerScore: 0,
      });
    });

    await t.test("handles empty sessions and absent optional video URLs", async () => {
      assert.deepEqual(await getSession(emptyId, client), {
        sessionID: emptyId,
        date: "2026-01-01",
        status: "completed",
        players: [],
      });
    });

    await t.test("unknown and SQL-like IDs never return another session", async () => {
      assert.equal(await getSession(`${id}-missing`, client), undefined);
      assert.equal(await getSession("' OR 1=1 --", client), undefined);
    });

    await t.test("updates stored scores and calculated summaries", async () => {
      assert.equal(await updatePlayerScore(id, `${id}-one`, 22, client), true);
      const session = await getSession(id, client);
      assert.equal(session?.players[0].gameScore, 22);
      const summary = (await getMatchSummaries(client)).find((row) => row.sessionID === id);
      assert.equal(summary?.averagePlayerScore, 12);
      assert.equal(await updatePlayerScore(id, "missing-player", 5, client), false);
      assert.equal(await updatePlayerScore("missing-session", `${id}-one`, 5, client), false);
    });

    await t.test("does not update completed matches", async () => {
      await client.query(
        "INSERT INTO session_players (session_id, player_id, game_score) VALUES ($1, $2, 25)",
        [emptyId, `${id}-one`],
      );
      assert.equal(await updatePlayerScore(emptyId, `${id}-one`, 99, client), false);
      assert.equal((await getSession(emptyId, client))?.players[0].gameScore, 25);
    });

    await t.test("adds demo players without duplicates or changing existing scores", async () => {
      for (let count = 0; count < 8; count++) {
        assert.equal(await addDemoPlayer(id, client), true);
      }
      assert.equal(await addDemoPlayer(id, client), false);
      const session = await getSession(id, client);
      assert.equal(session?.players.length, 10);
      assert.equal(new Set(session?.players.map((player) => player.name)).size, 10);
      assert.equal(session?.players[0].gameScore, 22);
      assert.ok(session?.players.slice(2).every((player) => player.gameScore === 0));
    });

    await t.test("does not add demo players to completed or missing sessions", async () => {
      assert.equal(await addDemoPlayer(emptyId, client), false);
      assert.equal(await addDemoPlayer("missing-session", client), false);
      assert.equal((await getSession(emptyId, client))?.players.length, 1);
    });

    await t.test("enforces nonnegative scores", async () => {
      await client.query("SAVEPOINT invalid_score");
      await assert.rejects(
        client.query(
          "UPDATE session_players SET game_score = -1 WHERE session_id = $1",
          [id],
        ),
        { code: "23514" },
      );
      await client.query("ROLLBACK TO SAVEPOINT invalid_score");
    });
  } finally {
    await client.query("ROLLBACK");
    client.release();
    await pool.end();
  }
});
