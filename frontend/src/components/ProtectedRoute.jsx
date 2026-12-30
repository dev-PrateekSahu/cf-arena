import { Navigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";

function ArenaSkeleton() {
  return (
    <div className="max-w-6xl mx-auto px-4 py-8 animate-pulse">
      {/* Header + Elo card skeleton */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-8">
        <div className="space-y-2.5">
          <div className="h-8 w-56 rounded-lg bg-slate-800/80" />
          <div className="h-4 w-80 max-w-full rounded bg-slate-800/60" />
        </div>
        <div className="h-16 w-60 rounded-xl bg-slate-900 border border-slate-800 p-3 flex items-center justify-between">
          <div className="space-y-2">
            <div className="h-3 w-12 rounded bg-slate-800" />
            <div className="h-5 w-16 rounded bg-slate-800" />
          </div>
          <div className="h-8 w-px bg-slate-800" />
          <div className="space-y-2">
            <div className="h-3 w-16 rounded bg-slate-800" />
            <div className="h-4 w-20 rounded bg-slate-800" />
          </div>
        </div>
      </div>

      {/* Ranked Matchmaking hero card skeleton */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 mb-8 flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div className="space-y-3 flex-1">
          <div className="h-4 w-36 rounded bg-slate-800" />
          <div className="h-7 w-72 max-w-full rounded-lg bg-slate-800/90" />
          <div className="h-4 w-96 max-w-full rounded bg-slate-800/60" />
          <div className="h-3.5 w-44 rounded bg-slate-800/50 pt-1" />
        </div>
        <div className="h-12 w-full md:w-48 rounded-xl bg-slate-800" />
      </div>

      {/* Create Room + Join Room cards skeleton */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-5">
          <div className="h-6 w-48 rounded bg-slate-800" />
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="h-10 rounded-lg bg-slate-800/70" />
            <div className="h-10 rounded-lg bg-slate-800/70" />
            <div className="h-10 rounded-lg bg-slate-800/70" />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="h-10 rounded-lg bg-slate-800/70" />
            <div className="h-10 rounded-lg bg-slate-800/70" />
            <div className="h-10 rounded-lg bg-slate-800/70" />
          </div>
          <div className="h-10 rounded-lg bg-slate-800/70" />
          <div className="h-10 w-36 rounded-lg bg-slate-800" />
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-4">
          <div className="h-6 w-32 rounded bg-slate-800" />
          <div className="space-y-2">
            <div className="h-3.5 w-full rounded bg-slate-800/60" />
            <div className="h-3.5 w-3/4 rounded bg-slate-800/60" />
          </div>
          <div className="h-12 w-full rounded-lg bg-slate-800/80" />
          <div className="h-10 w-full rounded-lg bg-slate-800" />
        </div>
      </div>
    </div>
  );
}

export default function ProtectedRoute({ children }) {
  const { user, loading } = useAuth();

  if (loading) {
    return <ArenaSkeleton />;
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  return children;
}