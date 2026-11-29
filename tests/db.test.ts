import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { pool } from "../lib/db";
import { getMatchSummaries, getSession } from "../lib/sessions";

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
          { name: "First", photoURL: "profile.png", gameScore: 1 },
          { name: "Second", photoURL: "profile.png", gameScore: 2 },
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
