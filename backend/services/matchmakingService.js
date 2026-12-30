import pool from "../config/db.js";
import redis from "../config/redis.js";
import { getIO } from "../config/socket.js";
import { getCombinedSolvedSet } from "./cfService.js";
import { enqueueMatchSync } from "../workers/matchSyncWorker.js";

const QUEUE_KEY = "matchmaking:queue"; // Redis Sorted Set: member = userId, score = elo
const JOINED_AT_KEY = "matchmaking:joinedAt"; // Redis Hash: field = userId, value = join timestamp (ms)
const PAIR_LOCK_KEY = "matchmaking:lock";

const RANKED_PROBLEM_COUNT = 5;
const RANKED_DURATION_MINUTES = 30;
const SWEEP_INTERVAL_MS = 5000;
const QUEUE_TIMEOUT_MS = 10 * 60 * 1000; // Auto-drop stale players after 10 min

// Expanding Elo search range: starts at ±150, widens by +100 every 15s, caps at ±600
export function getAllowedEloGap(waitMs) {
  const steps = Math.floor(Math.max(0, waitMs) / 15000);
  return Math.min(600, 150 + steps * 100);
}

async function createRankedMatch(playerIds) {
  // 1. Load both players from PostgreSQL
  const playersRes = await pool.query(
    `
      SELECT id, username, cf_handle, elo
      FROM users
      WHERE id = ANY($1::int[])
      ORDER BY id ASC;
    `,
    [playerIds]
  );

  const players = playersRes.rows;
  if (players.length !== 2) {
    throw new Error("Could not load both players for ranked match");
  }

  // 2. Fetch union of solved Codeforces problems (uses Redis 3-min cache)
  const cfHandles = players.map((p) => p.cf_handle);
  const bannedSet = await getCombinedSolvedSet(cfHandles);
  const bannedProblems = Array.from(bannedSet);

  // 3. Pick unseen problems centered around average Elo (fallback to full range if sparse)
  const avgElo = Math.round((players[0].elo + players[1].elo) / 2);
  const minRating = Math.max(800, avgElo - 300);
  const maxRating = Math.min(3500, avgElo + 300);

  const problemQuery = `
    SELECT contest_id, problem_index, name, rating, tags
    FROM problems
    WHERE rating >= $1
      AND rating <= $2
      AND NOT ((contest_id || '-' || problem_index) = ANY($3::text[]))
    ORDER BY RANDOM()
    LIMIT $4;
  `;

  let problemsRes = await pool.query(problemQuery, [
    minRating,
    maxRating,
    bannedProblems,
    RANKED_PROBLEM_COUNT,
  ]);

  if (problemsRes.rows.length < RANKED_PROBLEM_COUNT) {
    problemsRes = await pool.query(problemQuery, [
      800,
      3500,
      bannedProblems,
      RANKED_PROBLEM_COUNT,
    ]);
  }

  const selectedProblems = problemsRes.rows;
  if (selectedProblems.length < RANKED_PROBLEM_COUNT) {
    throw new Error("Not enough unseen problems available in database for ranked match");
  }

  selectedProblems.sort((a, b) => (a.rating || 0) - (b.rating || 0));

  // 4. Persist match, participants, and problems in a single transaction
  const client = await pool.connect();
  let match;
  const matchProblems = [];

  try {
    await client.query("BEGIN");

    const matchRes = await client.query(
      `
        INSERT INTO matches (room_code, mode, is_ranked, status, duration_minutes, started_at, ends_at)
        VALUES (NULL, 'lockout', TRUE, 'ACTIVE', $1::int, NOW(), NOW() + make_interval(mins => $1::int))
        RETURNING id, room_code, mode, is_ranked, status, duration_minutes, started_at, ends_at;
      `,
      [RANKED_DURATION_MINUTES]
    );
    match = matchRes.rows[0];

    for (const player of players) {
      await client.query(
        `
          INSERT INTO match_participants (match_id, user_id, score, elo_before)
          VALUES ($1, $2, 0, $3);
        `,
        [match.id, player.id, player.elo]
      );
    }

    for (let i = 0; i < selectedProblems.length; i++) {
      const prob = selectedProblems[i];
      const points = (i + 1) * 100;

      await client.query(
        `
          INSERT INTO match_problems (match_id, contest_id, problem_index, points)
          VALUES ($1, $2, $3, $4);
        `,
        [match.id, prob.contest_id, prob.problem_index, points]
      );

      matchProblems.push({
        contest_id: prob.contest_id,
        problem_index: prob.problem_index,
        name: prob.name,
        rating: prob.rating,
        tags: prob.tags,
        points: points,
        url: `https://codeforces.com/contest/${prob.contest_id}/problem/${prob.problem_index}`,
        solved_by_user_id: null,
        solved_at: null,
      });
    }

    await client.query("COMMIT");
  } catch (txErr) {
    await client.query("ROLLBACK");
    throw txErr;
  } finally {
    client.release();
  }

  // 5. Kick off BullMQ auto-polling
  await enqueueMatchSync(match.id);

  // 6. Push "matchmaking:found" to both players' personal Socket.IO channels
  const matchPayload = {
    ...match,
    remainingSeconds: RANKED_DURATION_MINUTES * 60,
    players: players.map((p) => ({
      id: p.id,
      username: p.username,
      cf_handle: p.cf_handle,
      elo: p.elo,
      score: 0,
    })),
    problems: matchProblems,
  };

  for (const player of players) {
    getIO().to(`user:${player.id}`).emit("matchmaking:found", {
      matchId: match.id,
      match: matchPayload,
    });
  }

  return matchPayload;
}

