import { RefreshCw } from "lucide-react";
import { formatRelative } from "../utils/date";

interface Props {
  title: string;
  subtitle?: string;
  onRefresh?: () => void;
  refreshing?: boolean;
  updatedAt?: number | null;
}

export function PageHeader({ title, subtitle, onRefresh, refreshing = false, updatedAt }: Props) {
  return (
    <div className="mb-4 flex items-start justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">{title}</h1>
        {subtitle ? <p className="mt-0.5 text-sm text-slate-600">{subtitle}</p> : null}
        {updatedAt ? <p className="mt-0.5 text-xs text-slate-500">Updated {formatRelative(new Date(updatedAt).toISOString())}</p> : null}
      </div>
      {onRefresh ? (
        <button
          type="button"
          onClick={onRefresh}
          disabled={refreshing}
          aria-label={refreshing ? "Refreshing news" : "Refresh news"}
          className="inline-flex shrink-0 items-center gap-2 rounded-full border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-800 hover:border-brand-600 hover:text-brand-700 disabled:opacity-60"
        >
          <RefreshCw size={16} className={refreshing ? "animate-spin" : ""} aria-hidden="true" />
          <span className="hidden sm:inline">{refreshing ? "Refreshing" : "Refresh"}</span>
        </button>
      ) : null}
    </div>
  );
}
