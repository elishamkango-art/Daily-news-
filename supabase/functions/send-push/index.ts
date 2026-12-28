// Edge Function: send-push
//
// Called by the scraper (GitHub Actions) after new articles were saved.
// It sends ONE Web Push notification per subscriber who:
//   * has notifications enabled,
//   * chose this briefing slot (06:00 / 12:00 / 18:00 Malawi time),
//   * picked a category that matches at least one new story,
// and never repeats a story (notification_log).
//
// Request (POST, JSON) - must include header  x-trigger-secret: <PUSH_TRIGGER_SECRET>
//   { "article_ids": ["<uuid>", ...], "slot": "06:00" }
//
// Deploy:  npx supabase functions deploy send-push --no-verify-jwt
// Secrets (npx supabase secrets set NAME=value):
//   VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT (mailto:you@example.com), PUSH_TRIGGER_SECRET
//   SUPABASE_URL and the server key are provided automatically by Supabase.

import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";
import {
  type ArticleLite,
  chunk,
  pickServerKey,
  planAndSend,
  type SubscriptionRow,
  timingSafeEqual,
  validateTriggerBody,
} from "../_shared/notify.ts";

const MAX_FAILURES_BEFORE_DISABLE = 5;
const PAGE = 1000; // Supabase returns at most 1000 rows per request by default
const ID_CHUNK = 100; // keeps .in(...) filters short enough for the request URL

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
}

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method !== "POST") return json(405, { error: "Use POST." });

  const expected = Deno.env.get("PUSH_TRIGGER_SECRET");
  if (!expected) return json(500, { error: "PUSH_TRIGGER_SECRET is not configured." });
  if (!timingSafeEqual(req.headers.get("x-trigger-secret") ?? "", expected)) return json(401, { error: "Unauthorized." });

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return json(400, { error: "Body must be valid JSON." });
  }
  const parsed = validateTriggerBody(body);
  if (!parsed.ok) return json(400, { error: "Invalid request.", details: parsed.errors });
  const { articleIds, slot } = parsed.value;

  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = pickServerKey(Deno.env.get("SUPABASE_SECRET_KEYS"), Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"));
  const vapidPublic = Deno.env.get("VAPID_PUBLIC_KEY");
  const vapidPrivate = Deno.env.get("VAPID_PRIVATE_KEY");
  const vapidSubject = Deno.env.get("VAPID_SUBJECT");
  if (!url || !serviceKey || !vapidPublic || !vapidPrivate || !vapidSubject) {
    return json(500, { error: "Server is missing Supabase or VAPID configuration." });
  }

  webpush.setVapidDetails(vapidSubject, vapidPublic, vapidPrivate);
  const db = createClient(url, serviceKey, { auth: { persistSession: false } });

  try {
    // 1. the new stories
    const { data: articleRows, error: articleError } = await db
      .from("articles")
      .select("id, title, description, url, region, published_at, source:sources(name), category:categories(slug)")
      .in("id", articleIds);
    if (articleError) throw articleError;
    // deno-lint-ignore no-explicit-any
    const articles: ArticleLite[] = (articleRows ?? []).map((r: any) => ({
      id: r.id,
      title: r.title,
      description: r.description,
      url: r.url,
      region: r.region,
      published_at: r.published_at,
      source_name: r.source?.name ?? "News",
      category_slug: r.category?.slug ?? "international",
    }));

    // 2. the subscribers for this slot (read page by page)
    const subscriptions: (SubscriptionRow & { failure_count: number })[] = [];
    for (let from = 0; ; from += PAGE) {
      const { data: subRows, error: subError } = await db
        .from("push_subscriptions")
        .select("id, endpoint, p256dh, auth, categories, briefing_time, enabled, failure_count")
        .eq("enabled", true)
        .eq("briefing_time", slot)
        .order("id")
        .range(from, from + PAGE - 1);
      if (subError) throw subError;
      subscriptions.push(...((subRows ?? []) as (SubscriptionRow & { failure_count: number })[]));
      if ((subRows ?? []).length < PAGE) break;
    }
    const failureCounts = new Map(subscriptions.map((s) => [s.id, s.failure_count]));

    // 3. what each subscriber already received
    // 5 subscribers x 200 articles = 1000 rows, so no response is ever cut off.
    const sentBefore = new Map<string, Set<string>>();
    if (articles.length > 0) {
      for (const subIds of chunk(subscriptions.map((s) => s.id), 5)) {
        const { data: logRows, error: logError } = await db
          .from("notification_log")
          .select("subscription_id, article_id")
          .in("subscription_id", subIds)
          .in("article_id", articles.map((a) => a.id));
        if (logError) throw logError;
        for (const row of logRows ?? []) {
          if (!sentBefore.has(row.subscription_id)) sentBefore.set(row.subscription_id, new Set());
          sentBefore.get(row.subscription_id)!.add(row.article_id);
        }
      }
    }

    // 4. deliver
    const results = await planAndSend({
      subscriptions,
      articles,
      sentBefore,
      slot,
      send: async (sub, payloadJson) => {
        try {
          await webpush.sendNotification(
            { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
            payloadJson,
            { TTL: 60 * 60 * 12, urgency: "normal" },
          );
          return { ok: true };
        } catch (err) {
          // deno-lint-ignore no-explicit-any
          return { ok: false, statusCode: (err as any)?.statusCode ?? null };
        }
      },
    });

    // 5. remember what happened
    const logInserts = results.flatMap((r) =>
      r.status === "sent" ? r.articleIds.map((article_id) => ({ subscription_id: r.subscriptionId, article_id })) : []
    );
    if (logInserts.length > 0) {
      const { error } = await db.from("notification_log").upsert(logInserts, { onConflict: "subscription_id,article_id", ignoreDuplicates: true });
      if (error) console.error("Could not write notification_log:", error);
    }

    const sentIds = results.filter((r) => r.status === "sent").map((r) => r.subscriptionId);
    for (const ids of chunk(sentIds, ID_CHUNK)) {
      await db.from("push_subscriptions").update({ last_notified_at: new Date().toISOString(), failure_count: 0 }).in("id", ids);
    }
    const goneIds = results.filter((r) => r.status === "gone").map((r) => r.subscriptionId);
    // phone uninstalled / permission revoked
    for (const ids of chunk(goneIds, ID_CHUNK)) await db.from("push_subscriptions").delete().in("id", ids);
    for (const r of results.filter((x) => x.status === "failed")) {
      const next = (failureCounts.get(r.subscriptionId) ?? 0) + 1;
      await db.from("push_subscriptions").update({ failure_count: next, enabled: next < MAX_FAILURES_BEFORE_DISABLE }).eq("id", r.subscriptionId);
    }

    const count = (status: string) => results.filter((r) => r.status === status).length;
    return json(200, {
      slot,
      subscribers: results.length,
      sent: count("sent"),
      skipped: count("skipped"),
      removed: count("gone"),
      failed: count("failed"),
    });
  } catch (err) {
    console.error("send-push failed:", err);
    return json(500, { error: "Could not send notifications." });
  }
});
