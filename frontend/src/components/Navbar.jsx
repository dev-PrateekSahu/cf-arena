import { Link, useNavigate } from "react-router-dom";
import { Swords, Trophy, LogOut, ShieldCheck, ShieldAlert } from "lucide-react";
import { useAuth } from "../context/AuthContext";

export default function Navbar() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const handleLogout = () => {
    logout();
    navigate("/login");
  };

  return (
    <nav className="border-b border-slate-800 bg-slate-900/80 backdrop-blur sticky top-0 z-40">
      <div className="max-w-6xl mx-auto px-4 h-16 flex items-center justify-between">
        <Link to="/" className="flex items-center gap-2 font-bold text-lg text-white">
          <Swords className="w-5 h-5 text-emerald-400" />
          <span>CF Arena</span>
        </Link>

        <div className="flex items-center gap-5 text-sm">
          <Link
            to="/leaderboard"
            className="flex items-center gap-1.5 text-slate-300 hover:text-white transition"
          >
            <Trophy className="w-4 h-4 text-amber-400" />
            <span>Leaderboard</span>
          </Link>

          {user ? (
            <>
              <Link
                to={`/profile/${user.username}`}
                className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 transition"
              >
                <span className="font-medium text-white">{user.username}</span>
                <span className="font-mono text-xs text-emerald-400">{user.elo}</span>
                {user.cf_verified ? (
                  <ShieldCheck className="w-4 h-4 text-emerald-400" title="CF Verified" />
                ) : (
                  <ShieldAlert className="w-4 h-4 text-amber-400" title="CF Unverified" />
                )}
              </Link>

              <button
                onClick={handleLogout}
                className="flex items-center gap-1.5 text-slate-400 hover:text-rose-400 transition cursor-pointer"
                title="Log out"
              >
                <LogOut className="w-4 h-4" />
                <span className="hidden sm:inline">Logout</span>
              </button>
            </>
          ) : (
            <div className="flex items-center gap-3">
              <Link to="/login" className="text-slate-300 hover:text-white transition">
                Login
              </Link>
              <Link
                to="/signup"
                className="px-3.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold transition"
              >
                Sign up
              </Link>
            </div>
          )}
        </div>
      </div>
    </nav>
  );
}