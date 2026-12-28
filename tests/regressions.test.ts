import { PGlite } from "@electric-sql/pglite";
import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm";
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { chunk, pickServerKey } from "../supabase/functions/_shared/notify.ts";
import { pathForSection } from "../src/utils/categories";

describe("briefing 'See all' links", () => {
  it("open the matching page for every section", () => {
    expect(["malawi", "africa", "international", "tech", "education", "business", "sports", "science"].map((s) => pathForSection(s as never))).toEqual(
      ["/malawi", "/africa", "/world", "/tech", "/education", "/business", "/sports", "/science"],
    );
  });
});

describe("server key selection", () => {
  it("prefers the new secret key and falls back to the legacy one", () => {
    expect(pickServerKey('{"default":"sb_secret_x"}', "legacy")).toBe("sb_secret_x");
    expect(pickServerKey(undefined, "legacy")).toBe("legacy");
    expect(pickServerKey("not json", "legacy")).toBe("legacy");
    expect(pickServerKey("{}", undefined)).toBeNull();
    expect(chunk([1, 2, 3], 2)).toEqual([[1, 2], [3]]);
  });
});

describe("a fresh Supabase project with no automatic grants", () => {
  it("still lets the server role write and keeps browsers read-only", async () => {
    const db = new PGlite({ extensions: { pg_trgm } });
    await db.exec("create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;");
    const dir = resolve(__dirname, "../supabase/migrations");
    for (const file of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) await db.exec(readFileSync(resolve(dir, file), "utf8"));
    await db.exec("set role service_role");
    await db.query("insert into sources (slug,name,website_url,feed_url,region) values ('s','S','https://s.example','https://s.example/f','world')");
    await db.query("select * from push_subscriptions");
    await db.query("select * from notification_log");
    await db.exec("reset role; set role anon");
    await db.query("select id from articles");
    await expect(db.query("delete from articles")).rejects.toThrow(/permission denied/i);
    await expect(db.query("select * from push_subscriptions")).rejects.toThrow(/permission denied/i);
    await db.close();
  }, 60000);
});
