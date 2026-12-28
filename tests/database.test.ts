// Runs the REAL migration files in an embedded Postgres (PGlite) and checks constraints and Row Level Security.
// This is a real PostgreSQL engine, but it is NOT Supabase: the roles `anon`/`authenticated`/`service_role`
// are created here to imitate Supabase. See docs/TESTING.md for what that does and does not prove.
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const dir = resolve(__dirname, "../supabase/migrations");
let db: PGlite;

async function asRole<T>(role: string, fn: () => Promise<T>): Promise<T> {
  await db.exec(`set role ${role}`);
  try {
    return await fn();
  } finally {
    await db.exec("reset role");
  }
}

async function denied(role: string, sql: string): Promise<boolean> {
  return asRole(role, async () => {
    try {
      await db.query(sql);
      return false;
    } catch (e) {
      return /permission denied|row-level security/i.test(String(e));
    }
  });
}

beforeAll(async () => {
  db = new PGlite({ extensions: { pg_trgm } });
  await db.exec(`
    create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
    grant usage on schema public to anon, authenticated, service_role;
    grant all on all tables in schema public to service_role;
    alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  `);
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
    await db.exec(readFileSync(resolve(dir, file), "utf8"));
  }
  await db.exec(`
    insert into sources (slug,name,website_url,feed_url,region) values ('s1','Source One','https://s1.example','https://s1.example/feed','malawi');
    insert into articles (url,url_hash,title,title_fingerprint,published_at,source_id,category_id,region)
      values ('https://s1.example/a','h1','Hello','f1', now(), 1, 1, 'malawi');
    insert into push_subscriptions (endpoint,p256dh,auth) values ('https://fcm.googleapis.com/x','${"k".repeat(30)}','${"a".repeat(12)}');
  `);
}, 60000);

afterAll(async () => {
  await db?.close();
});

describe("migrations", () => {
  it("run in order on an empty database and seed exactly the 8 categories", async () => {
    const { rows } = await db.query<{ slug: string }>("select slug from categories order by sort_order");
    expect(rows.map((r) => r.slug)).toEqual(["malawi", "africa", "international", "tech", "education", "business", "sports", "science"]);
  });

  it("are safe to run twice (idempotent)", async () => {
    for (const file of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) await db.exec(readFileSync(resolve(dir, file), "utf8"));
    const { rows } = await db.query<{ n: number }>("select count(*)::int as n from categories");
    expect(rows[0].n).toBe(8);
  });

  it("have the expected indexes", async () => {
    const { rows } = await db.query<{ indexname: string }>("select indexname from pg_indexes where schemaname='public'");
    const names = rows.map((r) => r.indexname);
    for (const i of ["articles_published_idx", "articles_category_pub_idx", "articles_region_pub_idx", "articles_title_trgm_idx", "articles_url_hash_key", "push_subs_enabled_slot_idx"]) {
      expect(names, i).toContain(i);
    }
  });
});

describe("constraints and duplicate prevention", () => {
  const insert = (over: Record<string, string> = {}) => {
    const v = { url: "https://s1.example/b", url_hash: "h2", title: "T", fp: "f2", region: "malawi", ...over };
    return db.query(
      `insert into articles (url,url_hash,title,title_fingerprint,published_at,source_id,category_id,region) values ($1,$2,$3,$4,now(),1,1,$5)`,
      [v.url, v.url_hash, v.title, v.fp, v.region],
    );
  };

  it("rejects a duplicate url_hash", async () => {
    await expect(insert({ url_hash: "h1" })).rejects.toThrow(/duplicate key|unique/i);
  });
  it("ON CONFLICT DO NOTHING (what the scraper relies on) skips duplicates silently", async () => {
    const r = await db.query(
      `insert into articles (url,url_hash,title,title_fingerprint,published_at,source_id,category_id,region) values ('https://s1.example/a','h1','Hello','f1',now(),1,1,'malawi') on conflict (url_hash) do nothing returning id`,
    );
    expect(r.rows).toHaveLength(0);
  });
  it("rejects non-http urls, bad regions and over-long titles", async () => {
    await expect(insert({ url: "javascript:alert(1)", url_hash: "x1" })).rejects.toThrow(/check/i);
    await expect(insert({ region: "mars", url_hash: "x2" })).rejects.toThrow(/check/i);
    await expect(insert({ title: "t".repeat(301), url_hash: "x3" })).rejects.toThrow(/check/i);
  });
  it("rejects push subscriptions that are not https or have a bad briefing time", async () => {
    await expect(db.query(`insert into push_subscriptions (endpoint,p256dh,auth) values ('http://x.example/1','${"k".repeat(30)}','${"a".repeat(12)}')`)).rejects.toThrow(/check/i);
    await expect(db.query(`insert into push_subscriptions (endpoint,p256dh,auth,briefing_time) values ('https://x.example/2','${"k".repeat(30)}','${"a".repeat(12)}','07:00')`)).rejects.toThrow(/check/i);
  });
  it("deleting a subscription or an article cascades into notification_log", async () => {
    const sub = (await db.query<{ id: string }>("select id from push_subscriptions limit 1")).rows[0].id;
    const art = (await db.query<{ id: string }>("select id from articles limit 1")).rows[0].id;
    await db.query("insert into notification_log (subscription_id, article_id) values ($1,$2)", [sub, art]);
    await expect(db.query("insert into notification_log (subscription_id, article_id) values ($1,$2)", [sub, art])).rejects.toThrow(/duplicate/i);
    await db.query("delete from articles where id=$1", [art]);
    expect((await db.query("select * from notification_log")).rows).toHaveLength(0);
    await db.query(
      `insert into articles (url,url_hash,title,title_fingerprint,published_at,source_id,category_id,region) values ('https://s1.example/a','h1','Hello','f1',now(),1,1,'malawi')`,
    );
  });
});

