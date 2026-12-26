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

    // 4. Permanent matches table (one row per battle)
    await pool.query(`
      CREATE TABLE IF NOT EXISTS matches (
        id SERIAL PRIMARY KEY,
        room_code VARCHAR(10),
        mode VARCHAR(20) NOT NULL DEFAULT 'lockout',
        is_ranked BOOLEAN NOT NULL DEFAULT FALSE,
        status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
        duration_minutes INT NOT NULL,
        started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        ends_at TIMESTAMPTZ NOT NULL,
        winner_id INT REFERENCES users(id) ON DELETE SET NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    // 5. Players participating in each match
    await pool.query(`
      CREATE TABLE IF NOT EXISTS match_participants (
        match_id INT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
        user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        score INT NOT NULL DEFAULT 0,
        elo_before INT NOT NULL,
        elo_after INT,
        PRIMARY KEY (match_id, user_id)
      );
    `);

    await pool.query(`
      CREATE INDEX IF NOT EXISTS idx_match_participants_user
      ON match_participants (user_id);
    `);

    // 6. Problems assigned to each match
    await pool.query(`
      CREATE TABLE IF NOT EXISTS match_problems (
        match_id INT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
        contest_id INT NOT NULL,
        problem_index VARCHAR(10) NOT NULL,
        points INT NOT NULL DEFAULT 100,
        solved_by_user_id INT REFERENCES users(id) ON DELETE SET NULL,
        solved_at TIMESTAMPTZ,
        PRIMARY KEY (match_id, contest_id, problem_index),
        FOREIGN KEY (contest_id, problem_index)
          REFERENCES problems(contest_id, problem_index)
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