// Pure logic shared by the Edge Functions (no Deno or network APIs in this file),
// so it can be unit-tested with Vitest:  npm test
//
//   validateSubscribeBody()  - checks what the browser sends to push-subscribe
//   selectArticlesFor()      - which new stories qualify for one subscriber
//   buildPayload()           - the notification text
//   planAndSend()            - the delivery loop (sending is injected)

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

export const BRIEFING_TIMES = ["06:00", "12:00", "18:00"] as const;

export type CategorySlug = (typeof CATEGORY_SLUGS)[number];
export type BriefingTime = (typeof BRIEFING_TIMES)[number];

// Only real browser push services are accepted. Without this, someone could
// register an internal address and make our server call it (SSRF).
const PUSH_HOST_SUFFIXES = [
  "fcm.googleapis.com",
  "android.googleapis.com",
  "push.services.mozilla.com",
  "notify.windows.com",
  "push.apple.com",
];

const BASE64URL = /^[A-Za-z0-9_-]+$/;

export type ValidationResult<T> = { ok: true; value: T } | { ok: false; errors: string[] };

export interface SubscribeCommand {
  action: "subscribe" | "update" | "unsubscribe";
  endpoint: string;
  p256dh: string;
  auth: string;
  categories?: CategorySlug[];
  briefingTime?: BriefingTime;
  enabled?: boolean;
}