describe("Row Level Security", () => {
  it("lets the public app (anon) read articles, categories and safe source columns", async () => {
    await asRole("anon", async () => {
      expect((await db.query("select id,title from articles")).rows.length).toBeGreaterThan(0);
      expect((await db.query("select slug from categories")).rows).toHaveLength(8);
      expect((await db.query("select id,name,website_url from sources")).rows).toHaveLength(1);
    });
  });

  it("hides source internals (feed_url, last_error) from the public app", async () => {
    expect(await denied("anon", "select feed_url from sources")).toBe(true);
    expect(await denied("anon", "select last_error from sources")).toBe(true);
  });

  it("blocks anon and authenticated from creating, changing or deleting news", async () => {
    for (const role of ["anon", "authenticated"]) {
      expect(await denied(role, `insert into articles (url,url_hash,title,title_fingerprint,published_at,source_id,category_id,region) values ('https://e.example','z','T','z',now(),1,1,'world')`), `${role} insert`).toBe(true);
      expect(await denied(role, "update articles set title='hacked'"), `${role} update`).toBe(true);
      expect(await denied(role, "delete from articles"), `${role} delete`).toBe(true);
      expect(await denied(role, "insert into categories (slug,name) values ('x','X')"), `${role} categories`).toBe(true);
      expect(await denied(role, "update sources set feed_url='https://evil.example'"), `${role} sources`).toBe(true);
    }
    expect((await db.query<{ title: string }>("select title from articles")).rows[0].title).toBe("Hello");
  });

  it("makes push_subscriptions and notification_log invisible and untouchable from the browser", async () => {
    for (const role of ["anon", "authenticated"]) {
      expect(await denied(role, "select * from push_subscriptions"), `${role} select subs`).toBe(true);
      expect(await denied(role, "select auth from push_subscriptions"), `${role} select auth`).toBe(true);
      expect(await denied(role, "insert into push_subscriptions (endpoint,p256dh,auth) values ('https://x.example/9','" + "k".repeat(30) + "','" + "a".repeat(12) + "')"), `${role} insert subs`).toBe(true);
      expect(await denied(role, "delete from push_subscriptions"), `${role} delete subs`).toBe(true);
      expect(await denied(role, "select * from notification_log"), `${role} log`).toBe(true);
    }
  });

  it("every table has RLS switched on", async () => {
    const { rows } = await db.query<{ relname: string; relrowsecurity: boolean }>(
      "select c.relname, c.relrowsecurity from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r'",
    );
    expect(rows.length).toBeGreaterThanOrEqual(5);
    for (const r of rows) expect(r.relrowsecurity, r.relname).toBe(true);
  });

  it("the server role (service_role) can write, as the scraper and Edge Functions need", async () => {
    await asRole("service_role", async () => {
      await db.query(`update sources set last_status='ok' where id=1`);
      const r = await db.query(`insert into push_subscriptions (endpoint,p256dh,auth) values ('https://fcm.googleapis.com/y','${"k".repeat(30)}','${"a".repeat(12)}') returning id`);
      expect(r.rows).toHaveLength(1);
    });
  });

  it("headline search with ILIKE works and uses valid syntax", async () => {
    await asRole("anon", async () => {
      expect((await db.query("select id from articles where title ilike '%ell%'")).rows).toHaveLength(1);
    });
  });
});
