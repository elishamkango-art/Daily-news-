import { useState } from "react";
import { ArticleList } from "../components/ArticleList";
import { PageHeader } from "../components/PageHeader";
import { SearchBar } from "../components/SearchBar";
import { useArticles } from "../hooks/useArticles";
import { useDebouncedValue } from "../hooks/useDebouncedValue";
import { useDocumentTitle } from "../hooks/useDocumentTitle";
import type { PageConfig } from "../utils/categories";

/** One page for each news category / region (Malawi, Africa, World, Tech, ...). */
export function CategoryPage({ page }: { page: PageConfig }) {
  useDocumentTitle(page.title);
  const [query, setQuery] = useState("");
  const search = useDebouncedValue(query);
  const { articles, status, error, hasMore, loadingMore, refreshing, updatedAt, refresh, loadMore } = useArticles({
    filter: page.filter,
    search,
  });

  const searching = search.trim().length > 0;

  return (
    <div className="space-y-4">
      <PageHeader title={page.title} subtitle={page.description} onRefresh={refresh} refreshing={refreshing} updatedAt={updatedAt} />
      <SearchBar value={query} onChange={setQuery} placeholder={`Search ${page.label} headlines`} />
      <ArticleList
        articles={articles}
        status={status}
        error={error}
        onRetry={refresh}
        hasMore={hasMore}
        loadingMore={loadingMore}
        onLoadMore={loadMore}
        showCategory={page.filter.type !== "category"}
        emptyTitle={searching ? "No matching headlines" : "No stories yet"}
        emptyMessage={searching ? `Nothing in ${page.label} matches "${search.trim()}". Try a different word.` : page.emptyHint}
      />
    </div>
  );
}
