import { Bookmark, BookmarkCheck, ExternalLink, Newspaper } from "lucide-react";
import { memo, useState } from "react";
import type { Article } from "../types";
import { CATEGORY_LABELS } from "../utils/categories";
import { formatFull, formatRelative } from "../utils/date";

interface Props {
  article: Article;
  saved: boolean;
  onToggleSave: (article: Article) => void;
  showCategory?: boolean;
}

function ArticleCardBase({ article, saved, onToggleSave, showCategory = true }: Props) {
  const [imageFailed, setImageFailed] = useState(false);
  const categoryLabel = article.category ? CATEGORY_LABELS[article.category.slug] ?? article.category.name : null;
  const sourceName = article.source?.name ?? "Unknown source";

  return (
    <article className="flex gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm transition-shadow hover:shadow-md">
      <div className="min-w-0 flex-1">
        <div className="mb-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600">
          <span className="font-semibold text-brand-800">{sourceName}</span>
          <span aria-hidden="true">·</span>
          <time dateTime={article.published_at} title={formatFull(article.published_at)}>
            {formatRelative(article.published_at)}
          </time>
          {showCategory && categoryLabel ? (
            <span className="rounded-full bg-brand-50 px-2 py-0.5 font-medium text-brand-800">{categoryLabel}</span>
          ) : null}
        </div>

        <h3 className="text-base font-semibold leading-snug text-slate-900">
          <a href={article.url} target="_blank" rel="noopener noreferrer" className="hover:text-brand-700 hover:underline">
            {article.title}
            <span className="sr-only"> (opens the original article in a new tab)</span>
          </a>
        </h3>

        {article.description ? <p className="mt-1.5 line-clamp-3 text-sm text-slate-600">{article.description}</p> : null}

        <div className="mt-3 flex items-center gap-2">
          <button
            type="button"
            onClick={() => onToggleSave(article)}
            aria-pressed={saved}
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
              saved ? "border-brand-600 bg-brand-600 text-white" : "border-slate-300 text-slate-700 hover:border-brand-600 hover:text-brand-700"
            }`}
          >
            {saved ? <BookmarkCheck size={14} aria-hidden="true" /> : <Bookmark size={14} aria-hidden="true" />}
            {saved ? "Saved" : "Save"}
          </button>
          <a
            href={article.url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-full border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:border-brand-600 hover:text-brand-700"
          >
            <ExternalLink size={14} aria-hidden="true" /> Read at {sourceName}
          </a>
        </div>
      </div>

      <div className="h-24 w-24 shrink-0 overflow-hidden rounded-xl bg-brand-50 sm:h-28 sm:w-28" aria-hidden="true">
        {article.image_url && !imageFailed ? (
          <img
            src={article.image_url}
            alt=""
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            className="h-full w-full object-cover"
            onError={() => setImageFailed(true)}
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-brand-300">
            <Newspaper size={32} />
          </div>
        )}
      </div>
    </article>
  );
}

export const ArticleCard = memo(ArticleCardBase);
