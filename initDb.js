import pool from "./db.js";

async function initDb() {
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS problems (
        contest_id INT NOT NULL,
        problem_index VARCHAR(10) NOT NULL,
        name TEXT NOT NULL,
        rating INT,
        tags TEXT[] NOT NULL DEFAULT '{}',
        PRIMARY KEY (contest_id, problem_index)
      );
    `);

    await pool.query(`
      CREATE INDEX IF NOT EXISTS idx_problems_rating
      ON problems (rating);
    `);

    await pool.query(`
      CREATE INDEX IF NOT EXISTS idx_problems_tags
      ON problems USING GIN (tags);
    `);

    console.log("problems table and indexes created!");
  } catch (err) {
    console.error("Failed to create table:", err.message);
  } finally {
    await pool.end();
  }
}

initDb();