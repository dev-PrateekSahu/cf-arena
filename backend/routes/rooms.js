import express from "express";
import crypto from "node:crypto";
import pool from "../config/db.js";
import redis from "../config/redis.js";
import requireAuth from "../middleware/auth.js";

const router = express.Router();

// Skip confusing characters: 0, O, 1, I
const ROOM_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const ROOM_TTL_SECONDS = 3600; // 1 hour

function generateRoomCode() {
  let code = "";
  for (let i = 0; i < 6; i++) {
    const randomIndex = crypto.randomInt(0, ROOM_CHARS.length);
    code += ROOM_CHARS[randomIndex];
  }
  return code;
}

router.post("/", requireAuth, async (req, res) => {
  try {
    // 1. Check in PostgreSQL that this logged-in user has a verified Codeforces handle
    const userRes = await pool.query(
      "SELECT id, username, cf_handle, cf_verified, elo FROM users WHERE id = $1;",
      [req.user.userId]
    );

    if (userRes.rows.length === 0) {
      return res.status(404).json({ error: "User account not found" });
    }

    const host = userRes.rows[0];

    if (host.cf_verified !== true || !host.cf_handle) {
      return res.status(403).json({
        error: "Please verify your Codeforces handle before creating a battle room",
      });
    }

    // 2. Read room settings (if req.body is empty, fall back to an empty object so defaults apply)
    const body = req.body || {};

    const mode = body.mode !== undefined ? String(body.mode).trim().toLowerCase() : "lockout";
    if (mode !== "lockout" && mode !== "icpc") {
      return res.status(400).json({
        error: "mode must be either 'lockout' or 'icpc'",
      });
    }

    const minRating = body.minRating !== undefined ? Number(body.minRating) : 800;
    const maxRating = body.maxRating !== undefined ? Number(body.maxRating) : 1600;

    if (
      !Number.isInteger(minRating) ||
      !Number.isInteger(maxRating) ||
      minRating < 800 ||
      maxRating > 3500 ||
      minRating > maxRating
    ) {
      return res.status(400).json({
        error: "minRating and maxRating must be integers between 800 and 3500, with minRating <= maxRating",
      });
    }

    const problemCount = body.problemCount !== undefined ? Number(body.problemCount) : 5;
    if (!Number.isInteger(problemCount) || problemCount < 1 || problemCount > 10) {
      return res.status(400).json({
        error: "problemCount must be an integer between 1 and 10",
      });
    }

    const durationMinutes = body.durationMinutes !== undefined ? Number(body.durationMinutes) : 30;
    if (!Number.isInteger(durationMinutes) || durationMinutes < 10 || durationMinutes > 180) {
      return res.status(400).json({
        error: "durationMinutes must be an integer between 10 and 180",
      });
    }

    const maxPlayers = body.maxPlayers !== undefined ? Number(body.maxPlayers) : 2;
    if (!Number.isInteger(maxPlayers) || maxPlayers < 2 || maxPlayers > 4) {
      return res.status(400).json({
        error: "maxPlayers must be an integer between 2 and 4",
      });
    }

    // Validate optional tags array
    let tags = [];
    if (body.tags !== undefined) {
      if (!Array.isArray(body.tags)) {
        return res.status(400).json({ error: "tags must be an array of strings" });
      }
      if (body.tags.length > 5) {
        return res.status(400).json({ error: "You can specify at most 5 tags" });
      }

      for (const rawTag of body.tags) {
        if (typeof rawTag !== "string") {
          return res.status(400).json({ error: "Every tag must be a string" });
        }
        const cleanTag = rawTag.trim().toLowerCase();
        if (cleanTag !== "" && !tags.includes(cleanTag)) {
          tags.push(cleanTag);
        }
      }
    }

    // 3. Generate a unique 6-character code that doesn't already exist in Redis
    let code = null;
    for (let attempt = 0; attempt < 5; attempt++) {
      const candidate = generateRoomCode();
      const alreadyExists = await redis.exists(`room:${candidate}`);
      if (alreadyExists === 0) {
        code = candidate;
        break;
      }
    }

    if (code === null) {
      return res.status(500).json({
        error: "Could not generate a unique room code. Please try again",
      });
    }

    const roomKey = `room:${code}`;
    const playersKey = `room:${code}:players`;
    const createdAt = new Date().toISOString();

    // 4. Save room settings as a Redis Hash (all values stored as strings)
    await redis.hset(roomKey, {
      code: code,
      hostId: String(host.id),
      status: "WAITING",
      mode: mode,
      minRating: String(minRating),
      maxRating: String(maxRating),
      tags: JSON.stringify(tags),
      problemCount: String(problemCount),
      durationMinutes: String(durationMinutes),
      maxPlayers: String(maxPlayers),
      createdAt: createdAt,
    });

    // 5. Add the host into the room's Redis Set of players
    await redis.sadd(playersKey, String(host.id));

    // 6. Attach a 1-hour auto-delete timer to BOTH keys
    await redis.expire(roomKey, ROOM_TTL_SECONDS);
    await redis.expire(playersKey, ROOM_TTL_SECONDS);

    // 7. Send back a clean JSON response with proper types
    return res.status(201).json({
      message: "Room created successfully",
      room: {
        code: code,
        hostId: host.id,
        status: "WAITING",
        mode: mode,
        minRating: minRating,
        maxRating: maxRating,
        tags: tags,
        problemCount: problemCount,
        durationMinutes: durationMinutes,
        maxPlayers: maxPlayers,
        createdAt: createdAt,
        expiresInSeconds: ROOM_TTL_SECONDS,
        players: [
          {
            id: host.id,
            username: host.username,
            cf_handle: host.cf_handle,
            elo: host.elo,
          },
        ],
      },
    });
  } catch (err) {
    console.error("Failed to create room:", err.message);
    return res.status(500).json({
      error: "Internal server error while creating room",
    });
  }
});


