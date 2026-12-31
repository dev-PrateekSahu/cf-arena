import { Bug, Github, ArrowUpRight } from "lucide-react";

export default function Footer({ repo, appName }) {
  const repoUrl = `https://github.com/dev-PrateekSahu/${repo}`;
  const issueUrl = `${repoUrl}/issues/new?labels=bug&title=%5BBug%5D%20&body=**What%20happened%3F**%0A%0A**Steps%20to%20reproduce%3A**%0A1.%20%0A2.%20`;

  return (
    <footer className="border-t border-slate-800/80 bg-slate-950/80 backdrop-blur-md mt-auto">
      <div className="mx-auto max-w-6xl px-4 sm:px-6 py-4 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500">
        <div className="flex items-center gap-3">
          <span className="text-slate-400 font-medium">{appName}</span>
          <span className="text-slate-700">•</span>
          <a
            href={repoUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-slate-400 hover:text-slate-200 transition"
          >
            <Github className="w-3.5 h-3.5" />
            Source
          </a>
        </div>

        <a
          href={issueUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="group inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-slate-900 border border-slate-800 text-slate-300 hover:border-emerald-500/40 hover:bg-emerald-500/10 hover:text-emerald-300 hover:shadow-[0_0_15px_rgba(16,185,129,0.15)] transition-all duration-200"
        >
          <Bug className="w-3.5 h-3.5 text-emerald-400 group-hover:rotate-12 transition-transform duration-200" />
          <span className="font-medium">Report an Issue</span>
          <ArrowUpRight className="w-3.5 h-3.5 text-slate-500 group-hover:text-emerald-400 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-all duration-200" />
        </a>
      </div>
    </footer>
  );
}