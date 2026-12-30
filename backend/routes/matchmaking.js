import express from "express";
import pool from "../config/db.js";
import requireAuth from "../middleware/auth.js";
import {
  joinMatchmakingQueue,
  leaveMatchmakingQueue,
  getQueueStatus,
} from "../services/matchmakingService.js";

const router = express.Router();

// POST /api/matchmaking/join — Enter the ranked 1v1 queue
router.post("/join", requireAuth, async (req, res) => {
  try {
    const userId = req.user.userId;

    // 1. Check user exists and has a verified Codeforces handle
    const userRes = await pool.query(
      "SELECT id, cf_handle, cf_verified, elo FROM users WHERE id = $1;",
      [userId]
    );

    if (userRes.rows.length === 0) {
      return res.status(404).json({ error: "User account not found" });
    }

    const user = userRes.rows[0];
    if (user.cf_verified !== true || !user.cf_handle) {
      return res.status(403).json({
        error: "Please verify your Codeforces handle before joining ranked matchmaking",
      });
    }

    // 2. Prevent queueing while already inside an ACTIVE match
    const activeMatchRes = await pool.query(
      `
        SELECT m.id
        FROM matches m
        JOIN match_participants mp ON mp.match_id = m.id
        WHERE mp.user_id = $1 AND m.status = 'ACTIVE'
        LIMIT 1;
      `,
      [userId]
    );

    if (activeMatchRes.rows.length > 0) {
      return res.status(409).json({
        error: "You are already in an active match",
        activeMatchId: activeMatchRes.rows[0].id,
      });
    }

    // 3. Add to Redis Sorted Set and attempt immediate pairing
    const result = await joinMatchmakingQueue(userId, user.elo);

    if (result.matched) {
      return res.status(201).json({
        status: "MATCHED",
        message: "Ranked match found!",
        match: result.match,
      });
    }

    return res.status(200).json({
      status: "QUEUED",
      message: "Searching for an opponent...",
      elo: user.elo,
      queueSize: result.queueSize,
    });
  } catch (err) {
    console.error("Failed to join matchmaking queue:", err.message);
    return res.status(500).json({
      error: "Internal server error while joining matchmaking queue",
    });
  }
});

// POST /api/matchmaking/leave — Leave the ranked 1v1 queue
router.post("/leave", requireAuth, async (req, res) => {
  try {
    const removed = await leaveMatchmakingQueue(req.user.userId);
    return res.status(200).json({
      message: removed ? "Left matchmaking queue" : "You were not in the queue",
      removed: removed,
    });
  } catch (err) {
    console.error("Failed to leave matchmaking queue:", err.message);
    return res.status(500).json({
      error: "Internal server error while leaving matchmaking queue",
    });
  }
});

// GET /api/matchmaking/status — Check current wait time, Elo window, and queue size
router.get("/status", requireAuth, async (req, res) => {
  try {
    const status = await getQueueStatus(req.user.userId);
    return res.status(200).json(status);
  } catch (err) {
    console.error("Failed to check matchmaking status:", err.message);
    return res.status(500).json({
      error: "Internal server error while checking matchmaking status",
    });
  }
});

export default router;