import { describe, expect, it, vi } from "vitest";
import { checkEnv, looksLikeServiceRoleKey } from "../src/lib/env";
import { cleanSearch, escapeLike, fetchArticles, friendlyError, toArticle } from "../src/lib/articlesApi";
import { DEFAULT_SETTINGS, sanitizeSettings } from "../src/utils/settings";
import { sanitizeSaved } from "../src/hooks/useSavedArticles";
import { formatRelative } from "../src/utils/date";
import { NEWS_PAGES } from "../src/utils/categories";
import { CATEGORY_SLUGS } from "../src/types";
import { buildBriefing } from "../src/pages/HomePage";
import type { Article } from "../src/types";

function jwt(role: string): string {
  const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
  return `${b64({ alg: "HS256" })}.${b64({ role })}.signature`;
}

describe("environment validation", () => {
  it("accepts a valid public configuration", () => {
    const r = checkEnv({ VITE_SUPABASE_URL: "https://abcd1234.supabase.co/", VITE_SUPABASE_ANON_KEY: jwt("anon"), VITE_VAPID_PUBLIC_KEY: "BKey" });
    expect(r.problems).toEqual([]);
    expect(r.env?.supabaseUrl).toBe("https://abcd1234.supabase.co");
  });
  it("reports missing and placeholder values", () => {
    expect(checkEnv({}).problems).toHaveLength(2);
    expect(checkEnv({ VITE_SUPABASE_URL: "https://your-project-ref.supabase.co", VITE_SUPABASE_ANON_KEY: "your-public-anon-key" }).env).toBeNull();
  });
  it("VAPID key is optional", () => {
    const r = checkEnv({ VITE_SUPABASE_URL: "https://abcd.supabase.co", VITE_SUPABASE_ANON_KEY: jwt("anon") });
    expect(r.env?.vapidPublicKey).toBe("");
  });
  it("refuses a service-role key in the frontend", () => {
    expect(looksLikeServiceRoleKey(jwt("service_role"))).toBe(true);
    expect(looksLikeServiceRoleKey("sb_secret_abc")).toBe(true);
    expect(looksLikeServiceRoleKey(jwt("anon"))).toBe(false);
    const r = checkEnv({ VITE_SUPABASE_URL: "https://abcd.supabase.co", VITE_SUPABASE_ANON_KEY: jwt("service_role") });
    expect(r.env).toBeNull();
    expect(r.problems.join(" ")).toMatch(/SERVICE ROLE/);
  });
  it("rejects non-https urls", () => {
    expect(checkEnv({ VITE_SUPABASE_URL: "http://evil.example", VITE_SUPABASE_ANON_KEY: jwt("anon") }).env).toBeNull();
  });
});

describe("settings and saved-article sanitising", () => {
  it("defaults: 06:00, all categories, notifications off", () => {
    const s = sanitizeSettings(null);
    expect(s).toEqual(DEFAULT_SETTINGS);
    expect(s.briefingTime).toBe("06:00");
    expect(s.categories).toHaveLength(8);
  });
  it("drops invalid stored values", () => {
    const s = sanitizeSettings({ notificationsEnabled: "yes", categories: ["tech", "hack", "tech"], briefingTime: "03:33" });
    expect(s).toEqual({ notificationsEnabled: false, categories: ["tech"], briefingTime: "06:00" });
    expect(sanitizeSettings({ categories: [] }).categories).toHaveLength(8);
  });
  it("sanitizeSaved removes malformed and unsafe entries", () => {
    const good = { id: "1", url: "https://a.example/x", title: "T", published_at: "2026-11-15T00:00:00Z", region: "malawi", saved_at: "2026-11-15T00:00:00Z" };
    const out = sanitizeSaved([good, good, { ...good, id: "2", url: "javascript:alert(1)" }, null, "x", { id: 3 }]);
    expect(out.map((a) => a.id)).toEqual(["1"]);
    expect(sanitizeSaved("nope")).toEqual([]);
  });
});

describe("search and row mapping", () => {
  it("escapes LIKE wildcards and trims search text", () => {
    expect(escapeLike("50%_off\\")).toBe("50\\%\\_off\\\\");
    expect(cleanSearch("  hello   world  ")).toBe("hello world");
    expect(cleanSearch("x".repeat(200))).toHaveLength(80);
  });
  it("toArticle handles embedded relations as objects or arrays", () => {
    const row = { id: "1", url: "https://a.example", title: "T", description: null, image_url: null, published_at: "2026-11-15T00:00:00Z", region: "malawi", source: [{ name: "S", slug: "s" }], category: { slug: "tech", name: "Technology and AI" } };
    const a = toArticle(row);
    expect(a.source).toEqual({ name: "S", slug: "s" });
    expect(a.category?.slug).toBe("tech");
  });
});

/** A fake Supabase query builder that records the calls the app makes. */
function fakeClient(result: { data: unknown; error: unknown }) {
  const calls: [string, unknown[]][] = [];
  const builder: any = new Proxy(
    {},
    {
      get: (_t, prop: string) => {
        if (prop === "then") return (resolve: (v: unknown) => void) => resolve(result);
        return (...args: unknown[]) => {
          calls.push([prop, args]);
          return builder;
        };
      },
    },
  );
  return { client: { from: (t: string) => (calls.push(["from", [t]]), builder) } as any, calls };
}

