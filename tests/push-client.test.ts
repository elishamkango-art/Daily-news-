import { describe, expect, it, vi } from "vitest";
import {
  createPushClient,
  getPushSupport,
  urlBase64ToUint8Array,
  type PushDeps,
  type RegistrationLike,
  type SubscriptionLike,
} from "../src/utils/push";
import type { PushRequest } from "../src/lib/pushApi";

const VAPID = "BEl62iUYgUivxIkv69yViEuiBIa-ib37J8xQmdoUUpC_rrA8-yBb5sJPsIo3U3IyMxZ8oV7C7s8aXQ3-FH6JhEU";
const prefs = { categories: ["malawi", "tech"] as const, briefingTime: "06:00" as const };

function fakeSubscription(overrides: Partial<ReturnType<SubscriptionLike["toJSON"]>> = {}): SubscriptionLike & { unsubscribe: ReturnType<typeof vi.fn> } {
  return {
    toJSON: () => ({ endpoint: "https://fcm.googleapis.com/fcm/send/xyz", keys: { p256dh: "p256-key-value-1234567890", auth: "auth-secret-1" }, ...overrides }),
    unsubscribe: vi.fn(async () => true),
  };
}

function setup(opts: { permission?: NotificationPermission; requested?: NotificationPermission; existing?: SubscriptionLike | null; api?: PushDeps["api"] } = {}) {
  const created = fakeSubscription();
  const subscribe = vi.fn(async () => created);
  const registration: RegistrationLike = {
    pushManager: { getSubscription: vi.fn(async () => opts.existing ?? null), subscribe },
  };
  const api = vi.fn(opts.api ?? (async (_r: PushRequest) => undefined));
  const requestPermission = vi.fn(async () => opts.requested ?? "granted");
  const deps: PushDeps = {
    getRegistration: async () => registration,
    currentPermission: () => opts.permission ?? "default",
    requestPermission,
    api,
  };
  return { client: createPushClient(deps, VAPID), api, subscribe, requestPermission, created, registration };
}

describe("urlBase64ToUint8Array", () => {
  it("decodes a VAPID key to 65 bytes starting with 0x04", () => {
    const bytes = urlBase64ToUint8Array(VAPID);
    expect(bytes.length).toBe(65);
    expect(bytes[0]).toBe(4);
  });
});

describe("getPushSupport", () => {
  const ok = { isSecureContext: true, navigator: { serviceWorker: {} }, PushManager: function () {}, Notification: function () {} };
  it("supported when everything exists", () => expect(getPushSupport(ok).supported).toBe(true));
  it("explains the https requirement", () => {
    const r = getPushSupport({ ...ok, isSecureContext: false });
    expect(r.supported).toBe(false);
    expect(r.reason).toMatch(/https/);
  });
  it("detects missing service worker and push manager", () => {
    expect(getPushSupport({ ...ok, navigator: {} }).supported).toBe(false);
    expect(getPushSupport({ ...ok, PushManager: undefined }).supported).toBe(false);
  });
});

