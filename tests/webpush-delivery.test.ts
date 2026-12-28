// Local proof that the push *message format* is right: we act as a phone (generate a subscription key pair),
// ask the `web-push` library (same version as the Edge Function) to build the encrypted, VAPID-signed request,
// deliver it to a fake push service on localhost, then decrypt what arrived.
// (web-push always uses https when sending itself, so we send the request it generated.)
// This does NOT test Google's push service, Android, or the real Edge Function. See docs/TESTING.md.
import { createECDH, randomBytes } from "node:crypto";
import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
// @ts-expect-error - http_ece ships no types
import ece from "http_ece";
import webpush from "web-push";
import { buildPayload, planAndSend, type ArticleLite, type SubscriptionRow } from "../supabase/functions/_shared/notify";

interface Received {
  headers: IncomingMessage["headers"];
  body: Buffer;
}

let server: ReturnType<typeof createServer>;
let port = 0;
const received: Received[] = [];
let respondWith = 201;

beforeAll(async () => {
  server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      received.push({ headers: req.headers, body: Buffer.concat(chunks) });
      res.statusCode = respondWith;
      res.end();
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  port = (server.address() as AddressInfo).port;
});
afterAll(() => server.close());

const vapid = webpush.generateVAPIDKeys();
webpush.setVapidDetails("mailto:test@example.com", vapid.publicKey, vapid.privateKey);

function makePhone() {
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  const auth = randomBytes(16);
  return {
    ecdh,
    auth,
    subscription: {
      endpoint: `http://127.0.0.1:${port}/push/abc`,
      keys: { p256dh: ecdh.getPublicKey().toString("base64url"), auth: auth.toString("base64url") },
    },
  };
}

/** Same request web-push would send, delivered to our local fake push service. */
async function deliver(sub: { endpoint: string; keys: { p256dh: string; auth: string } }, payload: string, options: Record<string, unknown> = {}) {
  const details = webpush.generateRequestDetails(sub, payload, options);
  const response = await fetch(details.endpoint, { method: details.method, headers: details.headers, body: new Uint8Array(details.body as Buffer) });
  return response.status;
}

const article = (id: string, over: Partial<ArticleLite> = {}): ArticleLite => ({
  id, title: `Headline ${id}`, description: "Snippet", url: "https://x.example/" + id, category_slug: "malawi",
  region: "malawi", published_at: "2026-11-15T03:00:00Z", source_name: "Malawi24", ...over,
});

describe("Web Push message format", () => {
  it("is VAPID-signed, encrypted, and decrypts to our payload on the 'phone'", async () => {
    const phone = makePhone();
    const payload = JSON.stringify(buildPayload([article("1"), article("2")]));
    received.length = 0;
    expect(await deliver(phone.subscription, payload, { TTL: 43200 })).toBe(201);

    const req = received[0];
    expect(req.headers["content-encoding"]).toBe("aes128gcm");
    expect(req.headers.ttl).toBe("43200");
    expect(req.headers.authorization).toMatch(/^vapid t=.+, k=/);
    expect(req.headers.authorization).toContain(vapid.publicKey);
    expect(req.body.toString("utf8")).not.toContain("Headline"); // not readable in transit

    const clear = ece.decrypt(req.body, { version: "aes128gcm", privateKey: phone.ecdh, authSecret: phone.auth.toString("base64url") });
    const message = JSON.parse(clear.toString("utf8"));
    expect(message).toMatchObject({ title: "2 new stories", tag: "daily-briefing", url: "/", count: 2 });
  });

  it("works through planAndSend: one message per subscriber, expired subscriptions detected", async () => {
    const phone = makePhone();
    const subs: SubscriptionRow[] = [
      { id: "live", endpoint: phone.subscription.endpoint, p256dh: phone.subscription.keys.p256dh, auth: phone.subscription.keys.auth, categories: ["malawi"], briefing_time: "06:00", enabled: true },
      { id: "dead", endpoint: phone.subscription.endpoint + "-dead", p256dh: phone.subscription.keys.p256dh, auth: phone.subscription.keys.auth, categories: ["malawi"], briefing_time: "06:00", enabled: true },
    ];
    received.length = 0;
    const results = await planAndSend({
      subscriptions: subs,
      articles: [article("1")],
      sentBefore: new Map(),
      slot: "06:00",
      send: async (sub, payloadJson) => {
        respondWith = sub.id === "dead" ? 410 : 201; // push service says the phone is gone
        const status = await deliver({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, payloadJson);
        return status >= 200 && status < 300 ? { ok: true } : { ok: false, statusCode: status };
      },
      concurrency: 1,
    });
    respondWith = 201;
    expect(results.map((r) => [r.subscriptionId, r.status])).toEqual([["live", "sent"], ["dead", "gone"]]);
    expect(received).toHaveLength(2);
  });
});
