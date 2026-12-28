// Edge Function: push-subscribe
//
// The browser calls this to enable, change or disable push notifications.
// The browser can NOT write to push_subscriptions directly (Row Level Security
// blocks it), so every request is validated here first.
//
// Request (POST, JSON):
//   { "action": "subscribe" | "update" | "unsubscribe",
//     "subscription": { "endpoint": "...", "keys": { "p256dh": "...", "auth": "..." } },
//     "categories": ["malawi", "africa"],     // optional for update/unsubscribe
//     "briefing_time": "06:00",               // optional
//     "enabled": true }                       // optional (update only)
//
// Deploy:  npx supabase functions deploy push-subscribe --no-verify-jwt
// Secrets: SUPABASE_URL and the server key are provided automatically by Supabase.
//          ALLOWED_ORIGINS (optional): comma list, e.g. https://daily-news-malawi.vercel.app

import { createClient } from "npm:@supabase/supabase-js@2";
import { pickServerKey, timingSafeEqual, validateSubscribeBody } from "../_shared/notify.ts";

const MAX_BODY_BYTES = 10_000;

function corsHeaders(req: Request): HeadersInit {
  const allowed = (Deno.env.get("ALLOWED_ORIGINS") ?? "*").split(",").map((s) => s.trim()).filter(Boolean);
  const origin = req.headers.get("origin") ?? "";
  const allowOrigin = allowed.includes("*") ? "*" : allowed.includes(origin) ? origin : allowed[0] ?? "";
  return {
    "Access-Control-Allow-Origin": allowOrigin,
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    Vary: "Origin",
  };
}

function json(req: Request, status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(req), "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders(req) });
  if (req.method !== "POST") return json(req, 405, { error: "Use POST." });

  const raw = await req.text();
  if (raw.length > MAX_BODY_BYTES) return json(req, 413, { error: "Request too large." });

  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return json(req, 400, { error: "Body must be valid JSON." });
  }

  const parsed = validateSubscribeBody(body);
  if (!parsed.ok) return json(req, 400, { error: "Invalid request.", details: parsed.errors });
  const cmd = parsed.value;

  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = pickServerKey(Deno.env.get("SUPABASE_SECRET_KEYS"), Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"));
  if (!url || !serviceKey) return json(req, 500, { error: "Server is not configured." });
  const db = createClient(url, serviceKey, { auth: { persistSession: false } });

  try {
    if (cmd.action === "subscribe") {
      const { error } = await db.from("push_subscriptions").upsert(
        {
          endpoint: cmd.endpoint,
          p256dh: cmd.p256dh,
          auth: cmd.auth,
          categories: cmd.categories ?? ["malawi", "africa", "international", "tech", "education", "business", "sports", "science"],
          briefing_time: cmd.briefingTime ?? "06:00",
          enabled: true,
          failure_count: 0,
          user_agent: (req.headers.get("user-agent") ?? "").slice(0, 300) || null,
        },
        { onConflict: "endpoint" },
      );
      if (error) throw error;
      return json(req, 200, { ok: true });
    }

    // update / unsubscribe: caller must prove they own the subscription by sending its auth secret
    const { data: existing, error: findError } = await db
      .from("push_subscriptions")
      .select("id, auth")
      .eq("endpoint", cmd.endpoint)
      .maybeSingle();
    if (findError) throw findError;
    if (!existing || !timingSafeEqual(existing.auth, cmd.auth)) return json(req, 404, { error: "Subscription not found." });

    if (cmd.action === "unsubscribe") {
      const { error } = await db.from("push_subscriptions").delete().eq("id", existing.id);
      if (error) throw error;
      return json(req, 200, { ok: true });
    }

    const changes: Record<string, unknown> = {};
    if (cmd.categories) changes.categories = cmd.categories;
    if (cmd.briefingTime) changes.briefing_time = cmd.briefingTime;
    if (cmd.enabled !== undefined) changes.enabled = cmd.enabled;
    if (Object.keys(changes).length === 0) return json(req, 400, { error: "Nothing to update." });
    const { error } = await db.from("push_subscriptions").update(changes).eq("id", existing.id);
    if (error) throw error;
    return json(req, 200, { ok: true });
  } catch (err) {
    console.error("push-subscribe failed:", err);
    return json(req, 500, { error: "Something went wrong. Please try again." });
  }
});
