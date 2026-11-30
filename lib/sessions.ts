import { type PoolClient } from "pg";
import { pool } from "./db";
import { type MatchSummaryData, type SessionData } from "./types";

type Database = Pick<PoolClient, "query">;

export async function getMatchSummaries(
  db: Database = pool,
): Promise<MatchSummaryData[]> {
  const { rows } = await db.query<MatchSummaryData>(`
    SELECT s.id AS "sessionID", s.status,
      COUNT(sp.player_id)::integer AS "playerCount",
      COALESCE(AVG(sp.game_score), 0)::double precision AS "averagePlayerScore"
    FROM sessions s
    LEFT JOIN session_players sp ON sp.session_id = s.id
    GROUP BY s.id
    ORDER BY s.date DESC, s.id
  `);
  return rows;
}

export async function getSession(
  id: string,
  db: Database = pool,
): Promise<SessionData | undefined> {
  const { rows } = await db.query<Omit<SessionData, "videoURL"> & { videoURL: string | null }>(
    `SELECT s.id AS "sessionID", to_char(s.date, 'YYYY-MM-DD') AS date,
      s.status, s.video_url AS "videoURL",
      COALESCE(
        json_agg(
          json_build_object(
            'playerID', p.id, 'name', p.name,
            'photoURL', p.photo_url, 'gameScore', sp.game_score
          ) ORDER BY sp.id
        ) FILTER (WHERE p.id IS NOT NULL),
        '[]'::json
      ) AS players
    FROM sessions s
    LEFT JOIN session_players sp ON sp.session_id = s.id
    LEFT JOIN players p ON p.id = sp.player_id
    WHERE s.id = $1
    GROUP BY s.id`,
    [id],
  );
  const session = rows[0];
  if (!session) return undefined;
  const { videoURL, ...details } = session;
  return videoURL === null ? details : { ...details, videoURL };
}

export async function updatePlayerScore(
  sessionID: string,
  playerID: string,
  gameScore: number,
  db: Database = pool,
): Promise<boolean> {
  const result = await db.query(
    `UPDATE session_players sp SET game_score = $3
     FROM sessions s
     WHERE sp.session_id = s.id AND s.id = $1
       AND sp.player_id = $2 AND s.status = 'active'`,
    [sessionID, playerID, gameScore],
  );
  return result.rowCount === 1;
}

export async function addDemoPlayer(
  sessionID: string,
  db: Database = pool,
): Promise<boolean> {
  const session = await getSession(sessionID, db);
  if (!session || session.status !== "active") return false;

  const names = ["Sarah", "Leisse", "Dom", "Alfie", "Dan", "Richard", "Lauren", "Joe"];
  const availableNames = names.filter(
    (name) => !session.players.some((player) => player.name === name),
  );
  if (availableNames.length === 0) return false;

  const name = availableNames[Math.floor(Math.random() * availableNames.length)];
  const playerID = `demo-${name.toLowerCase()}`;
  await db.query(
    "INSERT INTO players (id, name) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING",
    [playerID, name],
  );
  const result = await db.query(
    `INSERT INTO session_players (session_id, player_id, game_score)
     SELECT s.id, $2, 0 FROM sessions s
     WHERE s.id = $1 AND s.status = 'active'
       AND NOT EXISTS (
         SELECT 1 FROM session_players sp JOIN players p ON p.id = sp.player_id
         WHERE sp.session_id = s.id AND p.name = $3
       )
     ON CONFLICT (session_id, player_id) DO NOTHING`,
    [sessionID, playerID, name],
  );
  return result.rowCount === 1;
}