export function isAllowedPushEndpoint(endpoint: string): boolean {
  if (endpoint.length > 2000) return false;
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" || url.username || url.password || url.port) return false;
  const host = url.hostname.toLowerCase();
  return PUSH_HOST_SUFFIXES.some((suffix) => host === suffix || host.endsWith("." + suffix));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function validateSubscribeBody(body: unknown): ValidationResult<SubscribeCommand> {
  const errors: string[] = [];
  if (!isRecord(body)) return { ok: false, errors: ["Request body must be a JSON object."] };

  const action = body.action;
  if (action !== "subscribe" && action !== "update" && action !== "unsubscribe") {
    errors.push("action must be 'subscribe', 'update' or 'unsubscribe'.");
  }

  const subscription = body.subscription;
  let endpoint = "";
  let p256dh = "";
  let auth = "";
  if (!isRecord(subscription)) {
    errors.push("subscription is required.");
  } else {
    endpoint = typeof subscription.endpoint === "string" ? subscription.endpoint : "";
    if (!isAllowedPushEndpoint(endpoint)) errors.push("subscription.endpoint is not a supported push service address.");
    const keys = isRecord(subscription.keys) ? subscription.keys : {};
    p256dh = typeof keys.p256dh === "string" ? keys.p256dh : "";
    auth = typeof keys.auth === "string" ? keys.auth : "";
    if (!BASE64URL.test(p256dh) || p256dh.length < 20 || p256dh.length > 200) errors.push("subscription.keys.p256dh is invalid.");
    if (!BASE64URL.test(auth) || auth.length < 8 || auth.length > 100) errors.push("subscription.keys.auth is invalid.");
  }

  let categories: CategorySlug[] | undefined;
  if (body.categories !== undefined) {
    if (
      !Array.isArray(body.categories) ||
      body.categories.length < 1 ||
      body.categories.length > CATEGORY_SLUGS.length ||
      !body.categories.every((c) => typeof c === "string" && (CATEGORY_SLUGS as readonly string[]).includes(c))
    ) {
      errors.push("categories must be a non-empty list of known category slugs.");
    } else {
      categories = [...new Set(body.categories as CategorySlug[])];
    }
  }

  let briefingTime: BriefingTime | undefined;
  if (body.briefing_time !== undefined) {
    if (typeof body.briefing_time !== "string" || !(BRIEFING_TIMES as readonly string[]).includes(body.briefing_time)) {
      errors.push(`briefing_time must be one of ${BRIEFING_TIMES.join(", ")}.`);
    } else {
      briefingTime = body.briefing_time as BriefingTime;
    }
  }

  let enabled: boolean | undefined;
  if (body.enabled !== undefined) {
    if (typeof body.enabled !== "boolean") errors.push("enabled must be true or false.");
    else enabled = body.enabled;
  }

  if (errors.length) return { ok: false, errors };
  return {
    ok: true,
    value: { action: action as SubscribeCommand["action"], endpoint, p256dh, auth, categories, briefingTime, enabled },
  };
}

// --------------------------------------------------------------------- sending

export interface ArticleLite {
  id: string;
  title: string;
  description?: string | null;
  url: string;
  category_slug: string;
  region: string;
  published_at: string;
  source_name: string;
}

export interface SubscriptionRow {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  categories: string[];
  briefing_time: string;
  enabled: boolean;
}

/** New stories that match this subscriber's chosen categories and were not sent before. */
export function selectArticlesFor(
  sub: Pick<SubscriptionRow, "categories">,
  articles: ArticleLite[],
  alreadySent: ReadonlySet<string>,
): ArticleLite[] {
  const wanted = new Set(sub.categories);
  return articles
    .filter((a) => !alreadySent.has(a.id))
    // A Malawi sports story also counts for people who picked "Malawi News".
    .filter((a) => wanted.has(a.category_slug) || (a.region === "malawi" && wanted.has("malawi")))
    .sort((a, b) => {
      const malawi = Number(b.region === "malawi") - Number(a.region === "malawi");
      return malawi !== 0 ? malawi : b.published_at.localeCompare(a.published_at);
    });
}

export interface PushPayload {
  title: string;
  body: string;
  url: string;
  tag: string;
  count: number;
}

function clip(text: string, max: number): string {
  return text.length <= max ? text : text.slice(0, max - 1).trimEnd() + "…";
}

export function buildPayload(articles: ArticleLite[]): PushPayload {
  if (articles.length === 0) throw new Error("buildPayload needs at least one article");
  if (articles.length === 1) {
    const [a] = articles;
    return {
      title: clip(a.title, 90),
      body: clip(a.description ? `${a.source_name} · ${a.description}` : a.source_name, 140),
      url: "/",
      tag: "daily-briefing",
      count: 1,
    };
  }
  const top = articles.slice(0, 3).map((a) => `• ${clip(a.title, 70)}`);
  const more = articles.length > 3 ? `\n+${articles.length - 3} more` : "";
  return {
    title: `${articles.length} new stories`,
    body: top.join("\n") + more,
    url: "/",
    tag: "daily-briefing",
    count: articles.length,
  };
}

export type SendOutcome = { ok: true } | { ok: false; statusCode: number | null };

export interface DeliveryResult {
  subscriptionId: string;
  status: "sent" | "skipped" | "gone" | "failed";
  articleIds: string[];
}

export interface PlanInput {
  subscriptions: SubscriptionRow[];
  articles: ArticleLite[];
  /** subscription id -> article ids already delivered to it */
  sentBefore: ReadonlyMap<string, ReadonlySet<string>>;
  slot: string;
  send: (sub: SubscriptionRow, payloadJson: string) => Promise<SendOutcome>;
  concurrency?: number;
}

/**
 * For each subscriber in this slot: pick qualifying stories, send ONE notification,
 * and report what happened. The caller stores the results (notification_log etc.).
 * A subscriber whose push service answers 404/410 is reported as "gone".
 */
export async function planAndSend(input: PlanInput): Promise<DeliveryResult[]> {
  const { subscriptions, articles, sentBefore, slot, send, concurrency = 10 } = input;
  const eligible = subscriptions.filter((s) => s.enabled && s.briefing_time === slot);
  const results: DeliveryResult[] = new Array(eligible.length);

  async function handle(index: number): Promise<void> {
    const sub = eligible[index];
    const matched = selectArticlesFor(sub, articles, sentBefore.get(sub.id) ?? new Set());
    if (matched.length === 0) {
      results[index] = { subscriptionId: sub.id, status: "skipped", articleIds: [] };
      return;
    }
    let outcome: SendOutcome;
    try {
      outcome = await send(sub, JSON.stringify(buildPayload(matched)));
    } catch {
      outcome = { ok: false, statusCode: null };
    }
    if (outcome.ok) {
      results[index] = { subscriptionId: sub.id, status: "sent", articleIds: matched.map((a) => a.id) };
    } else if (outcome.statusCode === 404 || outcome.statusCode === 410) {
      results[index] = { subscriptionId: sub.id, status: "gone", articleIds: [] };
    } else {
      results[index] = { subscriptionId: sub.id, status: "failed", articleIds: [] };
    }
  }

  for (let start = 0; start < eligible.length; start += concurrency) {
    const batch = eligible.slice(start, start + concurrency).map((_, i) => handle(start + i));
    await Promise.all(batch);
  }
  return results;
}

/**
 * The server key. New Supabase projects provide SUPABASE_SECRET_KEYS (a JSON object of
 * named keys); older projects provide SUPABASE_SERVICE_ROLE_KEY.
 */
export function pickServerKey(secretKeysJson: string | undefined, legacyKey: string | undefined): string | null {
  if (secretKeysJson) {
    try {
      const key = (JSON.parse(secretKeysJson) as Record<string, unknown> | null)?.["default"];
      if (typeof key === "string" && key) return key;
    } catch {
      // fall through to the legacy key
    }
  }
  return legacyKey || null;
}

/** Split a list so that database filters and responses stay within API limits. */
export function chunk<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** Compare two secrets without leaking their length/content through timing. */
export function timingSafeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const x = enc.encode(a);
  const y = enc.encode(b);
  let diff = x.length ^ y.length;
  const length = Math.max(x.length, y.length);
  for (let i = 0; i < length; i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function validateTriggerBody(body: unknown): ValidationResult<{ articleIds: string[]; slot: BriefingTime }> {
  if (!isRecord(body)) return { ok: false, errors: ["Body must be a JSON object."] };
  const errors: string[] = [];
  const ids = body.article_ids;
  if (!Array.isArray(ids) || ids.length < 1 || ids.length > 200 || !ids.every((i) => typeof i === "string" && UUID.test(i))) {
    errors.push("article_ids must be 1-200 article UUIDs.");
  }
  const slot = body.slot ?? "06:00";
  if (typeof slot !== "string" || !(BRIEFING_TIMES as readonly string[]).includes(slot)) {
    errors.push(`slot must be one of ${BRIEFING_TIMES.join(", ")}.`);
  }
  if (errors.length) return { ok: false, errors };
  return { ok: true, value: { articleIds: ids as string[], slot: slot as BriefingTime } };
}
