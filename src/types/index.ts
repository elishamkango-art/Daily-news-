export const CATEGORY_SLUGS = [
  "malawi",
  "africa",
  "international",
  "tech",
  "education",
  "business",
  "sports",
  "science",
] as const;

export type CategorySlug = (typeof CATEGORY_SLUGS)[number];
export type Region = "malawi" | "africa" | "world";

export const BRIEFING_TIMES = ["06:00", "12:00", "18:00"] as const;
export type BriefingTime = (typeof BRIEFING_TIMES)[number];

/** One news story as returned by the database (headline + snippet + link only). */
export interface Article {
  id: string;
  url: string;
  title: string;
  description: string | null;
  image_url: string | null;
  published_at: string;
  region: Region;
  source: { name: string; slug: string } | null;
  category: { slug: CategorySlug; name: string } | null;
}

export interface SavedArticle extends Article {
  saved_at: string;
}

export interface UserSettings {
  notificationsEnabled: boolean;
  categories: CategorySlug[];
  briefingTime: BriefingTime;
}

export type ArticleFilter =
  | { type: "all" }
  | { type: "region"; region: Region }
  | { type: "category"; slug: CategorySlug };

export type LoadStatus = "loading" | "ready" | "error";
