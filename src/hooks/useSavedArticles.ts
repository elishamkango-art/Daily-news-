import { useCallback, useSyncExternalStore } from "react";
import type { Article, SavedArticle } from "../types";
import { createPersistentStore } from "../utils/store";

export const MAX_SAVED = 200;

export function sanitizeSaved(raw: unknown): SavedArticle[] {
  if (!Array.isArray(raw)) return [];
  const clean: SavedArticle[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (typeof item !== "object" || item === null) continue;
    const a = item as Partial<SavedArticle>;
    if (typeof a.id !== "string" || typeof a.title !== "string" || typeof a.url !== "string" || !/^https?:\/\//i.test(a.url)) continue;
    if (seen.has(a.id)) continue;
    seen.add(a.id);
    clean.push({
      id: a.id,
      url: a.url,
      title: a.title,
      description: typeof a.description === "string" ? a.description : null,
      image_url: typeof a.image_url === "string" ? a.image_url : null,
      published_at: typeof a.published_at === "string" ? a.published_at : new Date(0).toISOString(),
      region: a.region === "malawi" || a.region === "africa" || a.region === "world" ? a.region : "world",
      source: a.source && typeof a.source.name === "string" ? { name: a.source.name, slug: String(a.source.slug ?? "") } : null,
      category: a.category && typeof a.category.slug === "string" ? a.category : null,
      saved_at: typeof a.saved_at === "string" ? a.saved_at : new Date().toISOString(),
    });
  }
  return clean.slice(0, MAX_SAVED);
}

export const savedStore = createPersistentStore<SavedArticle[]>("saved", sanitizeSaved);

/** Saved articles live on this device only (localStorage). There are no accounts. */
export function useSavedArticles() {
  const saved = useSyncExternalStore(savedStore.subscribe, savedStore.get);

  const isSaved = useCallback((id: string) => saved.some((a) => a.id === id), [saved]);

  const toggle = useCallback((article: Article) => {
    const current = savedStore.get();
    if (current.some((a) => a.id === article.id)) {
      savedStore.set(current.filter((a) => a.id !== article.id));
    } else {
      savedStore.set([{ ...article, saved_at: new Date().toISOString() }, ...current].slice(0, MAX_SAVED));
    }
  }, []);

  return { saved, isSaved, toggle };
}
