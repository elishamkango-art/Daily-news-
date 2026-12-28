import { ChevronRight } from "lucide-react";
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ArticleCard } from "../components/ArticleCard";
import { ArticleList } from "../components/ArticleList";
import { PageHeader } from "../components/PageHeader";
import { SearchBar } from "../components/SearchBar";
import { EmptyState, ErrorState, SkeletonList } from "../components/States";
import { useArticles } from "../hooks/useArticles";
import { useDebouncedValue } from "../hooks/useDebouncedValue";
import { useDocumentTitle } from "../hooks/useDocumentTitle";
import { useSavedArticles } from "../hooks/useSavedArticles";
import type { Article, CategorySlug } from "../types";
import { BRIEFING_ORDER, CATEGORY_LABELS, pathForSection } from "../utils/categories";
import { formatToday, greeting } from "../utils/date";

const ALL: { type: "all" } = { type: "all" };
const SECTION_LIMIT = 4;
const MALAWI_LIMIT = 6;

interface Section {
  slug: CategorySlug;
  title: string;
  path: string;
  articles: Article[];
}

/** Group the latest stories into briefing sections. Malawi comes first; no story appears twice. */
export function buildBriefing(articles: Article[]): Section[] {
  const shown = new Set<string>();
  const sections: Section[] = [];

  for (const slug of BRIEFING_ORDER) {
    const limit = slug === "malawi" ? MALAWI_LIMIT : SECTION_LIMIT;
    const matches = articles.filter((a) => {
      if (shown.has(a.id)) return false;
      if (slug === "malawi") return a.region === "malawi";
      if (slug === "africa") return a.region === "africa" && a.category?.slug === "africa";
      if (slug === "international") return a.category?.slug === "international";
      return a.category?.slug === slug;
    });
    const picked = matches.slice(0, limit);
    picked.forEach((a) => shown.add(a.id));
    if (picked.length > 0) {
      sections.push({ slug, title: CATEGORY_LABELS[slug], path: pathForSection(slug), articles: picked });
    }
  }
  return sections;
}

export function HomePage() {
  useDocumentTitle("Daily Briefing");
  const [query, setQuery] = useState("");
  const search = useDebouncedValue(query);
  const searching = search.trim().length > 0;
  const { isSaved, toggle } = useSavedArticles();

  const briefing = useArticles({ filter: ALL, pageSize: 80 });
  const results = useArticles({ filter: ALL, search, enabled: searching });

  const sections = useMemo(() => buildBriefing(briefing.articles), [briefing.articles]);

  const active = searching ? results : briefing;

  return (
    <div className="space-y-5">
      <PageHeader
        title={`${greeting()} 👋`}
        subtitle={`${formatToday()} · your daily briefing`}
        onRefresh={active.refresh}
        refreshing={active.refreshing}
        updatedAt={active.updatedAt}
      />
      <SearchBar value={query} onChange={setQuery} placeholder="Search all headlines" />

      {searching ? (
        <ArticleList
          articles={results.articles}
          status={results.status}
          error={results.error}
          onRetry={results.refresh}
          hasMore={results.hasMore}
          loadingMore={results.loadingMore}
          onLoadMore={results.loadMore}
          emptyTitle="No matching headlines"
          emptyMessage={`Nothing matches "${search.trim()}". Try a different word.`}
        />
      ) : briefing.status === "loading" ? (
        <SkeletonList />
      ) : briefing.status === "error" ? (
        <ErrorState message={briefing.error ?? "Unknown error."} onRetry={briefing.refresh} />
      ) : sections.length === 0 ? (
        <EmptyState
          title="No stories collected yet"
          message="The collector runs every morning at 06:00 Malawi time. Once it has run, your briefing appears here."
        />
      ) : (
        sections.map((section) => (
          <section key={section.slug} aria-labelledby={`sec-${section.slug}`}>
            <div className="mb-2.5 flex items-center justify-between">
              <h2 id={`sec-${section.slug}`} className="text-lg font-bold text-slate-900">
                {section.title}
              </h2>
              <Link to={section.path} className="inline-flex items-center gap-0.5 text-sm font-medium text-brand-700 hover:underline">
                See all <ChevronRight size={16} aria-hidden="true" />
              </Link>
            </div>
            <ul className="grid gap-3 md:grid-cols-2">
              {section.articles.map((article) => (
                <li key={article.id} className="contents">
                  <ArticleCard article={article} saved={isSaved(article.id)} onToggleSave={toggle} showCategory={false} />
                </li>
              ))}
            </ul>
          </section>
        ))
      )}
    </div>
  );
}
