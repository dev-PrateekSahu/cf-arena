import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Trophy, ExternalLink, ChevronLeft, ChevronRight } from "lucide-react";
import { apiRequest } from "../lib/api";
import { useAuth } from "../context/AuthContext";

const PAGE_SIZE = 25;

export default function LeaderboardPage() {
  const { user } = useAuth();

  const [players, setPlayers] = useState([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;

    async function loadLeaderboard() {
      setLoading(true);
      setError("");

      try {
        const data = await apiRequest(
          `/api/leaderboard?limit=${PAGE_SIZE}&offset=${offset}`
        );
        if (cancelled) return;
        setPlayers(data.leaderboard || []);
        setTotal(data.total || 0);
      } catch (err) {
        if (!cancelled) {
          setError(err.message || "Failed to load leaderboard");
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    loadLeaderboard();
    return () => {
      cancelled = true;
    };
  }, [offset]);

  const hasPrev = offset > 0;
  const hasNext = offset + PAGE_SIZE < total;

  return (
    <div className="max-w-5xl mx-auto px-4 py-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
        <div className="flex items-center gap-3">
          <Trophy className="w-7 h-7 text-amber-400" />
          <div>
            <h1 className="text-3xl font-bold text-white">Global Leaderboard</h1>
            <p className="text-sm text-slate-400">
              Ranked by Arena Elo across {total} verified player(s)
            </p>
          </div>
        </div>
      </div>

      {error && (
        <div className="mb-6 p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-sm">
          {error}
        </div>
      )}

      <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden">
        {loading ? (
          <div className="p-12 text-center text-slate-400">Loading rankings...</div>
        ) : players.length === 0 ? (
          <div className="p-12 text-center text-slate-400">
            No verified players on the leaderboard yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-800 text-xs uppercase tracking-wider text-slate-400 bg-slate-950/60">
                  <th className="py-3.5 px-5 w-20">Rank</th>
                  <th className="py-3.5 px-5">Player</th>
                  <th className="py-3.5 px-5">CF Handle</th>
                  <th className="py-3.5 px-5 text-right">Elo</th>
                  <th className="py-3.5 px-5 text-right">Matches</th>
                  <th className="py-3.5 px-5 text-right">Wins</th>
                  <th className="py-3.5 px-5 text-right">Win Rate</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70 text-sm">
                {players.map((p) => {
                  const isMe = user && p.id === user.id;
                  const rankColor =
                    p.rank === 1
                      ? "text-amber-400"
                      : p.rank === 2
                        ? "text-slate-300"
                        : p.rank === 3
                          ? "text-amber-600"
                          : "text-slate-500";

                  return (
                    <tr
                      key={p.id}
                      className={`transition ${
                        isMe
                          ? "bg-emerald-500/10 hover:bg-emerald-500/15"
                          : "hover:bg-slate-800/40"
                      }`}
                    >
                      <td className={`py-4 px-5 font-mono font-bold ${rankColor}`}>
                        #{p.rank}
                      </td>
                      <td className="py-4 px-5">
                        <Link
                          to={`/profile/${p.username}`}
                          className="font-semibold text-white hover:text-emerald-400 transition"
                        >
                          {p.username}
                        </Link>
                        {isMe && (
                          <span className="ml-2 text-xs px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300">
                            You
                          </span>
                        )}
                      </td>
                      <td className="py-4 px-5">
                        <a
                          href={`https://codeforces.com/profile/${encodeURIComponent(p.cf_handle)}`}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 font-mono text-xs text-slate-300 hover:text-emerald-400 transition"
                        >
                          <span>{p.cf_handle}</span>
                          <ExternalLink className="w-3 h-3 opacity-60" />
                        </a>
                      </td>
                      <td className="py-4 px-5 text-right font-mono font-bold text-emerald-400">
                        {p.elo}
                      </td>
                      <td className="py-4 px-5 text-right font-mono text-slate-300">
                        {p.matches_played}
                      </td>
                      <td className="py-4 px-5 text-right font-mono text-slate-300">
                        {p.wins}
                      </td>
                      <td className="py-4 px-5 text-right font-mono text-slate-400">
                        {p.winRate}%
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Pagination */}
      {total > PAGE_SIZE && (
        <div className="flex items-center justify-between mt-5 text-sm">
          <span className="text-slate-400">
            Showing {offset + 1}–{Math.min(offset + PAGE_SIZE, total)} of {total}
          </span>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setOffset((prev) => Math.max(0, prev - PAGE_SIZE))}
              disabled={!hasPrev}
              className="inline-flex items-center gap-1 px-3.5 py-2 rounded-lg bg-slate-900 border border-slate-800 hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed text-slate-200 cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
              <span>Prev</span>
            </button>
            <button
              onClick={() => setOffset((prev) => prev + PAGE_SIZE)}
              disabled={!hasNext}
              className="inline-flex items-center gap-1 px-3.5 py-2 rounded-lg bg-slate-900 border border-slate-800 hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed text-slate-200 cursor-pointer"
            >
              <span>Next</span>
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}