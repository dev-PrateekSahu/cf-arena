import pool from "../config/db.js";
import redis from "../config/redis.js";
import { getIO } from "../config/socket.js";
import { getRecentAcceptedSubmissions } from "./cfService.js";

const SYNC_COOLDOWN_SECONDS = 5;
const ELO_K_FACTOR = 32;

// Standard Elo calculation: actualScore is 1 (win), 0.5 (draw), or 0 (loss)
function calculateNewElo(ratingA, ratingB, actualScoreA) {
  const expectedA = 1 / (1 + Math.pow(10, (ratingB - ratingA) / 400));
  return Math.max(100, Math.round(ratingA + ELO_K_FACTOR * (actualScoreA - expectedA)));
}

export async function getMatchDetails(matchId) {
  const matchRes = await pool.query(
    `
      SELECT id, room_code, mode, is_ranked, status, duration_minutes, started_at, ends_at, winner_id
      FROM matches
      WHERE id = $1;
    `,
    [matchId]
  );

  if (matchRes.rows.length === 0) {
    return null;
  }

  const match = matchRes.rows[0];

  const playersRes = await pool.query(
    `
      SELECT
        mp.user_id AS id,
        u.username,
        u.cf_handle,
        mp.score,
        mp.elo_before,
        mp.elo_after
      FROM match_participants mp
      JOIN users u ON u.id = mp.user_id
      WHERE mp.match_id = $1
      ORDER BY mp.score DESC, mp.user_id ASC;
    `,
    [matchId]
  );

  const problemsRes = await pool.query(
    `
      SELECT
        mp.contest_id,
        mp.problem_index,
        p.name,
        p.rating,
        p.tags,
        mp.points,
        mp.solved_by_user_id,
        u.username AS solved_by_username,
        mp.solved_at
      FROM match_problems mp
      JOIN problems p
        ON p.contest_id = mp.contest_id
       AND p.problem_index = mp.problem_index
      LEFT JOIN users u
        ON u.id = mp.solved_by_user_id
      WHERE mp.match_id = $1
      ORDER BY mp.points ASC, mp.contest_id ASC, mp.problem_index ASC;
    `,
    [matchId]
  );

  const remainingSeconds =
    match.status === "ACTIVE"
      ? Math.max(0, Math.floor((new Date(match.ends_at).getTime() - Date.now()) / 1000))
      : 0;

  return {
    ...match,
    remainingSeconds: remainingSeconds,
    players: playersRes.rows,
    problems: problemsRes.rows.map((prob) => ({
      ...prob,
      url: `https://codeforces.com/contest/${prob.contest_id}/problem/${prob.problem_index}`,
    })),
  };
}

