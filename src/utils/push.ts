// Browser side of Web Push.
//
// Flow when the user taps "Enable notifications":
//   1. check the browser supports it (HTTPS, service worker, Push API)
//   2. ask for permission (only after a tap, as browsers require)
//   3. subscribe with our PUBLIC VAPID key -> the browser returns a unique endpoint + keys
//   4. send that subscription to the `push-subscribe` Edge Function, which stores it
//
// The logic lives in createPushClient() with injected dependencies so the whole flow
// can be unit-tested without a real browser.

import { callPushSubscribe, type PushRequest, type PushSubscriptionJson } from "../lib/pushApi";
import type { BriefingTime, CategorySlug } from "../types";

export function urlBase64ToUint8Array(base64: string): Uint8Array {
  const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob(padded.replace(/-/g, "+").replace(/_/g, "/"));
  const output = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) output[i] = raw.charCodeAt(i);
  return output;
}

export interface PushSupport {
  supported: boolean;
  /** Plain-English explanation when not supported. */
  reason: string | null;
}

export interface BrowserLike {
  isSecureContext?: boolean;
  navigator?: { serviceWorker?: unknown };
  PushManager?: unknown;
  Notification?: unknown;
}

export function getPushSupport(env: BrowserLike = globalThis as unknown as BrowserLike): PushSupport {
  if (env.isSecureContext === false) {
    return { supported: false, reason: "Notifications need a secure (https) connection. Open the app from its https:// address." };
  }
  if (!env.navigator || !("serviceWorker" in env.navigator)) {
    return { supported: false, reason: "This browser does not support service workers, which notifications need. Try Chrome on Android." };
  }
  if (!env.PushManager || !env.Notification) {
    return { supported: false, reason: "This browser does not support push notifications. Try Chrome on Android." };
  }
  return { supported: true, reason: null };
}

export interface SubscriptionLike {
  toJSON(): { endpoint?: string; keys?: Record<string, string> };
  unsubscribe(): Promise<boolean>;
}

export interface RegistrationLike {
  pushManager: {
    getSubscription(): Promise<SubscriptionLike | null>;
    subscribe(options: { userVisibleOnly: boolean; applicationServerKey: Uint8Array | BufferSource }): Promise<SubscriptionLike>;
  };
}

export interface PushDeps {
  getRegistration(): Promise<RegistrationLike>;
  currentPermission(): NotificationPermission;
  requestPermission(): Promise<NotificationPermission>;
  api(request: PushRequest): Promise<void>;
}

export type PushFailureReason = "unsupported" | "no-vapid-key" | "denied" | "dismissed" | "subscription-failed" | "server-failed";

export type PushResult = { ok: true } | { ok: false; reason: PushFailureReason; message: string };

export interface PushPreferences {
  categories: CategorySlug[];
  briefingTime: BriefingTime;
}

function toSubscriptionJson(sub: SubscriptionLike): PushSubscriptionJson | null {
  const json = sub.toJSON();
  if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) return null;
  return { endpoint: json.endpoint, keys: { p256dh: json.keys.p256dh, auth: json.keys.auth } };
}

