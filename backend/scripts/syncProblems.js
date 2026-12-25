import pool from "../config/db.js";

async function syncProblems() {
  const url = "https://codeforces.com/api/problemset.problems";

  try {
    // 1. Fetch all problems from Codeforces API
    console.log("Fetching problems from Codeforces...");
    const res = await fetch(url);
    const data = await res.json();

    if (data.status !== "OK") {
      console.error("CF API Error:", data.comment);
      return;
    }

    // 2. Keep only problems that have a contestId, index, and rating
    const ratedProblems = data.result.problems.filter((p) => {
      if (
        p.contestId !== undefined &&
        p.index !== undefined &&
        p.rating !== undefined
      ) {
        return true;
      } else {
        return false;
      }
    });

    // Take just the first 50 for now so the loop finishes quickly
    const problemsToSave = ratedProblems.slice(0, 50);
    console.log(`Saving ${problemsToSave.length} problems into PostgreSQL...`);

    // 3. Upsert query: insert if new, update if (contest_id, problem_index) already exists
    const upsertQuery = `
      INSERT INTO problems (contest_id, problem_index, name, rating, tags)
      VALUES ($1, $2, $3, $4, $5)
      ON CONFLICT (contest_id, problem_index)
      DO UPDATE SET
        name = EXCLUDED.name,
        rating = EXCLUDED.rating,
        tags = EXCLUDED.tags;
    `;

    // 4. Loop through each problem and save it one by one
    for (const p of problemsToSave) {
      let tags = [];
      if (Array.isArray(p.tags)) {
        tags = p.tags;
      }

      const values = [p.contestId, p.index, p.name, p.rating, tags];
      await pool.query(upsertQuery, values);
    }

    // 5. Check total problems now stored in Neon PostgreSQL
    const countRes = await pool.query("SELECT COUNT(*) FROM problems;");
    console.log("Sync complete! Total problems in DB:", countRes.rows[0].count);
  } catch (err) {
    console.error("Sync failed:", err.message);
  } finally {
    await pool.end();
  }
}

syncProblems();