describe("fetchArticles", () => {
  const row = (n: number) => ({ id: String(n), url: `https://a.example/${n}`, title: `T${n}`, description: null, image_url: null, published_at: "2026-11-15T00:00:00Z", region: "malawi", source: { name: "S", slug: "s" }, category: { slug: "malawi", name: "Malawi News" } });

  it("queries the articles table newest first with the right filters", async () => {
    const { client, calls } = fakeClient({ data: [row(1)], error: null });
    await fetchArticles({ filter: { type: "category", slug: "tech" }, search: "fuel 100%", page: 1, pageSize: 10 }, client);
    const names = calls.map((c) => c[0]);
    expect(calls[0]).toEqual(["from", ["articles"]]);
    expect(calls.find((c) => c[0] === "select")![1][0]).toContain("category:categories!inner");
    expect(calls.find((c) => c[0] === "eq")![1]).toEqual(["category.slug", "tech"]);
    expect(calls.find((c) => c[0] === "ilike")![1]).toEqual(["title", "%fuel 100\\%%"]);
    expect(calls.find((c) => c[0] === "order")![1]).toEqual(["published_at", { ascending: false }]);
    expect(calls.find((c) => c[0] === "range")![1]).toEqual([10, 20]);
    expect(names).toContain("range");
  });

  it("filters regions on the region column", async () => {
    const { client, calls } = fakeClient({ data: [], error: null });
    await fetchArticles({ filter: { type: "region", region: "africa" } }, client);
    expect(calls.find((c) => c[0] === "eq")![1]).toEqual(["region", "africa"]);
  });

  it("detects another page by asking for one extra row", async () => {
    const rows = Array.from({ length: 4 }, (_, i) => row(i));
    const { client } = fakeClient({ data: rows, error: null });
    const page = await fetchArticles({ filter: { type: "all" }, pageSize: 3 }, client);
    expect(page.articles).toHaveLength(3);
    expect(page.hasMore).toBe(true);
  });

  it("throws on database errors and when Supabase is not configured", async () => {
    await expect(fetchArticles({ filter: { type: "all" } }, fakeClient({ data: null, error: { message: "boom", code: "X" } }).client)).rejects.toMatchObject({ message: "boom" });
    await expect(fetchArticles({ filter: { type: "all" } }, null)).rejects.toThrow(/not connected/i);
  });
});

describe("friendlyError", () => {
  it("translates common failures", () => {
    vi.stubGlobal("navigator", { onLine: true });
    expect(friendlyError({ message: "relation does not exist", code: "42P01" })).toMatch(/migrations/);
    expect(friendlyError({ message: "permission denied", code: "42501" })).toMatch(/RLS/);
    expect(friendlyError(new TypeError("Failed to fetch"))).toMatch(/offline|reached/);
    expect(friendlyError(new Error("???"))).toMatch(/Something went wrong/);
    vi.unstubAllGlobals();
  });
});

describe("pages and dates", () => {
  it("has the 9 news pages and every category appears somewhere", () => {
    expect(NEWS_PAGES).toHaveLength(9);
    expect(new Set(NEWS_PAGES.map((p) => p.path)).size).toBe(9);
    const slugs = NEWS_PAGES.flatMap((p) => (p.filter.type === "category" ? [p.filter.slug] : []));
    for (const s of ["tech", "education", "business", "sports", "science"]) expect(slugs).toContain(s);
    expect(CATEGORY_SLUGS).toHaveLength(8);
  });
  it("formats relative times", () => {
    const now = Date.parse("2026-11-15T12:00:00Z");
    expect(formatRelative("2026-11-15T11:59:40Z", now)).toBe("Just now");
    expect(formatRelative("2026-11-15T11:30:00Z", now)).toBe("30 min ago");
    expect(formatRelative("2026-11-15T09:00:00Z", now)).toBe("3 h ago");
    expect(formatRelative("2026-11-14T10:00:00Z", now)).toBe("Yesterday");
    expect(formatRelative("garbage", now)).toBe("");
  });
  it("briefing puts Malawi first and never repeats a story", () => {
    const mk = (id: string, region: Article["region"], cat: Article["category"]): Article => ({ id, url: "https://a.example/" + id, title: id, description: null, image_url: null, published_at: "2026-11-15T00:00:00Z", region, source: null, category: cat });
    const articles = [
      mk("w1", "world", { slug: "international", name: "I" }),
      mk("m-sport", "malawi", { slug: "sports", name: "S" }),
      mk("m1", "malawi", { slug: "malawi", name: "M" }),
      mk("t1", "world", { slug: "tech", name: "T" }),
      mk("a1", "africa", { slug: "africa", name: "A" }),
    ];
    const sections = buildBriefing(articles);
    expect(sections[0].slug).toBe("malawi");
    expect(sections[0].articles.map((a) => a.id).sort()).toEqual(["m-sport", "m1"]);
    const all = sections.flatMap((s) => s.articles.map((a) => a.id));
    expect(new Set(all).size).toBe(all.length);
    expect(sections.map((s) => s.slug)).toEqual(["malawi", "africa", "international", "tech"]);
  });
});