// Scans the Sorted Set in Elo order and pairs adjacent players within their Elo window
export async function tryPairQueuedPlayers() {
  // Fast exit without acquiring a lock when fewer than 2 players are queued
  const queueSize = await redis.zcard(QUEUE_KEY);
  if (queueSize < 2) {
    return [];
  }

  // Distributed lock ensures only one matchmaking sweep runs at a time
  const lockAcquired = await redis.set(PAIR_LOCK_KEY, "1", "EX", 15, "NX");
  if (lockAcquired === null) {
    return [];
  }

  const createdMatches = [];

  try {
    const rawEntries = await redis.zrange(QUEUE_KEY, 0, -1, "WITHSCORES");
    if (rawEntries.length < 4) {
      return [];
    }

    const joinedAtMap = await redis.hgetall(JOINED_AT_KEY);
    const now = Date.now();
    const activeEntries = [];

    // Filter out expired entries and build sorted array
    for (let i = 0; i < rawEntries.length; i += 2) {
      const userIdStr = rawEntries[i];
      const elo = Number(rawEntries[i + 1]);
      const joinedAt = Number(joinedAtMap[userIdStr] || now);

      if (now - joinedAt > QUEUE_TIMEOUT_MS) {
        await redis.zrem(QUEUE_KEY, userIdStr);
        await redis.hdel(JOINED_AT_KEY, userIdStr);
        continue;
      }

      activeEntries.push({
        userId: Number(userIdStr),
        userIdStr: userIdStr,
        elo: elo,
        joinedAt: joinedAt,
      });
    }

    // Walk adjacent pairs (already sorted by Elo ascending)
    let i = 0;
    while (i < activeEntries.length - 1) {
      const p1 = activeEntries[i];
      const p2 = activeEntries[i + 1];

      const eloDiff = Math.abs(p2.elo - p1.elo);
      const allowedGap = Math.max(
        getAllowedEloGap(now - p1.joinedAt),
        getAllowedEloGap(now - p2.joinedAt)
      );

      if (eloDiff > allowedGap) {
        i += 1;
        continue;
      }

      // Atomically pull both players out of the queue
      const removed = await redis.zrem(QUEUE_KEY, p1.userIdStr, p2.userIdStr);
      if (removed < 2) {
        // One player left at the last millisecond — restore whoever is still marked queued
        const p1StillQueued = await redis.hexists(JOINED_AT_KEY, p1.userIdStr);
        const p2StillQueued = await redis.hexists(JOINED_AT_KEY, p2.userIdStr);
        if (p1StillQueued === 1) await redis.zadd(QUEUE_KEY, p1.elo, p1.userIdStr);
        if (p2StillQueued === 1) await redis.zadd(QUEUE_KEY, p2.elo, p2.userIdStr);
        i += 1;
        continue;
      }

      await redis.hdel(JOINED_AT_KEY, p1.userIdStr, p2.userIdStr);

      try {
        const match = await createRankedMatch([p1.userId, p2.userId]);
        createdMatches.push(match);
        console.log(`[Matchmaking] Paired users ${p1.userId} & ${p2.userId} -> Match #${match.id}`);
      } catch (err) {
        // Put both players back if match creation fails (e.g., temporary CF API blip)
        console.error("[Matchmaking] Failed to create ranked match:", err.message);
        await redis.zadd(QUEUE_KEY, p1.elo, p1.userIdStr, p2.elo, p2.userIdStr);
        await redis.hset(JOINED_AT_KEY, p1.userIdStr, String(p1.joinedAt), p2.userIdStr, String(p2.joinedAt));
      }

      i += 2;
    }
  } finally {
    await redis.del(PAIR_LOCK_KEY);
  }

  return createdMatches;
}

export async function joinMatchmakingQueue(userId, elo) {
  const userIdStr = String(userId);
  await redis.zadd(QUEUE_KEY, elo, userIdStr);
  await redis.hsetnx(JOINED_AT_KEY, userIdStr, String(Date.now()));

  // Try pairing immediately so players don't wait for the next 5s sweep
  const createdMatches = await tryPairQueuedPlayers();
  const myMatch = createdMatches.find((m) => m.players.some((p) => p.id === userId));

  if (myMatch) {
    return { matched: true, match: myMatch };
  }

  const queueSize = await redis.zcard(QUEUE_KEY);
  return { matched: false, queueSize: queueSize };
}

export async function leaveMatchmakingQueue(userId) {
  const userIdStr = String(userId);
  const removed = await redis.zrem(QUEUE_KEY, userIdStr);
  await redis.hdel(JOINED_AT_KEY, userIdStr);
  return removed > 0;
}

export async function getQueueStatus(userId) {
  const userIdStr = String(userId);
  const eloScore = await redis.zscore(QUEUE_KEY, userIdStr);
  const queueSize = await redis.zcard(QUEUE_KEY);

  if (eloScore === null) {
    return { inQueue: false, queueSize: queueSize };
  }

  const joinedAtRaw = await redis.hget(JOINED_AT_KEY, userIdStr);
  const waitMs = joinedAtRaw ? Math.max(0, Date.now() - Number(joinedAtRaw)) : 0;

  return {
    inQueue: true,
    elo: Number(eloScore),
    waitSeconds: Math.floor(waitMs / 1000),
    currentEloWindow: getAllowedEloGap(waitMs),
    queueSize: queueSize,
  };
}

let sweepTimer = null;

export function startMatchmakingLoop() {
  if (sweepTimer) return sweepTimer;

  sweepTimer = setInterval(() => {
    tryPairQueuedPlayers().catch((err) => {
      console.error("[Matchmaking] Sweep error:", err.message);
    });
  }, SWEEP_INTERVAL_MS);

  console.log("Ranked Matchmaking loop started");
  return sweepTimer;
}