// Helper: Reads a room Hash + player Set from Redis, then hydrates player profiles from PostgreSQL
async function getRoomDetails(code) {
  const roomKey = `room:${code}`;
  const playersKey = `room:${code}:players`;

  // 1. Fetch room Hash from Redis (returns {} if missing or expired)
  const roomData = await redis.hgetall(roomKey);
  if (Object.keys(roomData).length === 0) {
    return null;
  }

  // 2. Fetch player IDs from Redis Set and remaining TTL
  const rawPlayerIds = await redis.smembers(playersKey);
  const ttl = await redis.ttl(roomKey);

  // Convert string IDs from Redis ("1", "2") into integers ([1, 2])
  const playerIds = rawPlayerIds.map((id) => Number(id));

  // 3. Load all players' public info from PostgreSQL in one single query
  let players = [];
  if (playerIds.length > 0) {
    const playersRes = await pool.query(
      `
        SELECT id, username, cf_handle, elo
        FROM users
        WHERE id = ANY($1::int[])
        ORDER BY id ASC;
      `,
      [playerIds]
    );
    players = playersRes.rows;
  }

  // Safely parse tags JSON string back into an array
  let tags = [];
  try {
    tags = JSON.parse(roomData.tags || "[]");
  } catch {
    tags = [];
  }

  return {
    code: roomData.code,
    hostId: Number(roomData.hostId),
    status: roomData.status,
    mode: roomData.mode,
    minRating: Number(roomData.minRating),
    maxRating: Number(roomData.maxRating),
    tags: tags,
    problemCount: Number(roomData.problemCount),
    durationMinutes: Number(roomData.durationMinutes),
    maxPlayers: Number(roomData.maxPlayers),
    createdAt: roomData.createdAt,
    expiresInSeconds: ttl > 0 ? ttl : 0,
    players: players,
  };
}

// GET /api/rooms/:code — Inspect a room and its current players
router.get("/:code", requireAuth, async (req, res) => {
  try {
    const code = req.params.code.trim().toUpperCase();
    const room = await getRoomDetails(code);

    if (room === null) {
      return res.status(404).json({
        error: "Room not found or has expired",
      });
    }

    return res.status(200).json({ room: room });
  } catch (err) {
    console.error("Failed to fetch room:", err.message);
    return res.status(500).json({
      error: "Internal server error while fetching room",
    });
  }
});

