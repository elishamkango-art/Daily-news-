import { describe, expect, it, vi } from "vitest";
import {
  buildPayload,
  isAllowedPushEndpoint,
  planAndSend,
  selectArticlesFor,
  timingSafeEqual,
  validateSubscribeBody,
  validateTriggerBody,
  type ArticleLite,
  type SubscriptionRow,
} from "../supabase/functions/_shared/notify";

const ENDPOINT = "https://fcm.googleapis.com/fcm/send/abc123";
const KEYS = { p256dh: "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM", auth: "tBHItJI5svbpez7KI4CCXg" };
const goodBody = { action: "subscribe", subscription: { endpoint: ENDPOINT, keys: KEYS }, categories: ["malawi", "tech"], briefing_time: "06:00" };

const article = (id: string, over: Partial<ArticleLite> = {}): ArticleLite => ({
  id,
  title: `Story ${id}`,
  description: "Short snippet",
  url: `https://example.mw/${id}`,
  category_slug: "malawi",
  region: "malawi",
  published_at: "2026-11-15T03:00:00Z",
  source_name: "Malawi24",
  ...over,
});

const sub = (id: string, over: Partial<SubscriptionRow> = {}): SubscriptionRow => ({
  id,
  endpoint: `${ENDPOINT}/${id}`,
  p256dh: KEYS.p256dh,
  auth: KEYS.auth,
  categories: ["malawi"],
  briefing_time: "06:00",
  enabled: true,
  ...over,
});

describe("validateSubscribeBody", () => {
  it("accepts a valid request", () => {
    const result = validateSubscribeBody(goodBody);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.categories).toEqual(["malawi", "tech"]);
      expect(result.value.briefingTime).toBe("06:00");
    }
  });

  it("rejects non-objects and unknown actions", () => {
    expect(validateSubscribeBody(null).ok).toBe(false);
    expect(validateSubscribeBody([]).ok).toBe(false);
    expect(validateSubscribeBody({ ...goodBody, action: "delete-everything" }).ok).toBe(false);
  });

  it.each([
    ["http endpoint", "http://fcm.googleapis.com/x"],
    ["unknown host (SSRF)", "https://internal.example.com/x"],
    ["localhost", "https://localhost/x"],
    ["metadata ip", "https://169.254.169.254/latest"],
    ["lookalike host", "https://fcm.googleapis.com.evil.com/x"],
    ["credentials in url", "https://user:pw@fcm.googleapis.com/x"],
    ["custom port", "https://fcm.googleapis.com:8443/x"],
    ["garbage", "not a url"],
  ])("rejects %s", (_label, endpoint) => {
    expect(isAllowedPushEndpoint(endpoint)).toBe(false);
    expect(validateSubscribeBody({ ...goodBody, subscription: { endpoint, keys: KEYS } }).ok).toBe(false);
  });

  it("accepts the real push services", () => {
    for (const host of ["fcm.googleapis.com", "updates.push.services.mozilla.com", "wns2-par02p.notify.windows.com", "web.push.apple.com"]) {
      expect(isAllowedPushEndpoint(`https://${host}/send/1`)).toBe(true);
    }
  });

  it("rejects bad keys, categories, times and flags", () => {
    expect(validateSubscribeBody({ ...goodBody, subscription: { endpoint: ENDPOINT, keys: { p256dh: "short", auth: KEYS.auth } } }).ok).toBe(false);
    expect(validateSubscribeBody({ ...goodBody, subscription: { endpoint: ENDPOINT, keys: { p256dh: KEYS.p256dh, auth: "<script>" } } }).ok).toBe(false);
    expect(validateSubscribeBody({ ...goodBody, categories: [] }).ok).toBe(false);
    expect(validateSubscribeBody({ ...goodBody, categories: ["gossip"] }).ok).toBe(false);
    expect(validateSubscribeBody({ ...goodBody, briefing_time: "07:30" }).ok).toBe(false);
    expect(validateSubscribeBody({ ...goodBody, enabled: "yes" }).ok).toBe(false);
  });

  it("removes duplicate categories", () => {
    const r = validateSubscribeBody({ ...goodBody, categories: ["tech", "tech", "malawi"] });
    expect(r.ok && r.value.categories).toEqual(["tech", "malawi"]);
  });
});

describe("validateTriggerBody", () => {
  const id = "123e4567-e89b-42d3-a456-426614174000";
  it("accepts UUID lists and defaults the slot", () => {
    const r = validateTriggerBody({ article_ids: [id] });
    expect(r.ok && r.value.slot).toBe("06:00");
  });
  it("rejects bad ids, empty lists and bad slots", () => {
    expect(validateTriggerBody({ article_ids: ["1; drop table"] }).ok).toBe(false);
    expect(validateTriggerBody({ article_ids: [] }).ok).toBe(false);
    expect(validateTriggerBody({ article_ids: [id], slot: "03:00" }).ok).toBe(false);
    expect(validateTriggerBody("x").ok).toBe(false);
  });
});

describe("timingSafeEqual", () => {
  it("matches equal strings only", () => {
    expect(timingSafeEqual("secret", "secret")).toBe(true);
    expect(timingSafeEqual("secret", "secreT")).toBe(false);
    expect(timingSafeEqual("secret", "secret2")).toBe(false);
    expect(timingSafeEqual("", "x")).toBe(false);
  });
});

