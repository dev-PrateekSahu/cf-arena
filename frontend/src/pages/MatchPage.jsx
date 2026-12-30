import { useEffect, useState } from "react";
import { useParams, useNavigate, Link } from "react-router-dom";
import {
  Clock,
  RefreshCw,
  ExternalLink,
  CheckCircle2,
  Trophy,
  Swords,
  Lock,
  ArrowLeft,
} from "lucide-react";
import { apiRequest } from "../lib/api";
import { getSocket } from "../lib/socket";
import { useAuth } from "../context/AuthContext";

function formatClock(totalSeconds) {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const pad = (n) => String(n).padStart(2, "0");

  if (hrs > 0) {
    return `${pad(hrs)}:${pad(mins)}:${pad(secs)}`;
  }
  return `${pad(mins)}:${pad(secs)}`;
}

export default function MatchPage() {
  const { id } = useParams();
  const matchId = Number(id);
  const { user, refreshUser } = useAuth();
  const navigate = useNavigate();

  const [match, setMatch] = useState(null);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [bannerMsg, setBannerMsg] = useState("");
  const [error, setError] = useState("");

  // Fetch initial match state
  useEffect(() => {
    let cancelled = false;

    async function loadMatch() {
      setLoading(true);
      setError("");

      try {
        const data = await apiRequest(`/api/matches/${matchId}`);
        if (cancelled) return;
        setMatch(data.match);
        setSecondsLeft(data.match.remainingSeconds || 0);
      } catch (err) {
        if (!cancelled) {
          setError(err.message || "Could not load match");
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    if (Number.isInteger(matchId) && matchId > 0) {
      loadMatch();
    } else {
      setError("Invalid match ID");
      setLoading(false);
    }

    return () => {
      cancelled = true;
    };
  }, [matchId]);

  // Subscribe to real-time scoreboard & finish broadcasts via Socket.IO
  useEffect(() => {
    const socket = getSocket();
    if (!socket || !Number.isInteger(matchId) || matchId <= 0) return;

    const subscribe = () => {
      socket.emit("match:subscribe", matchId);
    };

    subscribe();
    socket.on("connect", subscribe);

    const handleUpdated = (payload) => {
      if (payload?.match) {
        setMatch(payload.match);
        setSecondsLeft(payload.match.remainingSeconds || 0);
        if (payload.newSolvesCount > 0) {
          setBannerMsg(`${payload.newSolvesCount} new solve(s) recorded!`);
          setTimeout(() => setBannerMsg(""), 4000);
        }
      }
    };

    const handleFinished = (payload) => {
      if (payload?.match) {
        setMatch(payload.match);
        setSecondsLeft(0);
      }
      refreshUser();
    };

    socket.on("match:updated", handleUpdated);
    socket.on("match:finished", handleFinished);

    return () => {
      socket.emit("match:unsubscribe", matchId);
      socket.off("connect", subscribe);
      socket.off("match:updated", handleUpdated);
      socket.off("match:finished", handleFinished);
    };
  }, [matchId, refreshUser]);

  // Smooth 1-second local countdown synced against ends_at
  useEffect(() => {
    if (!match || match.status !== "ACTIVE") {
      setSecondsLeft(0);
      return;
    }

    const endMs = new Date(match.ends_at).getTime();

    const updateClock = () => {
      const remaining = Math.max(0, Math.floor((endMs - Date.now()) / 1000));
      setSecondsLeft(remaining);
    };

    updateClock();
    const timer = setInterval(updateClock, 1000);
    return () => clearInterval(timer);
  }, [match]);

  const handleManualSync = async () => {
    setError("");
    setSyncing(true);

    try {
      const data = await apiRequest(`/api/matches/${matchId}/sync`, {
        method: "POST",
      });
      if (data.match) {
        setMatch(data.match);
        setSecondsLeft(data.match.remainingSeconds || 0);
      }
      if (data.message) {
        setBannerMsg(data.message);
        setTimeout(() => setBannerMsg(""), 3500);
      }
      if (data.matchFinished) {
        refreshUser();
      }
    } catch (err) {
      setError(err.message || "Failed to sync with Codeforces");
    } finally {
      setSyncing(false);
    }
  };

  if (loading) {
    return (
      <div className="max-w-6xl mx-auto px-4 py-16 text-center text-slate-400">
        Loading battle arena...
      </div>
    );
  }

  if (!match) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center">
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-8">
          <p className="text-rose-300 mb-6">{error || "Match not found."}</p>
          <button
            onClick={() => navigate("/")}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-white text-sm font-semibold cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to Dashboard</span>
          </button>
        </div>
      </div>
    );
  }

  const isFinished = match.status === "FINISHED";
  const winner = match.players.find((p) => p.id === match.winner_id);
  const amParticipant = match.players.some((p) => p.id === user.id);

  let resultHeadline = "Match Finished";
  if (isFinished) {
    if (!winner) {
      resultHeadline = "Match Ended in a Draw";
    } else if (amParticipant && winner.id === user.id) {
      resultHeadline = "Victory! You Won the Duel";
    } else if (amParticipant) {
      resultHeadline = `Defeat — ${winner.username} Won`;
    } else {
      resultHeadline = `Winner: ${winner.username}`;
    }
  }

  return (
    <div className="max-w-6xl mx-auto px-4 py-8">
      {/* Top Match Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6 bg-slate-900 border border-slate-800 rounded-2xl p-5">
        <div>
          <div className="flex items-center gap-2 text-xs uppercase tracking-wider mb-1">
            <Swords className="w-4 h-4 text-emerald-400" />
            <span className="text-emerald-400 font-semibold">
              {match.is_ranked ? "Ranked 1v1" : "Private Battle"} · {match.mode}
            </span>
            <span className="text-slate-500">· Match #{match.id}</span>
          </div>
          <h1 className="text-xl font-bold text-white">
            {match.players.map((p) => p.username).join(" vs ")}
          </h1>
        </div>

        <div className="flex items-center gap-4">
          <div
            className={`flex items-center gap-2 px-4 py-2 rounded-xl border font-mono text-2xl font-bold ${
              isFinished
                ? "bg-slate-950 border-slate-700 text-slate-400"
                : secondsLeft <= 120
                  ? "bg-rose-500/10 border-rose-500/40 text-rose-300"
                  : "bg-slate-950 border-slate-800 text-white"
            }`}
          >
            <Clock className="w-5 h-5 text-emerald-400" />
            <span>{isFinished ? "00:00" : formatClock(secondsLeft)}</span>
          </div>

          {!isFinished && (
            <button
              onClick={handleManualSync}
              disabled={syncing}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-white text-sm font-semibold transition cursor-pointer"
              title="Auto-syncs every 12s — click for manual check"
            >
              <RefreshCw className={`w-4 h-4 ${syncing ? "animate-spin" : ""}`} />
              <span>{syncing ? "Syncing..." : "Sync Now"}</span>
            </button>
          )}
        </div>
      </div>

      {/* Match Finished Banner */}
      {isFinished && (
        <div className="mb-6 bg-gradient-to-r from-amber-500/15 via-emerald-500/10 to-slate-900 border border-amber-500/40 rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <Trophy className="w-10 h-10 text-amber-400 shrink-0" />
            <div>
              <h2 className="text-2xl font-bold text-white">{resultHeadline}</h2>
              <p className="text-sm text-slate-300 mt-0.5">
                {match.is_ranked
                  ? "Final Elo ratings have been updated on the leaderboard."
                  : "Final scores are locked in."}
              </p>
            </div>
          </div>

          <button
            onClick={() => navigate("/")}
            className="px-5 py-2.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-sm transition cursor-pointer shrink-0"
          >
            Back to Dashboard
          </button>
        </div>
      )}

      {bannerMsg && (
        <div className="mb-5 p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-sm">
          {bannerMsg}
        </div>
      )}

      {error && (
        <div className="mb-5 p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-sm">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Problems List */}
        <div className="lg:col-span-2 space-y-3">
          <div className="flex items-center justify-between px-1">
            <h2 className="text-lg font-bold text-white">Problems</h2>
            {!isFinished && (
              <span className="text-xs text-slate-400">
                Auto-polling Codeforces every 12s
              </span>
            )}
          </div>

          {match.problems.map((prob) => {
            const isSolved = prob.solved_by_user_id !== null;
            const solvedByMe = prob.solved_by_user_id === user.id;

            return (
              <div
                key={`${prob.contest_id}-${prob.problem_index}`}
                className={`rounded-2xl border p-5 transition ${
                  isSolved
                    ? solvedByMe
                      ? "bg-emerald-500/10 border-emerald-500/40"
                      : "bg-rose-500/10 border-rose-500/30"
                    : "bg-slate-900 border-slate-800 hover:border-slate-700"
                }`}
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <div className="flex items-center gap-2.5 flex-wrap">
                      <span className="font-mono text-xs font-bold px-2.5 py-1 rounded-md bg-indigo-500/20 text-indigo-300">
                        {prob.points} pts
                      </span>
                      <span className="font-mono text-xs px-2 py-0.5 rounded bg-slate-800 text-slate-300">
                        {prob.contest_id}
                        {prob.problem_index}
                      </span>
                      {prob.rating && (
                        <span className="font-mono text-xs text-amber-300">
                          ★ {prob.rating}
                        </span>
                      )}
                    </div>

                    <h3 className="text-lg font-semibold text-white mt-2">
                      {prob.name}
                    </h3>

                    {isSolved ? (
                      <div className="flex items-center gap-1.5 mt-2 text-xs font-medium">
                        {solvedByMe ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                        ) : (
                          <Lock className="w-4 h-4 text-rose-400" />
                        )}
                        <span className={solvedByMe ? "text-emerald-300" : "text-rose-300"}>
                          Claimed by {prob.solved_by_username || "Opponent"}
                        </span>
                      </div>
                    ) : (
                      <div className="text-xs text-slate-500 mt-2">Unclaimed</div>
                    )}
                  </div>

                  <a
                    href={prob.url}
                    target="_blank"
                    rel="noreferrer"
                    className={`inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold transition shrink-0 ${
                      isSolved
                        ? "bg-slate-800 hover:bg-slate-700 text-slate-300"
                        : "bg-emerald-500 hover:bg-emerald-400 text-slate-950"
                    }`}
                  >
                    <span>Open on CF</span>
                    <ExternalLink className="w-4 h-4" />
                  </a>
                </div>
              </div>
            );
          })}
        </div>

        {/* Live Scoreboard */}
        <div>
          <h2 className="text-lg font-bold text-white mb-3 px-1">Scoreboard</h2>
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-3">
            {match.players.map((p, idx) => {
              const eloDelta =
                p.elo_after !== null && p.elo_before !== null
                  ? p.elo_after - p.elo_before
                  : null;

              return (
                <div
                  key={p.id}
                  className={`p-4 rounded-xl border flex items-center justify-between ${
                    p.id === user.id
                      ? "bg-slate-950 border-emerald-500/40"
                      : "bg-slate-950 border-slate-800"
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <div className="font-mono text-sm font-bold text-slate-500 w-5">
                      #{idx + 1}
                    </div>
                    <div>
                      <Link
                        to={`/profile/${p.username}`}
                        className="font-semibold text-white hover:text-emerald-400 transition"
                      >
                        {p.username}
                      </Link>
                      <div className="text-xs font-mono text-slate-400">
                        {p.cf_handle}
                      </div>
                      <div className="text-xs font-mono text-slate-500 mt-0.5">
                        Elo: {p.elo_after ?? p.elo_before}
                        {eloDelta !== null && (
                          <span
                            className={`ml-1.5 font-semibold ${
                              eloDelta > 0
                                ? "text-emerald-400"
                                : eloDelta < 0
                                  ? "text-rose-400"
                                  : "text-slate-400"
                            }`}
                          >
                            ({eloDelta >= 0 ? `+${eloDelta}` : eloDelta})
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="text-right">
                    <div className="font-mono text-2xl font-bold text-emerald-400">
                      {p.score}
                    </div>
                    <div className="text-[11px] uppercase text-slate-500">pts</div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}