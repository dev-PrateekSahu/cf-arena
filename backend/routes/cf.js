import express from "express";
import pool from "../config/db.js";
import requireAuth from "../middleware/auth.js";

const router = express.Router();

router.post("/verify/start", requireAuth, async (req, res) => {
  try {
    if (!req.body) {
      return res.status(400).json({
        error: "Request body is missing. Send JSON with Content-Type: application/json",
      });
    }

    const rawHandle = req.body.cf_handle;

    // 1. Validate cf_handle input
    if (typeof rawHandle !== "string") {
      return res.status(400).json({
        error: "cf_handle is required and must be a string",
      });
    }

    const handle = rawHandle.trim();

    if (handle.length < 3 || handle.length > 50 || handle.includes(" ")) {
      return res.status(400).json({
        error: "Please provide a valid Codeforces handle (3-50 characters, no spaces)",
      });
    }

    // 2. Check if this logged-in user already verified a Codeforces handle
    const userRes = await pool.query(
      "SELECT cf_handle, cf_verified FROM users WHERE id = $1;",
      [req.user.userId]
    );

    if (userRes.rows.length === 0) {
      return res.status(404).json({
        error: "User account not found",
      });
    }

    if (userRes.rows[0].cf_verified === true) {
      return res.status(400).json({
        error: `Your account is already verified with handle: ${userRes.rows[0].cf_handle}`,
      });
    }

    // 3. Ask Codeforces API whether this handle actually exists
    const cfUrl = `https://codeforces.com/api/user.info?handles=${encodeURIComponent(handle)}`;
    let cfData;

    try {
      const cfRes = await fetch(cfUrl);
      cfData = await cfRes.json();
    } catch (fetchErr) {
      console.error("Failed to reach Codeforces API:", fetchErr.message);
      return res.status(502).json({
        error: "Could not reach Codeforces API right now. Please try again shortly",
      });
    }

    if (cfData.status !== "OK" || !Array.isArray(cfData.result) || cfData.result.length === 0) {
      return res.status(400).json({
        error: `Codeforces handle '${handle}' was not found`,
      });
    }

    // Use the exact official capitalization returned by Codeforces
    const canonicalHandle = cfData.result[0].handle;

    // 4. Make sure nobody else has already claimed this handle
    const takenRes = await pool.query(
      "SELECT id FROM users WHERE LOWER(cf_handle) = LOWER($1) AND cf_verified = TRUE;",
      [canonicalHandle]
    );

    if (takenRes.rows.length > 0) {
      return res.status(409).json({
        error: `Codeforces handle '${canonicalHandle}' is already linked to another account`,
      });
    }

    // 5. Pick 1 random problem from our PostgreSQL problems table
    const problemRes = await pool.query(`
      SELECT contest_id, problem_index, name
      FROM problems
      ORDER BY RANDOM()
      LIMIT 1;
    `);

    if (problemRes.rows.length === 0) {
      return res.status(500).json({
        error: "No problems found in database. Please run syncProblems.js first",
      });
    }

    const problem = problemRes.rows[0];

    // 6. Save (or overwrite) this user's pending 2-minute challenge in cf_verifications
    const upsertQuery = `
      INSERT INTO cf_verifications (user_id, cf_handle, contest_id, problem_index, started_at, expires_at)
      VALUES ($1, $2, $3, $4, NOW(), NOW() + INTERVAL '2 minutes')
      ON CONFLICT (user_id)
      DO UPDATE SET
        cf_handle = EXCLUDED.cf_handle,
        contest_id = EXCLUDED.contest_id,
        problem_index = EXCLUDED.problem_index,
        started_at = EXCLUDED.started_at,
        expires_at = EXCLUDED.expires_at
      RETURNING cf_handle, contest_id, problem_index, started_at, expires_at;
    `;

    const upsertValues = [
      req.user.userId,
      canonicalHandle,
      problem.contest_id,
      problem.problem_index,
    ];

    const challengeRes = await pool.query(upsertQuery, upsertValues);
    const challenge = challengeRes.rows[0];

    const problemUrl = `https://codeforces.com/contest/${challenge.contest_id}/problem/${challenge.problem_index}`;

    return res.status(200).json({
      message: "Verification challenge started",
      cf_handle: challenge.cf_handle,
      problem: {
        contest_id: challenge.contest_id,
        problem_index: challenge.problem_index,
        name: problem.name,
        url: problemUrl,
      },
      started_at: challenge.started_at,
      expires_at: challenge.expires_at,
      instructions:
        "Submit code that results in a COMPILATION_ERROR to the problem URL above within 2 minutes, then call POST /api/cf/verify/confirm.",
    });
  } catch (err) {
    console.error("Failed to start CF verification:", err.message);
    return res.status(500).json({
      error: "Internal server error while starting verification",
    });
  }
});


