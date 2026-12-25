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

    // 1. Validate that all fields were provided as strings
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

    // 2. Hash the password with 10 salt rounds
    const saltRounds = 10;
    const passwordHash = await bcrypt.hash(password, saltRounds);

    // 3. Insert into PostgreSQL and return safe columns only (no password_hash)
    const insertQuery = `
      INSERT INTO users (username, email, password_hash)
      VALUES ($1, $2, $3)
      RETURNING id, username, email, cf_handle, cf_verified, elo, created_at;
    `;
    const values = [username, email, passwordHash];
    const result = await pool.query(insertQuery, values);
    const newUser = result.rows[0];

    // 4. Sign a JWT valid for 7 days
    const token = jwt.sign(
      { userId: newUser.id, username: newUser.username },
      process.env.JWT_SECRET,
      { expiresIn: "7d" }
    );

    // 5. Return 201 Created with token and user info
    return res.status(201).json({
      message: "Signup successful",
      token: token,
      user: newUser,
    });
  } catch (err) {
    // PostgreSQL error code 23505 = UNIQUE constraint violation (duplicate username or email)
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

    // 1. Validate that email and password were sent as strings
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

    // 2. Find the user by email (fetching password_hash so bcrypt can verify it)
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

    // 3. Compare plain password against the stored bcrypt hash
    const isMatch = await bcrypt.compare(password, user.password_hash);

    if (!isMatch) {
      return res.status(401).json({
        error: "Invalid email or password",
      });
    }

    // 4. Sign a fresh JWT valid for 7 days
    const token = jwt.sign(
      { userId: user.id, username: user.username },
      process.env.JWT_SECRET,
      { expiresIn: "7d" }
    );

    // 5. Build a safe user object (explicitly leaving password_hash out)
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