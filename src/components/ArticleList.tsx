import { Loader2 } from "lucide-react";
import type { ReactNode } from "react";
import { useSavedArticles } from "../hooks/useSavedArticles";
import type { Article, LoadStatus } from "../types";
import { ArticleCard } from "./ArticleCard";
import { EmptyState, ErrorState, SkeletonList } from "./States";

interface Props {
  articles: Article[];
  status: LoadStatus;
  error: string | null;
  onRetry: () => void;
  hasMore?: boolean;
  loadingMore?: boolean;
  onLoadMore?: () => void;
  emptyTitle: string;
  emptyMessage: string;
  emptyAction?: ReactNode;
  showCategory?: boolean;
}

export function ArticleList({
  articles,
  status,
  error,
  onRetry,
  hasMore = false,
  loadingMore = false,
  onLoadMore,
  emptyTitle,
  emptyMessage,
  emptyAction,
  showCategory = true,
}: Props) {
  const { isSaved, toggle } = useSavedArticles();

  if (status === "loading") return <SkeletonList />;
  if (status === "error") return <ErrorState message={error ?? "Unknown error."} onRetry={onRetry} />;
  if (articles.length === 0) return <EmptyState title={emptyTitle} message={emptyMessage} action={emptyAction} />;

  return (
    <div>
      {error ? (
        <p role="alert" className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
          {error}
        </p>
      ) : null}
      <ul className="grid gap-3 md:grid-cols-2">
        {articles.map((article) => (
          <li key={article.id} className="contents">
            <ArticleCard article={article} saved={isSaved(article.id)} onToggleSave={toggle} showCategory={showCategory} />
          </li>
        ))}
      </ul>
      {hasMore && onLoadMore ? (
        <div className="mt-6 flex justify-center">
          <button
            type="button"
            onClick={onLoadMore}
            disabled={loadingMore}
            className="inline-flex items-center gap-2 rounded-full bg-brand-700 px-5 py-2.5 text-sm font-medium text-white hover:bg-brand-800 disabled:opacity-60"
          >
            {loadingMore ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : null}
            {loadingMore ? "Loading…" : "Load more stories"}
          </button>
        </div>
      ) : null}
    </div>
  );
}
