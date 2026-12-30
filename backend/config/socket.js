import { Server } from "socket.io";
import jwt from "jsonwebtoken";

let io = null;

export function initSocket(httpServer) {
  io = new Server(httpServer, {
    cors: {
      origin: process.env.FRONTEND_URL || "*",
      methods: ["GET", "POST"],
    },
  });

  // Authenticate every WebSocket connection using the same JWT as REST routes
  io.use((socket, next) => {
    try {
      const authHeader = socket.handshake.headers?.authorization;
      const headerToken =
        authHeader && authHeader.startsWith("Bearer ") ? authHeader.slice(7) : null;

      const token = socket.handshake.auth?.token || headerToken;

      if (!token) {
        return next(new Error("Authentication required"));
      }

      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      socket.user = decoded; // { userId, ... }
      return next();
    } catch {
      return next(new Error("Invalid or expired token"));
    }
  });

  io.on("connection", (socket) => {
    const userId = socket.user.userId;

    // Personal channel for direct alerts (e.g., Ranked Matchmaking found)
    socket.join(`user:${userId}`);
    console.log(`Socket connected: user ${userId} (${socket.id})`);

    // Subscribe to a private lobby's live updates
    socket.on("room:subscribe", (rawCode) => {
      if (typeof rawCode !== "string" || !rawCode.trim()) return;
      const code = rawCode.trim().toUpperCase();
      socket.join(`room:${code}`);
    });

    socket.on("room:unsubscribe", (rawCode) => {
      if (typeof rawCode !== "string" || !rawCode.trim()) return;
      const code = rawCode.trim().toUpperCase();
      socket.leave(`room:${code}`);
    });

    // Subscribe to a live match's scoreboard updates
    socket.on("match:subscribe", (rawMatchId) => {
      const matchId = Number(rawMatchId);
      if (!Number.isInteger(matchId) || matchId <= 0) return;
      socket.join(`match:${matchId}`);
    });

    socket.on("match:unsubscribe", (rawMatchId) => {
      const matchId = Number(rawMatchId);
      if (!Number.isInteger(matchId) || matchId <= 0) return;
      socket.leave(`match:${matchId}`);
    });

    socket.on("disconnect", () => {
      console.log(`Socket disconnected: user ${userId} (${socket.id})`);
    });
  });

  return io;
}

export function getIO() {
  if (!io) {
    throw new Error("Socket.IO has not been initialized yet");
  }
  return io;
}