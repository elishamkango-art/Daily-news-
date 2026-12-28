import { useCallback, useEffect, useRef, useState } from "react";
import { fetchArticles, friendlyError, PAGE_SIZE } from "../lib/articlesApi";
import type { Article, ArticleFilter, LoadStatus } from "../types";

const CACHE_TTL_MS = 5 * 60 * 1000;

interface CacheEntry {
  at: number;
  articles: Article[];
  hasMore: boolean;
  page: number;
}

const cache = new Map<string, CacheEntry>();

export function clearArticleCache(): void {
  cache.clear();
}

function cacheKey(filter: ArticleFilter, search: string, pageSize: number): string {
  return JSON.stringify([filter, search.trim().toLowerCase(), pageSize]);
}

interface Options {
  filter: ArticleFilter;
  search?: string;
  pageSize?: number;
  /** Set to false to skip loading (e.g. search results while the search box is empty). */
  enabled?: boolean;
}

/** Loads news for one page with caching (5 min), pagination, refresh and friendly errors. */
export function useArticles({ filter, search = "", pageSize = PAGE_SIZE, enabled = true }: Options) {
  const [articles, setArticles] = useState<Article[]>([]);
  const [status, setStatus] = useState<LoadStatus>("loading");
  const [error, setError] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);

  const pageRef = useRef(0);
  const requestId = useRef(0); // ignores answers that arrive after the user moved on
  const key = cacheKey(filter, search, pageSize);

  const load = useCallback(
    async (force: boolean) => {
      const id = ++requestId.current;
      // a newer request replaces any refresh or "load more" still in flight
      setRefreshing(false);
      setLoadingMore(false);
      const cached = cache.get(key);
      if (!force && cached && Date.now() - cached.at < CACHE_TTL_MS) {
        setArticles(cached.articles);
        setHasMore(cached.hasMore);
        pageRef.current = cached.page;
        setUpdatedAt(cached.at);
        setStatus("ready");
        setError(null);
        return;
      }
      if (force) setRefreshing(true);
      else setStatus("loading");
      try {
        const result = await fetchArticles({ filter, search, page: 0, pageSize });
        if (id !== requestId.current) return;
        const at = Date.now();
        cache.set(key, { at, articles: result.articles, hasMore: result.hasMore, page: 0 });
        pageRef.current = 0;
        setArticles(result.articles);
        setHasMore(result.hasMore);
        setUpdatedAt(at);
        setError(null);
        setStatus("ready");
      } catch (err) {
        if (id !== requestId.current) return;
        setError(friendlyError(err));
        // keep showing old stories on a failed refresh; only show the error screen when there is nothing to show
        setStatus((previous) => (force && previous === "ready" ? "ready" : "error"));
      } finally {
        if (id === requestId.current) setRefreshing(false);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key],
  );

  useEffect(() => {
    if (enabled) void load(false);
  }, [load, enabled]);

  const refresh = useCallback(() => load(true), [load]);

  const loadMore = useCallback(async () => {
    if (loadingMore || !hasMore) return;
    const id = requestId.current;
    setLoadingMore(true);
    setError(null);
    try {
      const nextPage = pageRef.current + 1;
      const result = await fetchArticles({ filter, search, page: nextPage, pageSize });
      if (id !== requestId.current) return;
      pageRef.current = nextPage;
      setArticles((previous) => {
        const known = new Set(previous.map((a) => a.id));
        const merged = [...previous, ...result.articles.filter((a) => !known.has(a.id))];
        cache.set(key, { at: Date.now(), articles: merged, hasMore: result.hasMore, page: nextPage });
        return merged;
      });
      setHasMore(result.hasMore);
    } catch (err) {
      if (id === requestId.current) setError(friendlyError(err));
    } finally {
      if (id === requestId.current) setLoadingMore(false);
    }
  }, [filter, hasMore, key, loadingMore, pageSize, search]);

  return { articles, status, error, hasMore, loadingMore, refreshing, updatedAt, refresh, loadMore };
}