export function createPushClient(deps: PushDeps, vapidPublicKey: string, support: PushSupport = { supported: true, reason: null }) {
  async function enable(prefs: PushPreferences): Promise<PushResult> {
    if (!support.supported) return { ok: false, reason: "unsupported", message: support.reason ?? "Notifications are not supported here." };
    if (!vapidPublicKey) {
      return { ok: false, reason: "no-vapid-key", message: "Notifications are not configured yet (VITE_VAPID_PUBLIC_KEY is missing)." };
    }

    let permission = deps.currentPermission();
    if (permission === "denied") {
      return { ok: false, reason: "denied", message: "Notifications are blocked for this site. Allow them in your browser's site settings, then try again." };
    }
    if (permission === "default") permission = await deps.requestPermission();
    if (permission === "denied") return { ok: false, reason: "denied", message: "Notifications were blocked. You can allow them later in your browser's site settings." };
    if (permission !== "granted") return { ok: false, reason: "dismissed", message: "Permission was not given, so notifications stay off." };

    let registration: RegistrationLike;
    let subscription: SubscriptionLike;
    let createdNew = false;
    try {
      registration = await deps.getRegistration();
      const key = urlBase64ToUint8Array(vapidPublicKey);
      const existing = await registration.pushManager.getSubscription();
      if (existing) {
        subscription = existing;
      } else {
        subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key as BufferSource });
        createdNew = true;
      }
    } catch {
      return { ok: false, reason: "subscription-failed", message: "Your browser could not create a notification subscription. Please try again." };
    }

    const json = toSubscriptionJson(subscription);
    if (!json) {
      return { ok: false, reason: "subscription-failed", message: "The browser returned an incomplete subscription. Please try again." };
    }

    try {
      await deps.api({ action: "subscribe", subscription: json, categories: prefs.categories, briefing_time: prefs.briefingTime });
    } catch (error) {
      if (createdNew) await subscription.unsubscribe().catch(() => false); // keep browser and server in agreement
      return { ok: false, reason: "server-failed", message: error instanceof Error ? error.message : "The server could not save your subscription." };
    }
    return { ok: true };
  }

  async function disable(): Promise<PushResult> {
    try {
      const registration = await deps.getRegistration();
      const subscription = await registration.pushManager.getSubscription();
      if (!subscription) return { ok: true };
      const json = toSubscriptionJson(subscription);
      let serverMessage: string | null = null;
      if (json) {
        try {
          await deps.api({ action: "unsubscribe", subscription: json });
        } catch (error) {
          serverMessage = error instanceof Error ? error.message : "server problem";
        }
      }
      await subscription.unsubscribe(); // always stop this device, even if the server was unreachable
      if (serverMessage) return { ok: false, reason: "server-failed", message: `Notifications are off on this device. (${serverMessage})` };
      return { ok: true };
    } catch {
      return { ok: false, reason: "subscription-failed", message: "Could not turn notifications off. Please try again." };
    }
  }

  async function updatePreferences(prefs: PushPreferences): Promise<PushResult> {
    try {
      const registration = await deps.getRegistration();
      const subscription = await registration.pushManager.getSubscription();
      const json = subscription ? toSubscriptionJson(subscription) : null;
      if (!json) return { ok: false, reason: "subscription-failed", message: "Notifications are not enabled on this device." };
      await deps.api({ action: "update", subscription: json, categories: prefs.categories, briefing_time: prefs.briefingTime });
      return { ok: true };
    } catch (error) {
      return { ok: false, reason: "server-failed", message: error instanceof Error ? error.message : "Could not save your preferences." };
    }
  }

  async function isSubscribed(): Promise<boolean> {
    try {
      const registration = await deps.getRegistration();
      return (await registration.pushManager.getSubscription()) !== null;
    } catch {
      return false;
    }
  }

  return { enable, disable, updatePreferences, isSubscribed };
}

/** Real browser dependencies. */
export function browserPushDeps(): PushDeps {
  return {
    async getRegistration() {
      const existing = await navigator.serviceWorker.getRegistration("/");
      if (!existing) await navigator.serviceWorker.register("/sw.js");
      return (await navigator.serviceWorker.ready) as unknown as RegistrationLike;
    },
    currentPermission: () => Notification.permission,
    requestPermission: () => Notification.requestPermission(),
    api: callPushSubscribe,
  };
}

/** Shows a notification from this device only (does NOT test server delivery). */
export async function showLocalTestNotification(): Promise<boolean> {
  try {
    if (!("serviceWorker" in navigator) || Notification.permission !== "granted") return false;
    const registration = await navigator.serviceWorker.ready;
    await registration.showNotification("Daily News Malawi", {
      body: "Notifications work on this device. Real alerts arrive after each news collection.",
      icon: "/icons/icon-192.png",
      badge: "/icons/badge-72.png",
      tag: "dnm-test",
    });
    return true;
  } catch {
    return false;
  }
}
