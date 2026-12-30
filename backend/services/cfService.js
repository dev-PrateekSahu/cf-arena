import redis from "../config/redis.js";

const SOLVED_CACHE_TTL_SECONDS = 180; // 3 minutes

// Returns a JS Set of "contestId-index" strings (e.g., "4-A", "1920-C")
export async function getSolvedProblems(cfHandle) {
  const normalizedHandle = cfHandle.trim().toLowerCase();
  const cacheKey = `cf:solved:${normalizedHandle}`;

  // 1. Check Redis cache first
  const cached = await redis.get(cacheKey);
  if (cached !== null) {
    const solvedArray = JSON.parse(cached);
    return new Set(solvedArray);
  }

  // 2. Cache miss -> fetch full submission history from Codeforces
  const url = `https://codeforces.com/api/user.status?handle=${encodeURIComponent(
    cfHandle.trim()
  )}`;

  let cfData;
  try {
    const cfRes = await fetch(url);
    cfData = await cfRes.json();
  } catch (err) {
    throw new Error(`Could not reach Codeforces API for handle '${cfHandle}': ${err.message}`);
  }

  if (cfData.status !== "OK" || !Array.isArray(cfData.result)) {
    throw new Error(
      `Codeforces API failed for handle '${cfHandle}': ${cfData.comment || "Unknown error"}`
    );
  }

  // 3. Collect unique solved problems ("OK" verdict only)
  const solvedSet = new Set();
  for (const sub of cfData.result) {
    if (sub.verdict === "OK" && sub.problem && sub.problem.contestId && sub.problem.index) {
      solvedSet.add(`${sub.problem.contestId}-${sub.problem.index}`);
    }
  }

  // 4. Save in Redis for 3 minutes (convert Set -> Array -> JSON string)
  const solvedArray = Array.from(solvedSet);
  await redis.set(cacheKey, JSON.stringify(solvedArray), "EX", SOLVED_CACHE_TTL_SECONDS);

  return solvedSet;
}

// Returns the UNION of solved problems across all players in a room
export async function getCombinedSolvedSet(cfHandles) {
  const combined = new Set();

  // Fetch sequentially to stay friendly with Codeforces API rate limits
  for (const handle of cfHandles) {
    const playerSolved = await getSolvedProblems(handle);
    for (const problemKey of playerSolved) {
      combined.add(problemKey);
    }
  }

  return combined;
}



// Fetches only the most recent submissions fresh from Codeforces (used during live matches)
export async function getRecentAcceptedSubmissions(cfHandle, count = 20) {
  const url = `https://codeforces.com/api/user.status?handle=${encodeURIComponent(
    cfHandle.trim()
  )}&from=1&count=${count}`;

  let cfData;
  try {
    const cfRes = await fetch(url);
    cfData = await cfRes.json();
  } catch (err) {
    throw new Error(`Could not reach Codeforces API for handle '${cfHandle}': ${err.message}`);
  }

  if (cfData.status !== "OK" || !Array.isArray(cfData.result)) {
    throw new Error(
      `Codeforces API failed for handle '${cfHandle}': ${cfData.comment || "Unknown error"}`
    );
  }

  const accepted = [];
  for (const sub of cfData.result) {
    if (
      sub.verdict === "OK" &&
      sub.problem &&
      sub.problem.contestId &&
      sub.problem.index &&
      sub.creationTimeSeconds
    ) {
      accepted.push({
        problemKey: `${sub.problem.contestId}-${sub.problem.index}`,
        contestId: sub.problem.contestId,
        problemIndex: sub.problem.index,
        creationTimeSeconds: sub.creationTimeSeconds,
      });
    }
  }

  return accepted;
}