describe("selectArticlesFor", () => {
  const articles = [
    article("1"),
    article("2", { category_slug: "tech", region: "world" }),
    article("3", { category_slug: "sports", region: "malawi" }),
    article("4", { category_slug: "business", region: "world", published_at: "2026-11-15T05:00:00Z" }),
  ];

  it("matches chosen categories and Malawi region, Malawi first", () => {
    const picked = selectArticlesFor({ categories: ["malawi", "tech"] }, articles, new Set());
    expect(picked.map((a) => a.id)).toEqual(["1", "3", "2"]);
  });

  it("never repeats an already-sent story", () => {
    const picked = selectArticlesFor({ categories: ["malawi", "tech"] }, articles, new Set(["1", "2"]));
    expect(picked.map((a) => a.id)).toEqual(["3"]);
  });

  it("returns nothing when no category matches", () => {
    expect(selectArticlesFor({ categories: ["science"] }, articles, new Set())).toEqual([]);
  });
});

describe("buildPayload", () => {
  it("single story shows headline and source", () => {
    const p = buildPayload([article("1")]);
    expect(p.title).toBe("Story 1");
    expect(p.body).toContain("Malawi24");
    expect(p.count).toBe(1);
  });
  it("several stories give a short summary", () => {
    const p = buildPayload([1, 2, 3, 4, 5].map((n) => article(String(n))));
    expect(p.title).toBe("5 new stories");
    expect(p.body).toContain("+2 more");
    expect(p.tag).toBe("daily-briefing");
  });
  it("clips very long headlines and refuses empty input", () => {
    expect(buildPayload([article("1", { title: "x".repeat(500) })]).title.length).toBeLessThanOrEqual(90);
    expect(() => buildPayload([])).toThrow();
  });
});

describe("planAndSend (delivery flow)", () => {
  const articles = [article("1"), article("2", { category_slug: "tech", region: "world" })];

  it("sends one notification per eligible subscriber and reports ids", async () => {
    const send = vi.fn(async (_s: SubscriptionRow, _p: string) => ({ ok: true }) as const);
    const results = await planAndSend({
      subscriptions: [sub("a", { categories: ["malawi", "tech"] }), sub("b", { categories: ["tech"] })],
      articles,
      sentBefore: new Map(),
      slot: "06:00",
      send,
    });
    expect(send).toHaveBeenCalledTimes(2);
    expect(results.map((r) => [r.subscriptionId, r.status, r.articleIds])).toEqual([
      ["a", "sent", ["1", "2"]],
      ["b", "sent", ["2"]],
    ]);
    const payload = JSON.parse(send.mock.calls[0][1] as string);
    expect(payload.title).toBe("2 new stories");
  });

  it("skips disabled subscribers, other slots, and no-match subscribers", async () => {
    const send = vi.fn(async () => ({ ok: true }) as const);
    const results = await planAndSend({
      subscriptions: [sub("off", { enabled: false }), sub("noon", { briefing_time: "12:00" }), sub("sci", { categories: ["science"] })],
      articles,
      sentBefore: new Map(),
      slot: "06:00",
      send,
    });
    expect(send).not.toHaveBeenCalled();
    expect(results).toEqual([{ subscriptionId: "sci", status: "skipped", articleIds: [] }]);
  });

  it("does not notify twice about the same article (second run sends nothing)", async () => {
    const send = vi.fn(async () => ({ ok: true }) as const);
    const base = { subscriptions: [sub("a", { categories: ["malawi", "tech"] })], articles, slot: "06:00", send };
    const first = await planAndSend({ ...base, sentBefore: new Map() });
    const memory = new Map([["a", new Set(first[0].articleIds)]]);
    const second = await planAndSend({ ...base, sentBefore: memory });
    expect(second[0].status).toBe("skipped");
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("classifies 404/410 as gone and other errors as failed, without throwing", async () => {
    const outcomes: Record<string, () => Promise<never | { ok: false; statusCode: number | null }>> = {
      gone: async () => ({ ok: false, statusCode: 410 }),
      missing: async () => ({ ok: false, statusCode: 404 }),
      broken: async () => ({ ok: false, statusCode: 500 }),
      crash: async () => {
        throw new Error("network");
      },
    };
    const results = await planAndSend({
      subscriptions: Object.keys(outcomes).map((id) => sub(id)),
      articles,
      sentBefore: new Map(),
      slot: "06:00",
      send: (s) => outcomes[s.id](),
    });
    expect(results.map((r) => r.status)).toEqual(["gone", "gone", "failed", "failed"]);
  });

  it("handles more subscribers than the concurrency limit", async () => {
    const subs = Array.from({ length: 25 }, (_, i) => sub(`s${i}`));
    let running = 0;
    let peak = 0;
    const results = await planAndSend({
      subscriptions: subs,
      articles,
      sentBefore: new Map(),
      slot: "06:00",
      concurrency: 5,
      send: async () => {
        running++;
        peak = Math.max(peak, running);
        await new Promise((r) => setTimeout(r, 1));
        running--;
        return { ok: true };
      },
    });
    expect(results).toHaveLength(25);
    expect(results.every((r) => r.status === "sent")).toBe(true);
    expect(peak).toBeLessThanOrEqual(5);
  });
});
