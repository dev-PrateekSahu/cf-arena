import express from "express";
import http from "node:http";
import cors from "cors";
import rateLimit from "express-rate-limit";
import pool from "./config/db.js";
import authRoutes from "./routes/auth.js";
import cfRoutes from "./routes/cf.js";
import roomRoutes from "./routes/rooms.js";
import matchRoutes from "./routes/matches.js";
import matchmakingRoutes from "./routes/matchmaking.js";
import userRoutes from "./routes/users.js";
import leaderboardRoutes from "./routes/leaderboard.js";
import { initSocket } from "./config/socket.js";
import { startMatchSyncWorker } from "./workers/matchSyncWorker.js";
import { startMatchmakingLoop } from "./services/matchmakingService.js";

const app = express();
const PORT = process.env.PORT || 3000;

// Needed when hosted behind Render/Railway/Nginx reverse proxies so rate limiting tracks real client IPs
app.set("trust proxy", 1);

app.use(
  cors({
    origin: process.env.FRONTEND_URL || "*",
  })
);

app.use(express.json());

// General API rate limit: 120 requests per minute per IP
const apiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 120,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many requests. Please slow down and try again shortly" },
});

// Stricter rate limit on auth routes to prevent brute-force login/signup spam
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 25,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many authentication attempts. Please try again in 15 minutes" },
});

app.use("/api", apiLimiter);

// Mount all routes
app.use("/api/auth", authLimiter, authRoutes);
app.use("/api/cf", cfRoutes);
app.use("/api/rooms", roomRoutes);
app.use("/api/matches", matchRoutes);
app.use("/api/matchmaking", matchmakingRoutes);
app.use("/api/users", userRoutes);
app.use("/api/leaderboard", leaderboardRoutes);

app.get("/health", (req, res) => {
  res.json({ status: "ok", message: "CF Arena API is running" });
});

app.get("/api/problems", async (req, res) => {
  try {
    const tag = req.query.tag;

    let minRating = 800;
    if (req.query.minRating !== undefined) {
      const parsed = Number(req.query.minRating);
      if (!Number.isNaN(parsed)) {
        minRating = parsed;
      }
    }

    let maxRating = 3500;
    if (req.query.maxRating !== undefined) {
      const parsed = Number(req.query.maxRating);
      if (!Number.isNaN(parsed)) {
        maxRating = parsed;
      }
    }

    let limit = 10;
    if (req.query.limit !== undefined) {
      const parsed = Number(req.query.limit);
      if (!Number.isNaN(parsed) && parsed >= 1 && parsed <= 100) {
        limit = parsed;
      }
    }

    let result;

    if (tag !== undefined && tag.trim() !== "") {
      const query = `
        SELECT contest_id, problem_index, name, rating, tags
        FROM problems
        WHERE rating >= $1 AND rating <= $2 AND tags @> $3
        ORDER BY contest_id DESC, problem_index ASC
        LIMIT $4;
      `;
      const values = [minRating, maxRating, [tag.trim()], limit];
      result = await pool.query(query, values);
    } else {
      const query = `
        SELECT contest_id, problem_index, name, rating, tags
        FROM problems
        WHERE rating >= $1 AND rating <= $2
        ORDER BY contest_id DESC, problem_index ASC
        LIMIT $3;
      `;
      const values = [minRating, maxRating, limit];
      result = await pool.query(query, values);
    }

    res.json({
      count: result.rows.length,
      problems: result.rows,
    });
  } catch (err) {
    console.error("Database query failed:", err.message);
    res.status(500).json({ error: "Failed to fetch problems from database" });
  }
});

const httpServer = http.createServer(app);
initSocket(httpServer);
startMatchSyncWorker();
startMatchmakingLoop();

httpServer.listen(PORT, () => {
  console.log(`Server + Socket.IO running at http://localhost:${PORT}`);
});