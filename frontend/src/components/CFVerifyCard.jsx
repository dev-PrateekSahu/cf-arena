import { useState } from "react";
import { ShieldAlert, ExternalLink, CheckCircle2 } from "lucide-react";
import { apiRequest } from "../lib/api";
import { useAuth } from "../context/AuthContext";

export default function CFVerifyCard() {
  const { refreshUser } = useAuth();

  const [cfHandle, setCfHandle] = useState("");
  const [challenge, setChallenge] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [successMsg, setSuccessMsg] = useState("");

  const handleStart = async (e) => {
    e.preventDefault();
    setError("");
    setSuccessMsg("");
    setLoading(true);

    try {
      const data = await apiRequest("/api/cf/verify/start", {
        method: "POST",
        body: { cf_handle: cfHandle.trim() },
      });
      setChallenge(data);
    } catch (err) {
      setError(err.message || "Failed to start Codeforces verification");
    } finally {
      setLoading(false);
    }
  };

  const handleConfirm = async () => {
    setError("");
    setLoading(true);

    try {
      await apiRequest("/api/cf/verify/confirm", {
        method: "POST",
      });
      setSuccessMsg("Codeforces handle verified! You can now enter battles.");
      setChallenge(null);
      await refreshUser();
    } catch (err) {
      setError(err.message || "Verification check failed. Did you submit a Compilation Error?");
    } finally {
      setLoading(false);
    }
  };

  const problemUrl =
    challenge?.problem?.url || "https://codeforces.com/problemset/problem/4/A";
  const problemLabel = challenge?.problem
    ? `${challenge.problem.contest_id}${challenge.problem.problem_index} — ${challenge.problem.name}`
    : "Open Codeforces Problem";

  return (
    <div className="bg-amber-500/10 border border-amber-500/30 rounded-2xl p-6 mb-6">
      <div className="flex items-start gap-3 mb-4">
        <ShieldAlert className="w-6 h-6 text-amber-400 shrink-0 mt-0.5" />
        <div>
          <h2 className="text-lg font-semibold text-white">
            Verify your Codeforces handle to unlock battles
          </h2>
          <p className="text-sm text-slate-300 mt-1">
            Enter your handle, submit a deliberate{" "}
            <span className="font-mono text-amber-300">COMPILATION_ERROR</span> to the assigned
            problem within 2 minutes, then click verify.
          </p>
        </div>
      </div>

      {error && (
        <div className="mb-4 p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-300 text-sm">
          {error}
        </div>
      )}

      {successMsg && (
        <div className="mb-4 p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-sm flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4" />
          <span>{successMsg}</span>
        </div>
      )}

      {!challenge ? (
        <form onSubmit={handleStart} className="flex flex-col sm:flex-row gap-3">
          <input
            type="text"
            required
            value={cfHandle}
            onChange={(e) => setCfHandle(e.target.value)}
            placeholder="Your Codeforces handle (e.g. tourist)"
            className="flex-1 px-3.5 py-2.5 rounded-lg bg-slate-950 border border-slate-700 text-white focus:outline-none focus:border-amber-400"
          />
          <button
            type="submit"
            disabled={loading}
            className="px-5 py-2.5 rounded-lg bg-amber-400 hover:bg-amber-300 disabled:opacity-50 text-slate-950 font-semibold transition cursor-pointer"
          >
            {loading ? "Starting..." : "Start Verification"}
          </button>
        </form>
      ) : (
        <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-4 space-y-3">
          <p className="text-sm text-slate-200">
            1. Open the problem below and submit invalid code (so Codeforces gives a{" "}
            <span className="font-mono text-amber-300">COMPILATION_ERROR</span>) within 2 minutes
            using handle{" "}
            <span className="font-mono font-semibold text-white">
              {challenge.cf_handle || cfHandle}
            </span>
            :
          </p>

          <a
            href={problemUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-emerald-400 hover:underline"
          >
            <span>{problemLabel}</span>
            <ExternalLink className="w-4 h-4" />
          </a>

          <div className="flex flex-wrap gap-3 pt-2">
            <button
              onClick={handleConfirm}
              disabled={loading}
              className="px-5 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-semibold text-sm transition cursor-pointer"
            >
              {loading ? "Checking Codeforces..." : "I Submitted — Verify Now"}
            </button>

            <button
              onClick={() => {
                setChallenge(null);
                setError("");
              }}
              className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-sm transition cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}