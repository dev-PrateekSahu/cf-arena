import { Queue, Worker } from "bullmq";
import redis from "../config/redis.js";
import { syncMatch } from "../services/matchService.js";

const QUEUE_NAME = "match-sync";
const POLL_INTERVAL_MS = 12000; // Poll Codeforces every 12 seconds while match is ACTIVE

// BullMQ requires its own dedicated ioredis connections with maxRetriesPerRequest: null
const queueConnection = redis.duplicate({ maxRetriesPerRequest: null });
const workerConnection = redis.duplicate({ maxRetriesPerRequest: null });
queueConnection.on("error", (err) => console.error("[BullMQ Queue Redis]", err.message));
workerConnection.on("error", (err) => console.error("[BullMQ Worker Redis]", err.message));

export const matchSyncQueue = new Queue(QUEUE_NAME, {
  connection: queueConnection,
});

// Enqueues the next delayed sync check for a match
export async function enqueueMatchSync(matchId, delayMs = POLL_INTERVAL_MS) {
  await matchSyncQueue.add(
    "sync-match",
    { matchId: Number(matchId) },
    {
      delay: delayMs,
      removeOnComplete: true,
      removeOnFail: 20,
    }
  );
}

let worker = null;

export function startMatchSyncWorker() {
  if (worker) return worker;

  worker = new Worker(
    QUEUE_NAME,
    async (job) => {
      const { matchId } = job.data;

      try {
        const result = await syncMatch(matchId, { skipCooldown: true });

        // Stop polling once the match is finished or missing
        if (result.notFound || result.alreadyFinished || result.matchFinished) {
          console.log(`[BullMQ] Match #${matchId} finished — auto-polling stopped.`);
          return;
        }

        if (result.match && result.match.status === "ACTIVE") {
          await enqueueMatchSync(matchId, POLL_INTERVAL_MS);
        }
      } catch (err) {
        // If Codeforces API blips temporarily, log it and still schedule the next poll
        console.error(`[BullMQ] Sync error for match #${matchId}: ${err.message}`);
        await enqueueMatchSync(matchId, POLL_INTERVAL_MS);
      }
    },
    {
      connection: workerConnection,
      concurrency: 2, // Limit parallel CF API calls to avoid rate limits
    }
  );

  worker.on("failed", (job, err) => {
    console.error(`[BullMQ] Job ${job?.id} failed:`, err.message);
  });

  console.log("BullMQ Match Sync Worker started");
  return worker;
}