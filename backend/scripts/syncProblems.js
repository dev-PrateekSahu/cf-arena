import pool from "../config/db.js";

const CF_PROBLEMSET_URL = "https://codeforces.com/api/problemset.problems";
const BATCH_SIZE = 500;

async function syncAllProblems() {
  try {
    console.log("Fetching full problemset from Codeforces API...");
    const res = await fetch(CF_PROBLEMSET_URL);
    const data = await res.json();

    if (data.status !== "OK" || !data.result?.problems) {
      throw new Error(`Codeforces API error: ${data.comment || "Invalid response"}`);
    }

    // Deduplicate by contestId-index to keep batch ON CONFLICT upserts safe
    const uniqueMap = new Map();
    for (const prob of data.result.problems) {
      if (!prob.contestId || !prob.index || !prob.name) continue;
      const key = `${prob.contestId}-${prob.index}`;
      uniqueMap.set(key, {
        contestId: prob.contestId,
        index: prob.index,
        name: prob.name,
        rating: prob.rating ?? null,
        tags: Array.isArray(prob.tags) ? prob.tags : [],
      });
    }

    const problems = Array.from(uniqueMap.values());
    console.log(`Fetched ${problems.length} unique problems. Upserting in batches of ${BATCH_SIZE}...`);

    let synced = 0;

    for (let i = 0; i < problems.length; i += BATCH_SIZE) {
      const batch = problems.slice(i, i + BATCH_SIZE);
      const values = [];
      const placeholders = [];

      for (let j = 0; j < batch.length; j++) {
        const p = batch[j];
        const base = j * 5;
        placeholders.push(`($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5})`);
        values.push(p.contestId, p.index, p.name, p.rating, p.tags);
      }

      const query = `
        INSERT INTO problems (contest_id, problem_index, name, rating, tags)
        VALUES ${placeholders.join(", ")}
        ON CONFLICT (contest_id, problem_index)
        DO UPDATE SET
          name = EXCLUDED.name,
          rating = EXCLUDED.rating,
          tags = EXCLUDED.tags;
      `;

      await pool.query(query, values);
      synced += batch.length;
      console.log(`Progress: ${synced} / ${problems.length}`);
    }

    console.log(`Done! Synced ${synced} problems into PostgreSQL.`);
  } catch (err) {
    console.error("Failed to sync problems:", err.message);
  } finally {
    await pool.end();
  }
}

syncAllProblems();