router.post("/verify/confirm", requireAuth, async (req, res) => {
  try {
    // 1. Load this user's pending challenge and check expiry using Neon's clock
    const challengeQuery = `
      SELECT
        cf_handle,
        contest_id,
        problem_index,
        started_at,
        expires_at,
        (NOW() > expires_at) AS is_expired
      FROM cf_verifications
      WHERE user_id = $1;
    `;
    const challengeRes = await pool.query(challengeQuery, [req.user.userId]);

    if (challengeRes.rows.length === 0) {
      return res.status(400).json({
        error: "No verification challenge in progress. Call POST /api/cf/verify/start first",
      });
    }

    const challenge = challengeRes.rows[0];

    // 2. If the 2-minute window already passed, remove the stale row and reject
    if (challenge.is_expired === true) {
      await pool.query("DELETE FROM cf_verifications WHERE user_id = $1;", [
        req.user.userId,
      ]);
      return res.status(400).json({
        error: "Verification challenge expired. Please call POST /api/cf/verify/start again",
      });
    }

    // 3. Fetch only the 10 most recent submissions for this handle from Codeforces
    const statusUrl = `https://codeforces.com/api/user.status?handle=${encodeURIComponent(
      challenge.cf_handle
    )}&from=1&count=10`;

    let cfData;
    try {
      const cfRes = await fetch(statusUrl);
      cfData = await cfRes.json();
    } catch (fetchErr) {
      console.error("Failed to fetch CF submissions:", fetchErr.message);
      return res.status(502).json({
        error: "Could not reach Codeforces API right now. Please try confirming again shortly",
      });
    }

    if (cfData.status !== "OK" || !Array.isArray(cfData.result)) {
      return res.status(502).json({
        error: "Codeforces API returned an unexpected response. Please try again",
      });
    }

    // 4. Convert challenge timestamps from milliseconds to Unix seconds with a 10s buffer
    const startedSec = Math.floor(new Date(challenge.started_at).getTime() / 1000);
    const expiresSec = Math.floor(new Date(challenge.expires_at).getTime() / 1000);
    const clockBufferSec = 10;

    let matchedSubmission = null;
    let isStillJudging = false;

    for (const sub of cfData.result) {
      if (!sub.problem) {
        continue;
      }

      const sameContest = sub.problem.contestId === challenge.contest_id;
      const sameIndex = sub.problem.index === challenge.problem_index;
      const withinWindow =
        sub.creationTimeSeconds >= startedSec - clockBufferSec &&
        sub.creationTimeSeconds <= expiresSec + clockBufferSec;

      if (sameContest && sameIndex && withinWindow) {
        if (sub.verdict === "COMPILATION_ERROR") {
          matchedSubmission = sub;
          break;
        } else if (sub.verdict === undefined || sub.verdict === "TESTING") {
          isStillJudging = true;
        }
      }
    }

    // 5. If no matching CE yet, keep the challenge alive in cf_verifications so user can retry
    if (matchedSubmission === null) {
      if (isStillJudging) {
        return res.status(400).json({
          error:
            "Your submission is still being judged on Codeforces. Wait 3-5 seconds and call /verify/confirm again",
        });
      }

      return res.status(400).json({
        error:
          "No matching COMPILATION_ERROR found within the time window. Submit broken C++ code to the assigned problem and try confirming again",
      });
    }

    // 6. Permanently link the verified handle to this user's account
    const updateQuery = `
      UPDATE users
      SET cf_handle = $1, cf_verified = TRUE
      WHERE id = $2
      RETURNING id, username, email, cf_handle, cf_verified, elo, created_at;
    `;
    const updateRes = await pool.query(updateQuery, [
      challenge.cf_handle,
      req.user.userId,
    ]);

    // 7. Clean up the completed verification challenge
    await pool.query("DELETE FROM cf_verifications WHERE user_id = $1;", [
      req.user.userId,
    ]);

    return res.status(200).json({
      message: `Codeforces handle '${challenge.cf_handle}' verified successfully!`,
      submission_id: matchedSubmission.id,
      user: updateRes.rows[0],
    });
  } catch (err) {
    if (err.code === "23505") {
      return res.status(409).json({
        error: "This Codeforces handle is already linked to another account",
      });
    }

    console.error("Failed to confirm CF verification:", err.message);
    return res.status(500).json({
      error: "Internal server error while confirming verification",
    });
  }
});

export default router;