describe("enable notifications (subscription flow)", () => {
  it("asks permission, subscribes with the VAPID key, then stores the subscription on the server", async () => {
    const { client, api, subscribe, requestPermission } = setup();
    const result = await client.enable({ ...prefs, categories: [...prefs.categories] });
    expect(result).toEqual({ ok: true });
    expect(requestPermission).toHaveBeenCalledTimes(1);
    expect(subscribe).toHaveBeenCalledWith(expect.objectContaining({ userVisibleOnly: true }));
    expect(api).toHaveBeenCalledTimes(1);
    const sent = api.mock.calls[0][0];
    expect(sent.action).toBe("subscribe");
    expect(sent.subscription.endpoint).toMatch(/^https:\/\//);
    expect(sent.subscription.keys).toEqual({ p256dh: "p256-key-value-1234567890", auth: "auth-secret-1" });
    expect(sent.categories).toEqual(["malawi", "tech"]);
    expect(sent.briefing_time).toBe("06:00");
  });

  it("does not ask again when permission is already granted, and reuses an existing subscription", async () => {
    const existing = fakeSubscription();
    const { client, requestPermission, subscribe, api } = setup({ permission: "granted", existing });
    expect((await client.enable({ ...prefs, categories: [...prefs.categories] })).ok).toBe(true);
    expect(requestPermission).not.toHaveBeenCalled();
    expect(subscribe).not.toHaveBeenCalled();
    expect(api).toHaveBeenCalledTimes(1);
  });

  it("stops when the user blocks permission (never subscribes or calls the server)", async () => {
    const { client, subscribe, api } = setup({ requested: "denied" });
    const result = await client.enable({ ...prefs, categories: [...prefs.categories] });
    expect(result).toMatchObject({ ok: false, reason: "denied" });
    expect(subscribe).not.toHaveBeenCalled();
    expect(api).not.toHaveBeenCalled();
  });

  it("explains how to unblock when already denied, without prompting", async () => {
    const { client, requestPermission } = setup({ permission: "denied" });
    const result = await client.enable({ ...prefs, categories: [...prefs.categories] });
    expect(result).toMatchObject({ ok: false, reason: "denied" });
    expect(requestPermission).not.toHaveBeenCalled();
  });

  it("treats a dismissed prompt as not enabled", async () => {
    const { client } = setup({ requested: "default" });
    expect(await client.enable({ ...prefs, categories: [...prefs.categories] })).toMatchObject({ ok: false, reason: "dismissed" });
  });

  it("rolls back the browser subscription if the server rejects it", async () => {
    const { client, created } = setup({ api: async () => { throw new Error("The server could not save"); } });
    const result = await client.enable({ ...prefs, categories: [...prefs.categories] });
    expect(result).toMatchObject({ ok: false, reason: "server-failed" });
    expect(created.unsubscribe).toHaveBeenCalled();
  });

  it("reports a missing VAPID key and unsupported browsers", async () => {
    const deps = setup().client; // unused, only to satisfy types
    void deps;
    const noKey = createPushClient({ getRegistration: async () => { throw new Error("x"); }, currentPermission: () => "default", requestPermission: async () => "granted", api: async () => undefined }, "");
    expect(await noKey.enable({ ...prefs, categories: [...prefs.categories] })).toMatchObject({ ok: false, reason: "no-vapid-key" });
    const unsupported = createPushClient({ getRegistration: async () => { throw new Error("x"); }, currentPermission: () => "default", requestPermission: async () => "granted", api: async () => undefined }, VAPID, { supported: false, reason: "nope" });
    expect(await unsupported.enable({ ...prefs, categories: [...prefs.categories] })).toMatchObject({ ok: false, reason: "unsupported", message: "nope" });
  });

  it("reports browser subscription failures", async () => {
    const { client, subscribe } = setup();
    subscribe.mockRejectedValueOnce(new Error("push service error"));
    expect(await client.enable({ ...prefs, categories: [...prefs.categories] })).toMatchObject({ ok: false, reason: "subscription-failed" });
  });
});

describe("disable / update / status", () => {
  it("unsubscribes on the server and in the browser", async () => {
    const existing = fakeSubscription();
    const { client, api } = setup({ permission: "granted", existing });
    expect(await client.disable()).toEqual({ ok: true });
    expect(api.mock.calls[0][0].action).toBe("unsubscribe");
    expect(existing.unsubscribe).toHaveBeenCalled();
  });

  it("still switches off this device when the server is unreachable", async () => {
    const existing = fakeSubscription();
    const { client } = setup({ permission: "granted", existing, api: async () => { throw new Error("offline"); } });
    const result = await client.disable();
    expect(result.ok).toBe(false);
    expect(existing.unsubscribe).toHaveBeenCalled();
  });

  it("is a no-op when there is no subscription", async () => {
    const { client, api } = setup({ permission: "granted" });
    expect(await client.disable()).toEqual({ ok: true });
    expect(api).not.toHaveBeenCalled();
  });

  it("sends updated categories and time", async () => {
    const existing = fakeSubscription();
    const { client, api } = setup({ permission: "granted", existing });
    expect((await client.updatePreferences({ categories: ["sports"], briefingTime: "18:00" })).ok).toBe(true);
    expect(api.mock.calls[0][0]).toMatchObject({ action: "update", categories: ["sports"], briefing_time: "18:00" });
  });

  it("refuses to update when not subscribed; isSubscribed reflects the browser", async () => {
    const none = setup({ permission: "granted" });
    expect((await none.client.updatePreferences({ categories: ["sports"], briefingTime: "06:00" })).ok).toBe(false);
    expect(await none.client.isSubscribed()).toBe(false);
    const some = setup({ permission: "granted", existing: fakeSubscription() });
    expect(await some.client.isSubscribed()).toBe(true);
  });
});
