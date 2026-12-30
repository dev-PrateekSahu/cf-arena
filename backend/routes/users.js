import express from "express";
import pool from "../config/db.js";
import requireAuth from "../middleware/auth.js";

const router = express.Router();

// GET /api/users/me — Logged-in user's profile + activeMatchId
router.get("/me", requireAuth, async (req, res) => {
  try {
    const userId = req.user.userId;

    const userRes = await pool.query(
      `
        SELECT id, username, email, cf_handle, cf_verified, elo, created_at
        FROM users
        WHERE id = $1;
      `,
      [userId]
    );

    if (userRes.rows.length === 0) {
      return res.status(404).json({ error: "User not found" });
    }

    const activeMatchRes = await pool.query(
      `
        SELECT m.id
        FROM matches m
        JOIN match_participants mp ON mp.match_id = m.id
        WHERE mp.user_id = $1 AND m.status = 'ACTIVE'
        ORDER BY m.started_at DESC
        LIMIT 1;
      `,
      [userId]
    );

    return res.status(200).json({
      user: userRes.rows[0],
      activeMatchId: activeMatchRes.rows.length > 0 ? activeMatchRes.rows[0].id : null,
    });
  } catch (err) {
    console.error("Failed to fetch current user:", err.message);
    return res.status(500).json({ error: "Internal server error while fetching profile" });
  }
});

// GET /api/users/:username — Public profile with win/loss/draw stats and global rank
router.get("/:username", async (req, res) => {
  try {
    const username = req.params.username.trim();
    if (!username) {
      return res.status(400).json({ error: "Username is required" });
    }

    const userRes = await pool.query(
      `
        SELECT id, username, cf_handle, cf_verified, elo, created_at
        FROM users
        WHERE LOWER(username) = LOWER($1);
      `,
      [username]
    );

    if (userRes.rows.length === 0) {
      return res.status(404).json({ error: "User not found" });
    }

    const user = userRes.rows[0];

    const statsRes = await pool.query(
      `
        SELECT
          COUNT(*)::int AS total_matches,
          COUNT(*) FILTER (WHERE m.winner_id = $1)::int AS wins,
          COUNT(*) FILTER (WHERE m.winner_id IS NULL)::int AS draws,
          COUNT(*) FILTER (WHERE m.winner_id IS NOT NULL AND m.winner_id <> $1)::int AS losses
        FROM match_participants mp
        JOIN matches m ON m.id = mp.match_id
        WHERE mp.user_id = $1 AND m.status = 'FINISHED';
      `,
      [user.id]
    );

    // Compute globalRank using the exact same tie-breaker as /api/leaderboard (elo DESC, wins DESC, id ASC)
    let globalRank = null;
    if (user.cf_verified) {
      const rankRes = await pool.query(
        `
          WITH ranked AS (
            SELECT
              u.id,
              ROW_NUMBER() OVER (
                ORDER BY u.elo DESC, COUNT(m.id) FILTER (WHERE m.winner_id = u.id) DESC, u.id ASC
              )::int AS rank
            FROM users u
            LEFT JOIN match_participants mp ON mp.user_id = u.id
            LEFT JOIN matches m ON m.id = mp.match_id AND m.status = 'FINISHED'
            WHERE u.cf_verified = TRUE
            GROUP BY u.id
          )
          SELECT rank FROM ranked WHERE id = $1;
        `,
        [user.id]
      );
      globalRank = rankRes.rows[0]?.rank ?? null;
    }

    const stats = statsRes.rows[0];
    const winRate =
      stats.total_matches > 0
        ? Math.round((stats.wins / stats.total_matches) * 100)
        : 0;

    return res.status(200).json({
      profile: {
        ...user,
        globalRank: globalRank,
        stats: {
          ...stats,
          winRate: winRate,
        },
      },
    });
  } catch (err) {
    console.error("Failed to fetch user profile:", err.message);
    return res.status(500).json({ error: "Internal server error while fetching user profile" });
  }
});

// GET /api/users/:username/matches?limit=20&offset=0 — Paginated match history
router.get("/:username/matches", async (req, res) => {
  try {
    const username = req.params.username.trim();
    const rawLimit = req.query.limit !== undefined ? Number(req.query.limit) : 20;
    const rawOffset = req.query.offset !== undefined ? Number(req.query.offset) : 0;

    const limit = Number.isInteger(rawLimit) && rawLimit >= 1 && rawLimit <= 50 ? rawLimit : 20;
    const offset = Number.isInteger(rawOffset) && rawOffset >= 0 ? rawOffset : 0;

    const userRes = await pool.query(
      "SELECT id, username FROM users WHERE LOWER(username) = LOWER($1);",
      [username]
    );

    if (userRes.rows.length === 0) {
      return res.status(404).json({ error: "User not found" });
    }

    const targetUser = userRes.rows[0];

    const matchesRes = await pool.query(
      `
        SELECT
          m.id,
          m.room_code,
          m.mode,
          m.is_ranked,
          m.status,
          m.duration_minutes,
          m.started_at,
          m.ends_at,
          m.winner_id,
          my_mp.score AS my_score,
          my_mp.elo_before,
          my_mp.elo_after,
          (
            SELECT json_agg(
              json_build_object(
                'id', p_u.id,
                'username', p_u.username,
                'cf_handle', p_u.cf_handle,
                'score', p_mp.score,
                'elo_before', p_mp.elo_before,
                'elo_after', p_mp.elo_after
              )
              ORDER BY p_mp.score DESC, p_u.id ASC
            )
            FROM match_participants p_mp
            JOIN users p_u ON p_u.id = p_mp.user_id
            WHERE p_mp.match_id = m.id
          ) AS players
        FROM match_participants my_mp
        JOIN matches m ON m.id = my_mp.match_id
        WHERE my_mp.user_id = $1
        ORDER BY m.started_at DESC
        LIMIT $2 OFFSET $3;
      `,
      [targetUser.id, limit, offset]
    );

    const formattedMatches = matchesRes.rows.map((row) => {
      let outcome = "ACTIVE";
      if (row.status === "FINISHED") {
        if (row.winner_id === null) outcome = "DRAW";
        else if (row.winner_id === targetUser.id) outcome = "WIN";
        else outcome = "LOSS";
      }

      const eloDelta =
        row.elo_after !== null && row.elo_before !== null
          ? row.elo_after - row.elo_before
          : null;

      return {
        ...row,
        outcome: outcome,
        eloDelta: eloDelta,
      };
    });

    return res.status(200).json({
      username: targetUser.username,
      count: formattedMatches.length,
      limit: limit,
      offset: offset,
      matches: formattedMatches,
    });
  } catch (err) {
    console.error("Failed to fetch match history:", err.message);
    return res.status(500).json({ error: "Internal server error while fetching match history" });
  }
});

export default router;