export async function syncMatch(matchId, { skipCooldown = false } = {}) {
  // 1. Load match
  const matchRes = await pool.query(
    `
      SELECT id, room_code, mode, is_ranked, status, started_at, ends_at
      FROM matches
      WHERE id = $1;
    `,
    [matchId]
  );

  if (matchRes.rows.length === 0) {
    return { notFound: true };
  }

  const match = matchRes.rows[0];

  if (match.status !== "ACTIVE") {
    const finishedMatch = await getMatchDetails(matchId);
    return {
      alreadyFinished: true,
      newSolvesCount: 0,
      matchFinished: true,
      match: finishedMatch,
    };
  }

  // 2. Apply 5-second Redis cooldown for manual clicks (skipped by background worker)
  const cooldownKey = `match:sync:cooldown:${matchId}`;
  if (!skipCooldown) {
    const lockAcquired = await redis.set(cooldownKey, "1", "EX", SYNC_COOLDOWN_SECONDS, "NX");
    if (lockAcquired === null) {
      const currentMatch = await getMatchDetails(matchId);
      return {
        throttled: true,
        newSolvesCount: 0,
        matchFinished: false,
        match: currentMatch,
      };
    }
  }

  // 3. Load participants and currently unsolved problems
  const playersRes = await pool.query(
    `
      SELECT mp.user_id, u.cf_handle
      FROM match_participants mp
      JOIN users u ON u.id = mp.user_id
      WHERE mp.match_id = $1;
    `,
    [matchId]
  );

  const unsolvedRes = await pool.query(
    `
      SELECT contest_id, problem_index, points
      FROM match_problems
      WHERE match_id = $1 AND solved_by_user_id IS NULL;
    `,
    [matchId]
  );

  const unsolvedMap = new Map();
  for (const prob of unsolvedRes.rows) {
    unsolvedMap.set(`${prob.contest_id}-${prob.problem_index}`, prob);
  }

  // 4. Fetch recent AC submissions from Codeforces
  const startSec = Math.floor(new Date(match.started_at).getTime() / 1000);
  const endMs = new Date(match.ends_at).getTime();
  const endSec = Math.floor(endMs / 1000);

  const candidateClaims = [];

  if (unsolvedMap.size > 0) {
    try {
      for (const player of playersRes.rows) {
        if (!player.cf_handle) continue;

        const recentAccepted = await getRecentAcceptedSubmissions(player.cf_handle, 20);
        for (const sub of recentAccepted) {
          if (
            unsolvedMap.has(sub.problemKey) &&
            sub.creationTimeSeconds >= startSec &&
            sub.creationTimeSeconds <= endSec
          ) {
            candidateClaims.push({
              problemKey: sub.problemKey,
              contestId: sub.contestId,
              problemIndex: sub.problemIndex,
              userId: player.user_id,
              solvedAtSec: sub.creationTimeSeconds,
            });
          }
        }
      }
    } catch (cfErr) {
      if (!skipCooldown) {
        await redis.del(cooldownKey);
      }
      const err = new Error(cfErr.message);
      err.code = "CF_API_ERROR";
      throw err;
    }
  }

  // 5. Sort earliest-first and keep only the first solver per problem
  candidateClaims.sort((a, b) => a.solvedAtSec - b.solvedAtSec);

  const winningClaims = [];
  const claimedKeys = new Set();
  for (const claim of candidateClaims) {
    if (!claimedKeys.has(claim.problemKey)) {
      claimedKeys.add(claim.problemKey);
      winningClaims.push(claim);
    }
  }

  // 6. Apply points, finalize match, and update Elo atomically
  const client = await pool.connect();
  let newSolvesCount = 0;
  let matchFinished = false;

  try {
    await client.query("BEGIN");

    for (const claim of winningClaims) {
      const updateProbRes = await client.query(
        `
          UPDATE match_problems
          SET solved_by_user_id = $1, solved_at = $2
          WHERE match_id = $3
            AND contest_id = $4
            AND problem_index = $5
            AND solved_by_user_id IS NULL
          RETURNING points;
        `,
        [
          claim.userId,
          new Date(claim.solvedAtSec * 1000),
          matchId,
          claim.contestId,
          claim.problemIndex,
        ]
      );

      if (updateProbRes.rows.length === 1) {
        const awardedPoints = updateProbRes.rows[0].points;
        await client.query(
          `
            UPDATE match_participants
            SET score = score + $1
            WHERE match_id = $2 AND user_id = $3;
          `,
          [awardedPoints, matchId, claim.userId]
        );
        newSolvesCount++;
      }
    }

    const remainingRes = await client.query(
      `
        SELECT COUNT(*)::int AS remaining
        FROM match_problems
        WHERE match_id = $1 AND solved_by_user_id IS NULL;
      `,
      [matchId]
    );

    const remainingUnsolved = remainingRes.rows[0].remaining;
    const isTimeUp = Date.now() >= endMs;

    if (remainingUnsolved === 0 || isTimeUp) {
      const finalScoresRes = await client.query(
        `
          SELECT user_id, score, elo_before
          FROM match_participants
          WHERE match_id = $1
          ORDER BY score DESC, user_id ASC;
        `,
        [matchId]
      );

      let winnerId = null;
      if (
        finalScoresRes.rows.length >= 2 &&
        finalScoresRes.rows[0].score > finalScoresRes.rows[1].score
      ) {
        winnerId = finalScoresRes.rows[0].user_id;
      }

      const finishRes = await client.query(
        `
          UPDATE matches
          SET status = 'FINISHED', winner_id = $1
          WHERE id = $2 AND status = 'ACTIVE'
          RETURNING id;
        `,
        [winnerId, matchId]
      );

      if (finishRes.rows.length === 1) {
        matchFinished = true;

        // Update Elo ratings for Ranked 1v1 matches
        if (match.is_ranked && finalScoresRes.rows.length === 2) {
          const p1 = finalScoresRes.rows[0];
          const p2 = finalScoresRes.rows[1];

          const isDraw = p1.score === p2.score;
          const actualScore1 = isDraw ? 0.5 : 1;
          const actualScore2 = isDraw ? 0.5 : 0;

          const newElo1 = calculateNewElo(p1.elo_before, p2.elo_before, actualScore1);
          const newElo2 = calculateNewElo(p2.elo_before, p1.elo_before, actualScore2);

          await client.query(
            `UPDATE match_participants SET elo_after = $1 WHERE match_id = $2 AND user_id = $3;`,
            [newElo1, matchId, p1.user_id]
          );
          await client.query(
            `UPDATE match_participants SET elo_after = $1 WHERE match_id = $2 AND user_id = $3;`,
            [newElo2, matchId, p2.user_id]
          );

          await client.query(`UPDATE users SET elo = $1 WHERE id = $2;`, [newElo1, p1.user_id]);
          await client.query(`UPDATE users SET elo = $1 WHERE id = $2;`, [newElo2, p2.user_id]);
        }
      }
    }

    await client.query("COMMIT");
  } catch (txErr) {
    await client.query("ROLLBACK");
    throw txErr;
  } finally {
    client.release();
  }

  // 7. Update Redis lobby status if it still exists
  if (matchFinished && match.room_code) {
    const roomKey = `room:${match.room_code}`;
    const roomExists = await redis.exists(roomKey);
    if (roomExists === 1) {
      await redis.hset(roomKey, "status", "FINISHED");
    }
  }

  const updatedMatch = await getMatchDetails(matchId);

  // 8. Push real-time updates to everyone watching this match
  if (newSolvesCount > 0 || matchFinished) {
    getIO().to(`match:${matchId}`).emit("match:updated", {
      newSolvesCount: newSolvesCount,
      matchFinished: matchFinished,
      match: updatedMatch,
    });
  }

  if (matchFinished) {
    getIO().to(`match:${matchId}`).emit("match:finished", {
      match: updatedMatch,
    });
  }

  return {
    newSolvesCount: newSolvesCount,
    matchFinished: matchFinished,
    match: updatedMatch,
  };
}