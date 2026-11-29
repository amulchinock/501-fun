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
            'name', p.name, 'photoURL', p.photo_url, 'gameScore', sp.game_score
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
