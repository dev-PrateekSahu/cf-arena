import express from "express";
import pool from "../config/db.js";

const router = express.Router();

// GET /api/leaderboard?limit=50&offset=0 — Global Elo leaderboard (verified players)
router.get("/", async (req, res) => {
  try {
    const rawLimit = req.query.limit !== undefined ? Number(req.query.limit) : 50;
    const rawOffset = req.query.offset !== undefined ? Number(req.query.offset) : 0;

    const limit = Number.isInteger(rawLimit) && rawLimit >= 1 && rawLimit <= 100 ? rawLimit : 50;
    const offset = Number.isInteger(rawOffset) && rawOffset >= 0 ? rawOffset : 0;

    const [rowsRes, countRes] = await Promise.all([
      pool.query(
        `
          SELECT
            u.id,
            u.username,
            u.cf_handle,
            u.elo,
            COUNT(m.id)::int AS matches_played,
            COUNT(m.id) FILTER (WHERE m.winner_id = u.id)::int AS wins
          FROM users u
          LEFT JOIN match_participants mp ON mp.user_id = u.id
          LEFT JOIN matches m ON m.id = mp.match_id AND m.status = 'FINISHED'
          WHERE u.cf_verified = TRUE
          GROUP BY u.id
          ORDER BY u.elo DESC, wins DESC, u.id ASC
          LIMIT $1 OFFSET $2;
        `,
        [limit, offset]
      ),
      pool.query("SELECT COUNT(*)::int AS total FROM users WHERE cf_verified = TRUE;"),
    ]);

    const leaderboard = rowsRes.rows.map((player, index) => ({
      rank: offset + index + 1,
      ...player,
      winRate:
        player.matches_played > 0
          ? Math.round((player.wins / player.matches_played) * 100)
          : 0,
    }));

    return res.status(200).json({
      total: countRes.rows[0].total,
      limit: limit,
      offset: offset,
      leaderboard: leaderboard,
    });
  } catch (err) {
    console.error("Failed to fetch leaderboard:", err.message);
    return res.status(500).json({ error: "Internal server error while fetching leaderboard" });
  }
});

export default router;