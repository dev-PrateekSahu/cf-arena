import { useEffect, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import {
  Copy,
  Check,
  Crown,
  Users,
  Play,
  LogOut,
  Clock,
  Settings,
  ArrowLeft,
} from "lucide-react";
import { apiRequest } from "../lib/api";
import { getSocket } from "../lib/socket";
import { useAuth } from "../context/AuthContext";

export default function RoomPage() {
  const { code: rawCode } = useParams();
  const code = (rawCode || "").trim().toUpperCase();
  const { user, refreshUser } = useAuth();
  const navigate = useNavigate();

  const [room, setRoom] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [actionLoading, setActionLoading] = useState(false);
  const [copied, setCopied] = useState(false);

  // Load room details on mount (auto-redirect if active, auto-join if opened via invite link)
  useEffect(() => {
    let cancelled = false;

    async function loadRoom() {
      setLoading(true);
      setError("");

      try {
        const data = await apiRequest(`/api/rooms/${code}`);
        if (cancelled) return;

        const fetchedRoom = data.room;

        if (fetchedRoom.status === "ACTIVE" && fetchedRoom.matchId) {
          navigate(`/match/${fetchedRoom.matchId}`, { replace: true });
          return;
        }

        const isMember = fetchedRoom.players.some((p) => p.id === user.id);

        if (!isMember && fetchedRoom.status === "WAITING" && user.cf_verified) {
          try {
            const joinData = await apiRequest(`/api/rooms/${code}/join`, {
              method: "POST",
            });
            if (!cancelled) {
              setRoom(joinData.room);
            }
          } catch {
            if (!cancelled) {
              setRoom(fetchedRoom);
            }
          }
        } else {
          setRoom(fetchedRoom);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err.message || "Could not load room");
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    if (code) {
      loadRoom();
    }

    return () => {
      cancelled = true;
    };
  }, [code, user.id, user.cf_verified, navigate]);

  // Subscribe to real-time lobby updates over Socket.IO
  useEffect(() => {
    const socket = getSocket();
    if (!socket || !code) return;

    const subscribe = () => {
      socket.emit("room:subscribe", code);
    };

    subscribe();
    socket.on("connect", subscribe);

    const handleUpdated = (payload) => {
      if (payload?.room) {
        setRoom(payload.room);
      }
    };

    const handleClosed = () => {
      navigate("/", { replace: true });
    };

    const handleStarted = (payload) => {
      if (payload?.matchId) {
        refreshUser();
        navigate(`/match/${payload.matchId}`, { replace: true });
      }
    };

    socket.on("room:updated", handleUpdated);
    socket.on("room:closed", handleClosed);
    socket.on("room:started", handleStarted);

    return () => {
      socket.emit("room:unsubscribe", code);
      socket.off("connect", subscribe);
      socket.off("room:updated", handleUpdated);
      socket.off("room:closed", handleClosed);
      socket.off("room:started", handleStarted);
    };
  }, [code, navigate, refreshUser]);

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard blocked
    }
  };

  const handleStartMatch = async () => {
    setError("");
    setActionLoading(true);

    try {
      const data = await apiRequest(`/api/rooms/${code}/start`, {
        method: "POST",
      });
      await refreshUser();
      if (data.match?.id) {
        navigate(`/match/${data.match.id}`, { replace: true });
      }
    } catch (err) {
      setError(err.message || "Failed to start match");
    } finally {
      setActionLoading(false);
    }
  };

  const handleLeaveRoom = async () => {
    setError("");
    setActionLoading(true);

    try {
      await apiRequest(`/api/rooms/${code}/leave`, { method: "POST" });
      navigate("/", { replace: true });
    } catch (err) {
      setError(err.message || "Failed to leave room");
      setActionLoading(false);
    }
  };

  if (loading) {
    return (
      <div className="max-w-4xl mx-auto px-4 py-16 text-center text-slate-400">
        Loading room {code}...
      </div>
    );
  }

  if (!room) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center">
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-8">
          <p className="text-rose-300 mb-6">{error || "Room not found or expired."}</p>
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

  const isHost = room.hostId === user.id;
  const canStart = isHost && room.status === "WAITING" && room.players.length >= 2;

  return (
    <div className="max-w-4xl mx-auto px-4 py-8">
      {/* Top Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
        <div>
          <div className="text-xs uppercase tracking-wider text-slate-400 mb-1">
            Private Battle Lobby
          </div>
          <div className="flex items-center gap-3">
            <h1 className="font-mono text-3xl font-bold tracking-widest text-white">
              {room.code}
            </h1>
            <button
              onClick={handleCopyCode}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium transition cursor-pointer"
            >
              {copied ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copy Code</span>
                </>
              )}
            </button>
          </div>
        </div>

        <div className="flex items-center gap-3">
          {room.status === "WAITING" && (
            <button
              onClick={handleLeaveRoom}
              disabled={actionLoading}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-slate-800 hover:bg-rose-500/20 hover:text-rose-300 text-slate-300 text-sm font-medium transition cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              <span>Leave</span>
            </button>
          )}

          {isHost && room.status === "WAITING" && (
            <button
              onClick={handleStartMatch}
              disabled={!canStart || actionLoading}
              className="inline-flex items-center gap-2 px-6 py-2.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 disabled:cursor-not-allowed text-slate-950 font-bold text-sm transition cursor-pointer"
            >
              <Play className="w-4 h-4" />
              <span>{actionLoading ? "Picking Problems..." : "Start Battle"}</span>
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="mb-6 p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-sm">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {/* Players List */}
        <div className="md:col-span-2 bg-slate-900 border border-slate-800 rounded-2xl p-6">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <Users className="w-5 h-5 text-emerald-400" />
              <h2 className="text-lg font-bold text-white">
                Players ({room.players.length}/{room.maxPlayers})
              </h2>
            </div>
            <span className="text-xs px-2.5 py-1 rounded-full bg-amber-500/15 text-amber-300 font-medium">
              {room.status}
            </span>
          </div>

          <div className="space-y-3">
            {room.players.map((p) => (
              <div
                key={p.id}
                className="flex items-center justify-between p-4 rounded-xl bg-slate-950 border border-slate-800"
              >
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-full bg-slate-800 flex items-center justify-center font-bold text-emerald-400">
                    {p.username.slice(0, 1).toUpperCase()}
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-white">{p.username}</span>
                      {p.id === room.hostId && (
                        <span className="inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded bg-amber-500/15 text-amber-300">
                          <Crown className="w-3 h-3" />
                          Host
                        </span>
                      )}
                      {p.id === user.id && (
                        <span className="text-xs text-slate-400">(You)</span>
                      )}
                    </div>
                    <div className="text-xs font-mono text-slate-400">
                      CF: {p.cf_handle}
                    </div>
                  </div>
                </div>

                <div className="text-right">
                  <div className="text-xs text-slate-500">Elo</div>
                  <div className="font-mono font-bold text-emerald-400">{p.elo}</div>
                </div>
              </div>
            ))}
          </div>

          {room.players.length < 2 && (
            <p className="mt-5 text-sm text-slate-400">
              Share room code <span className="font-mono text-white">{room.code}</span> with a
              friend. At least 2 players are needed to start.
            </p>
          )}
          {!isHost && room.players.length >= 2 && room.status === "WAITING" && (
            <p className="mt-5 text-sm text-emerald-400">
              Ready! Waiting for the host to start the match...
            </p>
          )}
        </div>

        {/* Room Settings Summary */}
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6">
          <div className="flex items-center gap-2 mb-4">
            <Settings className="w-5 h-5 text-indigo-400" />
            <h2 className="text-lg font-bold text-white">Match Settings</h2>
          </div>

          <dl className="space-y-3 text-sm">
            <div className="flex justify-between">
              <dt className="text-slate-400">Mode</dt>
              <dd className="font-semibold uppercase text-white">{room.mode}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-400">Rating Range</dt>
              <dd className="font-mono text-white">
                {room.minRating} – {room.maxRating}
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-400">Problems</dt>
              <dd className="font-mono text-white">{room.problemCount}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-400 flex items-center gap-1">
                <Clock className="w-3.5 h-3.5" /> Duration
              </dt>
              <dd className="font-mono text-white">{room.durationMinutes} min</dd>
            </div>
            <div className="pt-2 border-t border-slate-800">
              <dt className="text-slate-400 mb-2">Tags</dt>
              <dd className="flex flex-wrap gap-1.5">
                {room.tags && room.tags.length > 0 ? (
                  room.tags.map((tag) => (
                    <span
                      key={tag}
                      className="text-xs px-2 py-0.5 rounded bg-slate-800 text-slate-300"
                    >
                      {tag}
                    </span>
                  ))
                ) : (
                  <span className="text-xs text-slate-500">Any tag</span>
                )}
              </dd>
            </div>
          </dl>
        </div>
      </div>
    </div>
  );
}