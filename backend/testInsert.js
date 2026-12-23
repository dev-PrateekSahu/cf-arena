import pool from "./db.js";

async function testInsert() {
  try {
    const insertQuery = `
      INSERT INTO problems (contest_id, problem_index, name, rating, tags)
      VALUES ($1, $2, $3, $4, $5)
      ON CONFLICT (contest_id, problem_index) DO NOTHING;
    `;

    const values = [4, "A", "Watermelon", 800, ["brute force", "math"]];

    // 1. Insert the single test problem
    const insertRes = await pool.query(insertQuery, values);
    console.log("Rows inserted:", insertRes.rowCount);

    // 2. Read everything currently inside the problems table
    const selectRes = await pool.query("SELECT * FROM problems;");
    console.log("Current rows in database:", selectRes.rows);
  } catch (err) {
    console.error("Insert test failed:", err.message);
  } finally {
    // 3. Close the pool so the script exits cleanly
    await pool.end();
  }
}

testInsert();