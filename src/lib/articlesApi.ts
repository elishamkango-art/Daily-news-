import type { SupabaseClient } from "@supabase/supabase-js";
import type { Article, ArticleFilter, CategorySlug, Region } from "../types";
import { supabase } from "./supabaseClient";

export const PAGE_SIZE = 24;

const BASE_COLUMNS = "id,url,title,description,image_url,published_at,region,source:sources(name,slug)";

export interface FetchArticlesOptions {
  filter: ArticleFilter;
  search?: string;
  page?: number;
  pageSize?: number;
}

export interface ArticlePage {
  articles: Article[];
  hasMore: boolean;
}

/** Escape characters that have a special meaning inside a LIKE pattern. */
export function escapeLike(text: string): string {
  return text.replace(/[\\%_]/g, (c) => `\\${c}`);
}

export function cleanSearch(text: string | undefined): string {
  return (text ?? "").replace(/\s+/g, " ").trim().slice(0, 80);
}

type Raw = Record<string, unknown>;

function one<T>(value: unknown): T | null {
  if (Array.isArray(value)) return (value[0] as T) ?? null;
  return (value as T) ?? null;
}

/** Convert a database row to our Article type (embedded relations may arrive as arrays). */
export function toArticle(row: Raw): Article {
  return {
    id: String(row.id),
    url: String(row.url),
    title: String(row.title),
    description: typeof row.description === "string" ? row.description : null,
    image_url: typeof row.image_url === "string" ? row.image_url : null,
    published_at: String(row.published_at),
    region: row.region as Region,
    source: one<{ name: string; slug: string }>(row.source),
    category: one<{ slug: CategorySlug; name: string }>(row.category),
  };
}

export async function fetchArticles(options: FetchArticlesOptions, client: SupabaseClient | null = supabase): Promise<ArticlePage> {
  if (!client) throw new Error("The app is not connected to Supabase yet (check your environment variables).");

  const { filter, page = 0, pageSize = PAGE_SIZE } = options;
  const search = cleanSearch(options.search);

  // Filtering by category needs an inner join so articles of other categories are dropped.
  const categoryJoin = filter.type === "category" ? "category:categories!inner(slug,name)" : "category:categories(slug,name)";
  let query = client.from("articles").select(`${BASE_COLUMNS},${categoryJoin}`);

  if (filter.type === "region") query = query.eq("region", filter.region);
  if (filter.type === "category") query = query.eq("category.slug", filter.slug);
  if (search) query = query.ilike("title", `%${escapeLike(search)}%`);

  const from = page * pageSize;
  // ask for one extra row to learn whether another page exists
  const { data, error } = await query.order("published_at", { ascending: false }).range(from, from + pageSize);
  if (error) throw error;

  const rows = (data ?? []) as unknown as Raw[];
  return { articles: rows.slice(0, pageSize).map(toArticle), hasMore: rows.length > pageSize };
}

/** Turn a technical error into a message a normal person can act on. */
export function friendlyError(error: unknown): string {
  const message = error instanceof Error ? error.message : typeof error === "object" && error && "message" in error ? String((error as { message: unknown }).message) : "";
  const code = typeof error === "object" && error && "code" in error ? String((error as { code: unknown }).code) : "";

  if (!navigator.onLine || /failed to fetch|networkerror|load failed|network request failed/i.test(message)) {
    return "You seem to be offline, or the news server can't be reached. Check your connection and try again.";
  }
  if (code === "PGRST205" || code === "42P01" || /could not find the table/i.test(message)) {
    return "The news tables were not found in Supabase. Run the SQL files in supabase/migrations first.";
  }
  if (code === "42501" || /permission denied|row-level security/i.test(message)) {
    return "The database refused the request. Check that the RLS migration (003) was run.";
  }
  if (/jwt|api key|apikey|invalid/i.test(message) && /key|jwt/i.test(message)) {
    return "Supabase rejected the app's key. Check VITE_SUPABASE_ANON_KEY.";
  }
  if (/not connected to supabase/i.test(message)) return message;
  return "Something went wrong while loading the news. Please try again.";
}
