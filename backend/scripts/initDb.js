import pool from "../config/db.js";

async function initDb() {
  try {
    // 1. Problems table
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

    // 2. Users table 
    await pool.query(`
      CREATE TABLE IF NOT EXISTS users (
        id SERIAL PRIMARY KEY,
        username VARCHAR(50) UNIQUE NOT NULL,
        email VARCHAR(255) UNIQUE NOT NULL,
        password_hash TEXT NOT NULL,
        cf_handle VARCHAR(50) UNIQUE,
        cf_verified BOOLEAN NOT NULL DEFAULT FALSE,
        elo INT NOT NULL DEFAULT 1200,
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      );
    `);

    // 3. Pending Codeforces handle verification challenges
    await pool.query(`
      CREATE TABLE IF NOT EXISTS cf_verifications (
        user_id INT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        cf_handle VARCHAR(50) NOT NULL,
        contest_id INT NOT NULL,
        problem_index VARCHAR(10) NOT NULL,
        started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        expires_at TIMESTAMPTZ NOT NULL
      );
    `);

    console.log("All tables and indexes are ready!");
  } catch (err) {
    console.error("Failed to initialize database:", err.message);
  } finally {
    await pool.end();
  }
}

initDb();