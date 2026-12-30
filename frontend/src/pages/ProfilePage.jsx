import { useEffect, useState } from "react";
import { useParams, Link } from "react-router-dom";
import {
  ShieldCheck,
  ShieldAlert,
  ExternalLink,
  Trophy,
  Swords,
  ArrowRight,
  Calendar,
} from "lucide-react";
import { apiRequest } from "../lib/api";

const HISTORY_PAGE_SIZE = 15;

export default function ProfilePage() {
  const { username } = useParams();

  const [profile, setProfile] = useState(null);
  const [matches, setMatches] = useState([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;

    async function loadProfile() {
      setLoading(true);
      setError("");
      setProfile(null);
      setMatches([]);

      try {
        const [profileData, historyData] = await Promise.all([
          apiRequest(`/api/users/${encodeURIComponent(username)}`),
          apiRequest(
            `/api/users/${encodeURIComponent(username)}/matches?limit=${HISTORY_PAGE_SIZE}&offset=0`
          ),
        ]);

        if (cancelled) return;
        setProfile(profileData.profile);
        const rows = historyData.matches || [];
        setMatches(rows);
        setHasMore(rows.length === HISTORY_PAGE_SIZE);
      } catch (err) {
        if (!cancelled) {
          setError(err.message || "Could not load user profile");
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    if (username) {
      loadProfile();
    }

    return () => {
      cancelled = true;
    };
  }, [username]);

  const handleLoadMore = async () => {
    setLoadingMore(true);
    try {
      const data = await apiRequest(
        `/api/users/${encodeURIComponent(username)}/matches?limit=${HISTORY_PAGE_SIZE}&offset=${matches.length}`
      );
      const nextRows = data.matches || [];
      setMatches((prev) => [...prev, ...nextRows]);
      setHasMore(nextRows.length === HISTORY_PAGE_SIZE);
    } catch {
      // Ignore load-more errors
    } finally {
      setLoadingMore(false);
    }
  };

  if (loading) {
    return (
      <div className="max-w-5xl mx-auto px-4 py-16 text-center text-slate-400">
        Loading profile...
      </div>
    );
  }

  if (error || !profile) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center">
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-8">
          <p className="text-rose-300 mb-5">{error || "Player not found."}</p>
          <Link
            to="/leaderboard"
            className="inline-block px-5 py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-white text-sm font-semibold"
          >
            View Leaderboard
          </Link>
        </div>
      </div>
    );
  }

  const { stats } = profile;

  return (
    <div className="max-w-5xl mx-auto px-4 py-8">
      {/* Profile Header Card */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 mb-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="flex items-center gap-4">
            <div className="w-16 h-16 rounded-2xl bg-slate-800 border border-slate-700 flex items-center justify-center text-2xl font-bold text-emerald-400 shrink-0">
              {profile.username.slice(0, 1).toUpperCase()}
            </div>
            <div>
              <div className="flex items-center gap-2.5 flex-wrap">
                <h1 className="text-2xl font-bold text-white">{profile.username}</h1>
                {profile.cf_verified ? (
                  <span className="inline-flex items-center gap-1 text-xs px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    Verified
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-xs px-2.5 py-0.5 rounded-full bg-amber-500/15 text-amber-300">
                    <ShieldAlert className="w-3.5 h-3.5" />
                    Unverified
                  </span>
                )}
              </div>

              <div className="flex items-center gap-4 mt-1.5 text-sm text-slate-400 flex-wrap">
                {profile.cf_handle ? (
                  <a
                    href={`https://codeforces.com/profile/${encodeURIComponent(profile.cf_handle)}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-mono text-slate-300 hover:text-emerald-400 transition"
                  >
                    <span>CF: {profile.cf_handle}</span>
                    <ExternalLink className="w-3.5 h-3.5 opacity-60" />
                  </a>
                ) : (
                  <span>No CF handle linked</span>
                )}
                <span className="inline-flex items-center gap-1 text-xs text-slate-500">
                  <Calendar className="w-3.5 h-3.5" />
                  Joined {new Date(profile.created_at).toLocaleDateString()}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-5 bg-slate-950 border border-slate-800 rounded-xl px-5 py-3">
            <div>
              <div className="text-xs text-slate-400">Arena Elo</div>
              <div className="font-mono text-2xl font-bold text-emerald-400">
                {profile.elo}
              </div>
            </div>
            <div className="h-9 w-px bg-slate-800" />
            <div>
              <div className="text-xs text-slate-400 flex items-center gap-1">
                <Trophy className="w-3.5 h-3.5 text-amber-400" />
                Rank
              </div>
              <div className="font-mono text-2xl font-bold text-white">
                {profile.globalRank ? `#${profile.globalRank}` : "—"}
              </div>
            </div>
          </div>
        </div>

        {/* Stats Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 mt-6 pt-6 border-t border-slate-800">
          <div className="bg-slate-950/70 rounded-xl p-3.5 border border-slate-800/80">
            <div className="text-xs text-slate-400">Matches</div>
            <div className="font-mono text-xl font-bold text-white mt-0.5">
              {stats.total_matches}
            </div>
          </div>
          <div className="bg-slate-950/70 rounded-xl p-3.5 border border-slate-800/80">
            <div className="text-xs text-slate-400">Wins</div>
            <div className="font-mono text-xl font-bold text-emerald-400 mt-0.5">
              {stats.wins}
            </div>
          </div>
          <div className="bg-slate-950/70 rounded-xl p-3.5 border border-slate-800/80">
            <div className="text-xs text-slate-400">Losses</div>
            <div className="font-mono text-xl font-bold text-rose-400 mt-0.5">
              {stats.losses}
            </div>
          </div>
          <div className="bg-slate-950/70 rounded-xl p-3.5 border border-slate-800/80">
            <div className="text-xs text-slate-400">Draws</div>
            <div className="font-mono text-xl font-bold text-slate-300 mt-0.5">
              {stats.draws}
            </div>
          </div>
          <div className="col-span-2 sm:col-span-1 bg-slate-950/70 rounded-xl p-3.5 border border-slate-800/80">
            <div className="text-xs text-slate-400">Win Rate</div>
            <div className="font-mono text-xl font-bold text-amber-300 mt-0.5">
              {stats.winRate}%
            </div>
          </div>
        </div>
      </div>

      {/* Match History */}
      <div>
        <div className="flex items-center gap-2 mb-4 px-1">
          <Swords className="w-5 h-5 text-emerald-400" />
          <h2 className="text-xl font-bold text-white">Match History</h2>
        </div>

        {matches.length === 0 ? (
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-10 text-center text-slate-400">
            No matches played yet.
          </div>
        ) : (
          <div className="space-y-3">
            {matches.map((m) => {
              const badgeStyles =
                m.outcome === "WIN"
                  ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/30"
                  : m.outcome === "LOSS"
                    ? "bg-rose-500/15 text-rose-300 border-rose-500/30"
                    : m.outcome === "DRAW"
                      ? "bg-slate-700/40 text-slate-300 border-slate-600/40"
                      : "bg-amber-500/15 text-amber-300 border-amber-500/30";

              return (
                <div
                  key={m.id}
                  className="bg-slate-900 border border-slate-800 hover:border-slate-700 rounded-2xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4 transition"
                >
                  <div className="space-y-2">
                    <div className="flex items-center gap-2.5 flex-wrap">
                      <span
                        className={`text-xs font-bold px-2.5 py-0.5 rounded-md border ${badgeStyles}`}
                      >
                        {m.outcome}
                      </span>
                      <span className="text-xs px-2 py-0.5 rounded bg-slate-800 text-slate-300 uppercase">
                        {m.is_ranked ? "Ranked" : "Private"} · {m.mode}
                      </span>
                      <span className="text-xs text-slate-500 font-mono">
                        Match #{m.id}
                      </span>
                      <span className="text-xs text-slate-500">
                        {new Date(m.started_at).toLocaleString()}
                      </span>
                    </div>

                    <div className="flex items-center gap-3 flex-wrap text-sm">
                      {(m.players || []).map((p) => (
                        <span
                          key={p.id}
                          className="inline-flex items-center gap-1.5 bg-slate-950 border border-slate-800 px-3 py-1 rounded-lg"
                        >
                          <Link
                            to={`/profile/${p.username}`}
                            className="font-medium text-white hover:text-emerald-400 transition"
                          >
                            {p.username}
                          </Link>
                          <span className="font-mono text-xs text-emerald-400 font-bold">
                            {p.score}
                          </span>
                        </span>
                      ))}
                    </div>
                  </div>

                  <div className="flex items-center gap-4 shrink-0">
                    {m.eloDelta !== null && (
                      <div className="text-right font-mono">
                        <div className="text-xs text-slate-500">Elo</div>
                        <div
                          className={`font-bold ${
                            m.eloDelta > 0
                              ? "text-emerald-400"
                              : m.eloDelta < 0
                                ? "text-rose-400"
                                : "text-slate-400"
                          }`}
                        >
                          {m.eloDelta >= 0 ? `+${m.eloDelta}` : m.eloDelta}
                        </div>
                      </div>
                    )}

                    <Link
                      to={`/match/${m.id}`}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-white text-sm font-medium transition"
                    >
                      <span>View</span>
                      <ArrowRight className="w-4 h-4" />
                    </Link>
                  </div>
                </div>
              );
            })}

            {hasMore && (
              <div className="pt-2 text-center">
                <button
                  onClick={handleLoadMore}
                  disabled={loadingMore}
                  className="px-6 py-2.5 rounded-xl bg-slate-900 border border-slate-800 hover:bg-slate-800 disabled:opacity-50 text-slate-200 text-sm font-semibold transition cursor-pointer"
                >
                  {loadingMore ? "Loading..." : "Load More Matches"}
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}