// POST /api/rooms/:code/join — Join an existing waiting room
router.post("/:code/join", requireAuth, async (req, res) => {
  try {
    // 1. Make sure the joining player has a verified Codeforces handle
    const userRes = await pool.query(
      "SELECT id, cf_handle, cf_verified FROM users WHERE id = $1;",
      [req.user.userId]
    );

    if (userRes.rows.length === 0) {
      return res.status(404).json({ error: "User account not found" });
    }

    const user = userRes.rows[0];
    if (user.cf_verified !== true || !user.cf_handle) {
      return res.status(403).json({
        error: "Please verify your Codeforces handle before joining a battle room",
      });
    }

    // 2. Check that the room exists in Redis
    const code = req.params.code.trim().toUpperCase();
    const roomKey = `room:${code}`;
    const playersKey = `room:${code}:players`;

    const roomData = await redis.hgetall(roomKey);
    if (Object.keys(roomData).length === 0) {
      return res.status(404).json({
        error: "Room not found or has expired",
      });
    }

    // 3. Only allow joining while the lobby is still WAITING
    if (roomData.status !== "WAITING") {
      return res.status(400).json({
        error: `Cannot join room because its status is '${roomData.status}'`,
      });
    }

    // 4. If this player is already in the room, return cleanly (checked BEFORE full check!)
    const alreadyInRoom = await redis.sismember(playersKey, String(user.id));
    if (alreadyInRoom === 1) {
      const room = await getRoomDetails(code);
      return res.status(200).json({
        message: "You are already in this room",
        room: room,
      });
    }

    // 5. Check room capacity
    const currentPlayerCount = await redis.scard(playersKey);
    const maxPlayers = Number(roomData.maxPlayers);
    if (currentPlayerCount >= maxPlayers) {
      return res.status(409).json({
        error: "Room is full",
      });
    }

    // 6. Add the player to the room Set and refresh the 1-hour expiry on BOTH keys
    await redis.sadd(playersKey, String(user.id));
    await redis.expire(roomKey, ROOM_TTL_SECONDS);
    await redis.expire(playersKey, ROOM_TTL_SECONDS);

    // 7. Return the updated room with all players
    const updatedRoom = await getRoomDetails(code);
    return res.status(200).json({
      message: "Joined room successfully",
      room: updatedRoom,
    });
  } catch (err) {
    console.error("Failed to join room:", err.message);
    return res.status(500).json({
      error: "Internal server error while joining room",
    });
  }
});


// POST /api/rooms/:code/leave — Leave a waiting room (transfers host or deletes if empty)
router.post("/:code/leave", requireAuth, async (req, res) => {
  try {
    const code = req.params.code.trim().toUpperCase();
    const roomKey = `room:${code}`;
    const playersKey = `room:${code}:players`;

    // 1. Check that the room exists
    const roomData = await redis.hgetall(roomKey);
    if (Object.keys(roomData).length === 0) {
      return res.status(404).json({
        error: "Room not found or has expired",
      });
    }

    // 2. Only allow leaving while the room is still in the WAITING lobby
    if (roomData.status !== "WAITING") {
      return res.status(400).json({
        error: `Cannot leave room because its status is '${roomData.status}'`,
      });
    }

    // 3. Make sure this user is actually in the room
    const userIdStr = String(req.user.userId);
    const isMember = await redis.sismember(playersKey, userIdStr);
    if (isMember === 0) {
      return res.status(400).json({
        error: "You are not in this room",
      });
    }

    // 4. Remove the player from the Redis Set
    await redis.srem(playersKey, userIdStr);

    // 5. Check who is left
    const remainingPlayers = await redis.smembers(playersKey);

    // Case A: Nobody left -> delete both keys immediately
    if (remainingPlayers.length === 0) {
      await redis.del(roomKey, playersKey);
      return res.status(200).json({
        message: "Left room. Room was empty and has been closed",
        roomDeleted: true,
      });
    }

    // Case B: The host left -> transfer host to one of the remaining players
    let hostTransferred = false;
    if (Number(roomData.hostId) === req.user.userId) {
      const newHostId = remainingPlayers[0];
      await redis.hset(roomKey, "hostId", newHostId);
      hostTransferred = true;
    }

    // Case C (and B): Return the updated room state
    const updatedRoom = await getRoomDetails(code);
    return res.status(200).json({
      message: hostTransferred
        ? "Left room and transferred host to another player"
        : "Left room successfully",
      roomDeleted: false,
      room: updatedRoom,
    });
  } catch (err) {
    console.error("Failed to leave room:", err.message);
    return res.status(500).json({
      error: "Internal server error while leaving room",
    });
  }
});

export default router;