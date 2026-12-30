import express from "express";
import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import pool from "../config/db.js";
import requireAuth from "../middleware/auth.js";

const router = express.Router();

router.post("/signup", async (req, res) => {
  try {
    if (!req.body) {
      return res.status(400).json({
        error: "Request body is missing. Send JSON with Content-Type: application/json",
      });
    }

    const rawUsername = req.body.username;
    const rawEmail = req.body.email;
    const password = req.body.password;

    if (
      typeof rawUsername !== "string" ||
      typeof rawEmail !== "string" ||
      typeof password !== "string"
    ) {
      return res.status(400).json({
        error: "username, email, and password are required",
      });
    }

    const username = rawUsername.trim();
    const email = rawEmail.trim().toLowerCase();

    if (username.length < 3 || username.length > 50) {
      return res.status(400).json({
        error: "Username must be between 3 and 50 characters",
      });
    }

    if (!email.includes("@")) {
      return res.status(400).json({
        error: "Please provide a valid email address",
      });
    }

    if (password.length < 6) {
      return res.status(400).json({
        error: "Password must be at least 6 characters long",
      });
    }

    // Enforce case-insensitive username uniqueness to match /api/users/:username
    const existingRes = await pool.query(
      "SELECT id FROM users WHERE LOWER(username) = LOWER($1) OR email = $2 LIMIT 1;",
      [username, email]
    );

    if (existingRes.rows.length > 0) {
      return res.status(409).json({
        error: "Username or email is already taken",
      });
    }

    const saltRounds = 10;
    const passwordHash = await bcrypt.hash(password, saltRounds);

    const insertQuery = `
      INSERT INTO users (username, email, password_hash)
      VALUES ($1, $2, $3)
      RETURNING id, username, email, cf_handle, cf_verified, elo, created_at;
    `;
    const result = await pool.query(insertQuery, [username, email, passwordHash]);
    const newUser = result.rows[0];

    const token = jwt.sign(
      { userId: newUser.id, username: newUser.username },
      process.env.JWT_SECRET,
      { expiresIn: "7d" }
    );

    return res.status(201).json({
      message: "Signup successful",
      token: token,
      user: newUser,
    });
  } catch (err) {
    if (err.code === "23505") {
      return res.status(409).json({
        error: "Username or email is already taken",
      });
    }

    console.error("Signup failed:", err.message);
    return res.status(500).json({
      error: "Internal server error during signup",
    });
  }
});

router.post("/login", async (req, res) => {
  try {
    if (!req.body) {
      return res.status(400).json({
        error: "Request body is missing. Send JSON with Content-Type: application/json",
      });
    }

    const rawEmail = req.body.email;
    const password = req.body.password;

    if (typeof rawEmail !== "string" || typeof password !== "string") {
      return res.status(400).json({
        error: "email and password are required",
      });
    }

    const email = rawEmail.trim().toLowerCase();

    if (email === "" || password === "") {
      return res.status(400).json({
        error: "email and password cannot be empty",
      });
    }

    const selectQuery = `
      SELECT id, username, email, password_hash, cf_handle, cf_verified, elo, created_at
      FROM users
      WHERE email = $1;
    `;
    const result = await pool.query(selectQuery, [email]);

    if (result.rows.length === 0) {
      return res.status(401).json({
        error: "Invalid email or password",
      });
    }

    const user = result.rows[0];
    const isMatch = await bcrypt.compare(password, user.password_hash);

    if (!isMatch) {
      return res.status(401).json({
        error: "Invalid email or password",
      });
    }

    const token = jwt.sign(
      { userId: user.id, username: user.username },
      process.env.JWT_SECRET,
      { expiresIn: "7d" }
    );

    const safeUser = {
      id: user.id,
      username: user.username,
      email: user.email,
      cf_handle: user.cf_handle,
      cf_verified: user.cf_verified,
      elo: user.elo,
      created_at: user.created_at,
    };

    return res.status(200).json({
      message: "Login successful",
      token: token,
      user: safeUser,
    });
  } catch (err) {
    console.error("Login failed:", err.message);
    return res.status(500).json({
      error: "Internal server error during login",
    });
  }
});

router.get("/me", requireAuth, async (req, res) => {
  try {
    const selectQuery = `
      SELECT id, username, email, cf_handle, cf_verified, elo, created_at
      FROM users
      WHERE id = $1;
    `;
    const result = await pool.query(selectQuery, [req.user.userId]);

    if (result.rows.length === 0) {
      return res.status(404).json({
        error: "User not found",
      });
    }

    return res.status(200).json({
      user: result.rows[0],
    });
  } catch (err) {
    console.error("Failed to fetch current user:", err.message);
    return res.status(500).json({
      error: "Internal server error",
    });
  }
});

export default router;