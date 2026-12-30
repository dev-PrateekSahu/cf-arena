import express from "express";
import requireAuth from "../middleware/auth.js";
import { getMatchDetails, syncMatch } from "../services/matchService.js";

const router = express.Router();

// GET /api/matches/:id — Fetch live or finished match details
router.get("/:id", requireAuth, async (req, res) => {
  try {
    const matchId = Number(req.params.id);
    if (!Number.isInteger(matchId) || matchId <= 0) {
      return res.status(400).json({ error: "Match ID must be a positive integer" });
    }

    const match = await getMatchDetails(matchId);
    if (match === null) {
      return res.status(404).json({ error: "Match not found" });
    }

    return res.status(200).json({ match: match });
  } catch (err) {
    console.error("Failed to fetch match:", err.message);
    return res.status(500).json({ error: "Internal server error while fetching match" });
  }
});

// POST /api/matches/:id/sync — Manual fallback sync button
router.post("/:id/sync", requireAuth, async (req, res) => {
  try {
    const matchId = Number(req.params.id);
    if (!Number.isInteger(matchId) || matchId <= 0) {
      return res.status(400).json({ error: "Match ID must be a positive integer" });
    }

    const result = await syncMatch(matchId);

    if (result.notFound) {
      return res.status(404).json({ error: "Match not found" });
    }

    if (result.alreadyFinished) {
      return res.status(200).json({
        message: "Match is already finished",
        newSolvesCount: 0,
        matchFinished: true,
        match: result.match,
      });
    }

    if (result.throttled) {
      return res.status(200).json({
        message: "Synced recently — returning latest saved scoreboard",
        throttled: true,
        newSolvesCount: 0,
        matchFinished: false,
        match: result.match,
      });
    }

    return res.status(200).json({
      message: result.matchFinished
        ? "Match finished! Final scores saved"
        : result.newSolvesCount > 0
          ? `Found ${result.newSolvesCount} new solve(s)!`
          : "Synced with Codeforces — no new solves yet",
      newSolvesCount: result.newSolvesCount,
      matchFinished: result.matchFinished,
      match: result.match,
    });
  } catch (err) {
    if (err.code === "CF_API_ERROR") {
      console.error("Failed to sync with Codeforces:", err.message);
      return res.status(502).json({
        error: "Could not reach Codeforces API to sync scores. Please try again",
      });
    }

    console.error("Failed to sync match:", err.message);
    return res.status(500).json({ error: "Internal server error while syncing match" });
  }
});

export default router;