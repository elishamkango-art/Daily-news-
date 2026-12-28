import { Wrench } from "lucide-react";

/** Shown instead of the app when the environment variables are missing - a friendly checklist, not a blank page. */
export function SetupNotice({ problems }: { problems: string[] }) {
  return (
    <main className="mx-auto flex min-h-dvh max-w-xl flex-col justify-center px-5 py-10">
      <div className="rounded-2xl border border-amber-300 bg-amber-50 p-6">
        <div className="mb-3 flex items-center gap-3 text-amber-900">
          <Wrench size={24} aria-hidden="true" />
          <h1 className="text-lg font-bold">Almost there - setup needed</h1>
        </div>
        <p className="text-sm text-amber-900">Daily News Malawi can't connect to its database yet:</p>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-amber-900">
          {problems.map((problem) => (
            <li key={problem}>{problem}</li>
          ))}
        </ul>
        <ol className="mt-4 list-decimal space-y-1 pl-5 text-sm text-slate-800">
          <li>
            Copy <code className="rounded bg-white px-1">.env.example</code> to <code className="rounded bg-white px-1">.env</code>.
          </li>
          <li>Paste your Supabase project URL and the public anon key.</li>
          <li>
            Restart with <code className="rounded bg-white px-1">npm run dev</code> (on Vercel: add the variables in Project Settings and redeploy).
          </li>
        </ol>
        <p className="mt-4 text-sm text-slate-700">Full steps: docs/SETUP.md</p>
      </div>
    </main>
  );
}
