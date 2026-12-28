import { Inbox, RefreshCw, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";

export function EmptyState({ title, message, action }: { title: string; message: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center">
      <span className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-brand-50 text-brand-700" aria-hidden="true">
        <Inbox size={24} />
      </span>
      <h2 className="text-base font-semibold text-slate-900">{title}</h2>
      <p className="mt-1 max-w-sm text-sm text-slate-600">{message}</p>
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="flex flex-col items-center rounded-2xl border border-red-200 bg-red-50 px-6 py-10 text-center">
      <span className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-red-100 text-red-700" aria-hidden="true">
        <TriangleAlert size={24} />
      </span>
      <h2 className="text-base font-semibold text-red-900">Couldn't load the news</h2>
      <p className="mt-1 max-w-md text-sm text-red-800">{message}</p>
      {onRetry ? (
        <button
          type="button"
          onClick={onRetry}
          className="mt-4 inline-flex items-center gap-2 rounded-full bg-red-700 px-4 py-2 text-sm font-medium text-white hover:bg-red-800"
        >
          <RefreshCw size={16} aria-hidden="true" /> Try again
        </button>
      ) : null}
    </div>
  );
}

export function ArticleSkeleton() {
  return (
    <div className="flex animate-pulse gap-3 rounded-2xl border border-slate-200 bg-white p-4" aria-hidden="true">
      <div className="flex-1 space-y-3">
        <div className="h-3 w-1/3 rounded bg-slate-200" />
        <div className="h-4 w-11/12 rounded bg-slate-200" />
        <div className="h-4 w-3/4 rounded bg-slate-200" />
        <div className="h-3 w-full rounded bg-slate-100" />
      </div>
      <div className="h-24 w-24 shrink-0 rounded-xl bg-slate-200" />
    </div>
  );
}

export function SkeletonList({ count = 6 }: { count?: number }) {
  return (
    <div role="status" aria-label="Loading news" className="grid gap-3 md:grid-cols-2">
      {Array.from({ length: count }, (_, i) => (
        <ArticleSkeleton key={i} />
      ))}
      <span className="sr-only">Loading news…</span>
    </div>
  );
}
