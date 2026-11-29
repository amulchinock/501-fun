import { pool } from "../lib/db";

async function seed(): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(`
      INSERT INTO sessions (id, date, status, video_url)
      VALUES
        ('abc-123', '2012-01-01', 'active',
         'https://www.youtube-nocookie.com/embed/vnCVVL7blZU?si=uuSLl_vcmJyqmI_j'),
        ('abc-124', '2012-01-02', 'active', NULL),
        ('abc-125', '2012-01-03', 'completed',
         'https://www.youtube-nocookie.com/embed/vnCVVL7blZU?si=uuSLl_vcmJyqmI_j')
      ON CONFLICT (id) DO NOTHING
    `);
    await client.query(`
      INSERT INTO players (id, name, photo_url)
      VALUES
        ('demo-alex', 'Alex', 'profile.png'),
        ('demo-john', 'John', 'profile.png'),
        ('demo-sarah', 'Sarah', 'profile.png'),
        ('demo-dom', 'Dom', 'profile.png'),
        ('demo-lauren', 'Lauren', 'profile.png'),
        ('demo-joey', 'Joey', 'profile.png'),
        ('demo-monica', 'Monica', 'profile.png')
      ON CONFLICT (id) DO NOTHING
    `);
    await client.query(`
      INSERT INTO session_players (session_id, player_id, game_score)
      VALUES
        ('abc-123', 'demo-alex', 0),
        ('abc-123', 'demo-john', 15),
        ('abc-124', 'demo-sarah', 5),
        ('abc-124', 'demo-dom', 10),
        ('abc-124', 'demo-lauren', 15),
        ('abc-125', 'demo-joey', 22),
        ('abc-125', 'demo-monica', 25)
      ON CONFLICT (session_id, player_id) DO NOTHING
    `);
    await client.query("COMMIT");
    console.log("Demo data seeded; existing records were left unchanged.");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

seed()
  .catch(() => {
    console.error("Database seed failed. Check database availability and run db:migrate first.");
    process.exitCode = 1;
  })
  .finally(() => pool.end());
