import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Swords,
  PlusCircle,
  LogIn,
  Loader2,
  XCircle,
  ArrowRight,
  Users,
} from "lucide-react";
import { apiRequest } from "../lib/api";
import { getSocket } from "../lib/socket";
import { useAuth } from "../context/AuthContext";
import CFVerifyCard from "../components/CFVerifyCard";

export default function DashboardPage() {
  const { user, activeMatchId, refreshUser } = useAuth();
  const navigate = useNavigate();

  // Ranked queue state
  const [inQueue, setInQueue] = useState(false);
  const [waitSeconds, setWaitSeconds] = useState(0);
  const [eloWindow, setEloWindow] = useState(150);
  const [queueSize, setQueueSize] = useState(0);
  const [queueLoading, setQueueLoading] = useState(false);
  const [queueError, setQueueError] = useState("");

  // Create room form state
  const [mode, setMode] = useState("lockout");
  const [minRating, setMinRating] = useState(800);
  const [maxRating, setMaxRating] = useState(1600);
  const [problemCount, setProblemCount] = useState(5);
  const [durationMinutes, setDurationMinutes] = useState(30);
  const [maxPlayers, setMaxPlayers] = useState(2);
  const [tagsInput, setTagsInput] = useState("");
  const [createLoading, setCreateLoading] = useState(false);
  const [createError, setCreateError] = useState("");

  // Join room form state
  const [joinCode, setJoinCode] = useState("");
  const [joinLoading, setJoinLoading] = useState(false);
  const [joinError, setJoinError] = useState("");

  // Sync current matchmaking status on mount
  useEffect(() => {
    let cancelled = false;

    async function fetchStatus() {
      try {
        const data = await apiRequest("/api/matchmaking/status");
        if (cancelled) return;
        setInQueue(Boolean(data.inQueue));
        setQueueSize(data.queueSize || 0);
        if (data.inQueue) {
          setWaitSeconds(data.waitSeconds || 0);
          setEloWindow(data.currentEloWindow || 150);
        }
      } catch {
        // Ignore initial status errors
      }
    }

    fetchStatus();
    return () => {
      cancelled = true;
    };
  }, []);

  // Listen for live ranked match found event over Socket.IO
  useEffect(() => {
    const socket = getSocket();
    if (!socket) return;

    const handleMatchFound = (payload) => {
      setInQueue(false);
      refreshUser();
      navigate(`/match/${payload.matchId}`);
    };

    socket.on("matchmaking:found", handleMatchFound);
    return () => {
      socket.off("matchmaking:found", handleMatchFound);
    };
  }, [navigate, refreshUser]);

  // Tick wait timer every second and refresh Elo window every 5 seconds while queued
  useEffect(() => {
    if (!inQueue) return;

    const tick = setInterval(() => {
      setWaitSeconds((prev) => prev + 1);
    }, 1000);

    const poll = setInterval(async () => {
      try {
        const data = await apiRequest("/api/matchmaking/status");
        setQueueSize(data.queueSize || 0);
        if (!data.inQueue) {
          setInQueue(false);
        } else {
          setEloWindow(data.currentEloWindow || 150);
        }
      } catch {
        // Ignore transient poll errors
      }
    }, 5000);

    return () => {
      clearInterval(tick);
      clearInterval(poll);
    };
  }, [inQueue]);

  const handleJoinQueue = async () => {
    setQueueError("");
    setQueueLoading(true);

    try {
      const data = await apiRequest("/api/matchmaking/join", { method: "POST" });
      if (data.status === "MATCHED" && data.match?.id) {
        await refreshUser();
        navigate(`/match/${data.match.id}`);
        return;
      }
      setInQueue(true);
      setWaitSeconds(0);
      setEloWindow(150);
      setQueueSize(data.queueSize || 1);
    } catch (err) {
      if (err.data?.activeMatchId) {
        navigate(`/match/${err.data.activeMatchId}`);
        return;
      }
      setQueueError(err.message || "Failed to join ranked queue");
    } finally {
      setQueueLoading(false);
    }
  };

  const handleLeaveQueue = async () => {
    setQueueError("");
    setQueueLoading(true);

    try {
      await apiRequest("/api/matchmaking/leave", { method: "POST" });
      setInQueue(false);
      setWaitSeconds(0);
    } catch (err) {
      setQueueError(err.message || "Failed to leave queue");
    } finally {
      setQueueLoading(false);
    }
  };

  const handleCreateRoom = async (e) => {
    e.preventDefault();
    setCreateError("");
    setCreateLoading(true);

    const tags = tagsInput
      .split(",")
      .map((t) => t.trim().toLowerCase())
      .filter(Boolean);

    try {
      const data = await apiRequest("/api/rooms", {
        method: "POST",
        body: {
          mode,
          minRating: Number(minRating),
          maxRating: Number(maxRating),
          problemCount: Number(problemCount),
          durationMinutes: Number(durationMinutes),
          maxPlayers: Number(maxPlayers),
          tags,
        },
      });
      navigate(`/room/${data.room.code}`);
    } catch (err) {
      setCreateError(err.message || "Failed to create room");
    } finally {
      setCreateLoading(false);
    }
  };

  const handleJoinRoom = async (e) => {
    e.preventDefault();
    setJoinError("");

    const code = joinCode.trim().toUpperCase();
    if (!code) return;

    setJoinLoading(true);
    try {
      await apiRequest(`/api/rooms/${code}/join`, { method: "POST" });
      navigate(`/room/${code}`);
    } catch (err) {
      setJoinError(err.message || "Could not join room");
    } finally {
      setJoinLoading(false);
    }
  };

  const isVerified = Boolean(user?.cf_verified);

  return (
    <div className="max-w-6xl mx-auto px-4 py-8">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-8">
        <div>
          <h1 className="text-3xl font-bold text-white">Arena Dashboard</h1>
          <p className="text-slate-400 text-sm mt-1">
            Compete in 1v1 ranked Lockout duels or spin up a custom private room with friends.
          </p>
        </div>

        <div className="flex items-center gap-3 bg-slate-900 border border-slate-800 rounded-xl px-4 py-2.5">
          <div>
            <div className="text-xs text-slate-400">Your Elo</div>
            <div className="font-mono text-xl font-bold text-emerald-400">{user.elo}</div>
          </div>
          <div className="h-8 w-px bg-slate-800" />
          <div>
            <div className="text-xs text-slate-400">CF Handle</div>
            <div className="font-mono text-sm font-semibold text-white">
              {user.cf_handle || "Unlinked"}
            </div>
          </div>
        </div>
      </div>

      {/* Active Match Rejoin Banner */}
      {activeMatchId && (
        <div className="mb-6 bg-emerald-500/10 border border-emerald-500/40 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="text-emerald-300 font-semibold">
              You have a live match in progress (Match #{activeMatchId})
            </div>
            <p className="text-sm text-slate-300">
              Jump right back into the arena before the timer runs out.
            </p>
          </div>
          <button
            onClick={() => navigate(`/match/${activeMatchId}`)}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold transition cursor-pointer shrink-0"
          >
            <span>Rejoin Battle</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* CF Verification Card (shown only if not verified) */}
      {!isVerified && <CFVerifyCard />}

      {/* Ranked Matchmaking Card */}
      <div className="bg-gradient-to-br from-slate-900 to-slate-900/60 border border-slate-800 rounded-2xl p-6 mb-8">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div>
            <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-emerald-400 mb-2">
              <Swords className="w-4 h-4" />
              <span>Ranked 1v1 Lockout</span>
            </div>
            <h2 className="text-2xl font-bold text-white">Find an Elo-Matched Opponent</h2>
            <p className="text-sm text-slate-400 mt-1">
              5 unseen Codeforces problems · 30 minutes · Automatic Elo rating updates
            </p>
            <div className="flex items-center gap-2 text-xs text-slate-400 mt-3">
              <Users className="w-4 h-4 text-slate-500" />
              <span>{queueSize} player(s) currently searching</span>
            </div>
          </div>

          <div className="shrink-0">
            {!inQueue ? (
              <button
                onClick={handleJoinQueue}
                disabled={!isVerified || queueLoading}
                className="w-full md:w-auto px-7 py-3.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 disabled:cursor-not-allowed text-slate-950 font-bold text-base transition cursor-pointer"
              >
                {queueLoading ? "Entering Queue..." : "Find Ranked Match"}
              </button>
            ) : (
              <div className="bg-slate-950 border border-emerald-500/40 rounded-xl p-4 flex items-center gap-5">
                <div>
                  <div className="flex items-center gap-2 text-emerald-400 font-semibold text-sm">
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Searching... ({waitSeconds}s)</span>
                  </div>
                  <div className="text-xs text-slate-400 mt-1 font-mono">
                    Elo window: ±{eloWindow}
                  </div>
                </div>
                <button
                  onClick={handleLeaveQueue}
                  disabled={queueLoading}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 text-sm font-medium transition cursor-pointer"
                >
                  <XCircle className="w-4 h-4" />
                  <span>Cancel</span>
                </button>
              </div>
            )}
          </div>
        </div>

        {queueError && (
          <div className="mt-4 p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-300 text-sm">
            {queueError}
          </div>
        )}
      </div>

      {/* Private Rooms Grid: Create + Join */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Create Private Room */}
        <div className="lg:col-span-2 bg-slate-900 border border-slate-800 rounded-2xl p-6">
          <div className="flex items-center gap-2 mb-5">
            <PlusCircle className="w-5 h-5 text-emerald-400" />
            <h2 className="text-xl font-bold text-white">Create Private Room</h2>
          </div>

          {createError && (
            <div className="mb-4 p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-300 text-sm">
              {createError}
            </div>
          )}

          <form onSubmit={handleCreateRoom} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs text-slate-400 mb-1.5">Mode</label>
                <select
                  value={mode}
                  onChange={(e) => setMode(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-white text-sm"
                >
                  <option value="lockout">Lockout</option>
                  {/* <option value="icpc" disabled>
                    ICPC (Coming Soon)
                  </option> */}
                </select>
              </div>

              <div>
                <label className="block text-xs text-slate-400 mb-1.5">Min Rating</label>
                <input
                  type="number"
                  min={800}
                  max={3500}
                  step={100}
                  value={minRating}
                  onChange={(e) => setMinRating(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-white text-sm font-mono"
                />
              </div>

              <div>
                <label className="block text-xs text-slate-400 mb-1.5">Max Rating</label>
                <input
                  type="number"
                  min={800}
                  max={3500}
                  step={100}
                  value={maxRating}
                  onChange={(e) => setMaxRating(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-white text-sm font-mono"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs text-slate-400 mb-1.5">Problems (1–10)</label>
                <input
                  type="number"
                  min={1}
                  max={10}
                  value={problemCount}
                  onChange={(e) => setProblemCount(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-white text-sm font-mono"
                />
              </div>

              <div>
                <label className="block text-xs text-slate-400 mb-1.5">Duration (min)</label>
                <input
                  type="number"
                  min={10}
                  max={180}
                  value={durationMinutes}
                  onChange={(e) => setDurationMinutes(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-white text-sm font-mono"
                />
              </div>

              <div>
                <label className="block text-xs text-slate-400 mb-1.5">Max Players (2–4)</label>
                <input
                  type="number"
                  min={2}
                  max={4}
                  value={maxPlayers}
                  onChange={(e) => setMaxPlayers(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-white text-sm font-mono"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs text-slate-400 mb-1.5">
                Optional Tags (comma-separated, max 5)
              </label>
              <input
                type="text"
                value={tagsInput}
                onChange={(e) => setTagsInput(e.target.value)}
                placeholder="e.g. dp, greedy, graphs"
                className="w-full px-3.5 py-2 rounded-lg bg-slate-950 border border-slate-700 text-white text-sm"
              />
            </div>

            <button
              type="submit"
              disabled={!isVerified || createLoading}
              className="px-6 py-2.5 rounded-lg bg-indigo-500 hover:bg-indigo-400 disabled:opacity-40 disabled:cursor-not-allowed text-white font-semibold text-sm transition cursor-pointer"
            >
              {createLoading ? "Creating Room..." : "Create Room"}
            </button>
          </form>
        </div>

        {/* Join Private Room */}
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-2 mb-5">
              <LogIn className="w-5 h-5 text-emerald-400" />
              <h2 className="text-xl font-bold text-white">Join Room</h2>
            </div>

            <p className="text-sm text-slate-400 mb-4">
              Got a 6-character invite code from a friend? Paste it below to enter their lobby.
            </p>

            {joinError && (
              <div className="mb-4 p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-300 text-sm">
                {joinError}
              </div>
            )}

            <form onSubmit={handleJoinRoom} className="space-y-4">
              <input
                type="text"
                required
                maxLength={6}
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                placeholder="ABC234"
                className="w-full px-4 py-3 rounded-lg bg-slate-950 border border-slate-700 text-white text-center font-mono text-xl tracking-widest uppercase focus:outline-none focus:border-emerald-400"
              />

              <button
                type="submit"
                disabled={!isVerified || joinLoading}
                className="w-full py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed text-white font-semibold text-sm transition cursor-pointer"
              >
                {joinLoading ? "Joining..." : "Join Lobby"}
              </button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}