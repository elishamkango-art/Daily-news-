import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import vm from "node:vm";
import { describe, expect, it } from "vitest";

const root = resolve(__dirname, "..");
const read = (p: string) => readFileSync(resolve(root, p), "utf8");

function pngSize(path: string): [number, number] {
  const buf = readFileSync(resolve(root, path));
  expect(buf.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
  return [buf.readUInt32BE(16), buf.readUInt32BE(20)];
}

describe("manifest.webmanifest", () => {
  const manifest = JSON.parse(read("public/manifest.webmanifest"));

  it("has the fields Chrome on Android needs to offer installation", () => {
    expect(manifest.name).toBe("Daily News Malawi");
    expect(manifest.short_name.length).toBeLessThanOrEqual(12);
    expect(manifest.start_url).toBeTruthy();
    expect(manifest.scope).toBe("/");
    expect(manifest.display).toBe("standalone");
    expect(manifest.theme_color).toMatch(/^#[0-9a-f]{6}$/i);
    expect(manifest.background_color).toMatch(/^#[0-9a-f]{6}$/i);
  });

  it("lists 192px, 512px and maskable icons that exist with the right dimensions", () => {
    const sizes = new Set<string>();
    for (const icon of manifest.icons) {
      const file = `public${icon.src}`;
      expect(existsSync(resolve(root, file)), file).toBe(true);
      const [w, h] = pngSize(file);
      expect(`${w}x${h}`).toBe(icon.sizes);
      sizes.add(`${icon.sizes}:${icon.purpose}`);
    }
    expect(sizes.has("192x192:any")).toBe(true);
    expect(sizes.has("512x512:any")).toBe(true);
    expect(sizes.has("512x512:maskable")).toBe(true);
  });

  it("shortcuts point at real routes", () => {
    const html = read("src/utils/categories.ts");
    for (const s of manifest.shortcuts) {
      expect(s.url === "/saved" || html.includes(`path: "${s.url}"`), s.url).toBe(true);
    }
  });

  it("index.html links the manifest, theme colour and icons that exist", () => {
    const html = read("index.html");
    expect(html).toContain('rel="manifest" href="/manifest.webmanifest"');
    expect(html).toContain('name="theme-color"');
    expect(html).toContain('<meta name="viewport"');
    for (const m of html.matchAll(/href="(\/[^"]+\.(?:png|svg))"/g)) expect(existsSync(resolve(root, "public" + m[1])), m[1]).toBe(true);
  });

  it("notification badge and icon files used by the service worker exist", () => {
    for (const f of ["public/icons/icon-192.png", "public/icons/badge-72.png"]) expect(existsSync(resolve(root, f)), f).toBe(true);
  });
});

// ---- Run the real sw.js inside a sandbox with a fake service-worker environment ----
function loadServiceWorker() {
  const listeners: Record<string, (event: any) => void> = {};
  const shown: { title: string; options: any }[] = [];
  const opened: string[] = [];
  const cacheStore = new Map<string, Map<string, unknown>>();
  const caches = {
    open: async (name: string) => {
      if (!cacheStore.has(name)) cacheStore.set(name, new Map());
      const store = cacheStore.get(name)!;
      return { add: async (u: string) => void store.set(u, 1), put: async (u: any, r: unknown) => void store.set(String(u?.url ?? u), r), match: async (u: any) => store.get(String(u?.url ?? u)) };
    },
    keys: async () => [...cacheStore.keys()],
    delete: async (k: string) => cacheStore.delete(k),
    match: async () => undefined,
  };
  const self: any = {
    location: { origin: "https://dnm.example" },
    registration: { showNotification: async (title: string, options: any) => void shown.push({ title, options }) },
    clients: { claim: async () => undefined, matchAll: async () => [], openWindow: async (u: string) => void opened.push(u) },
    skipWaiting: async () => undefined,
    addEventListener: (type: string, fn: (e: any) => void) => (listeners[type] = fn),
  };
  vm.runInNewContext(read("public/sw.js"), { self, caches, URL, fetch: async () => ({ clone: () => ({}), status: 200 }), Promise, console });
  return { listeners, shown, opened, self, cacheStore };
}

async function dispatch(listener: (e: any) => void, event: Record<string, unknown>) {
  const waits: Promise<unknown>[] = [];
  listener({ ...event, waitUntil: (p: Promise<unknown>) => waits.push(p) });
  await Promise.all(waits);
}

describe("sw.js (executed in a sandbox)", () => {
  it("registers install, activate, fetch, push and notificationclick handlers", () => {
    const { listeners } = loadServiceWorker();
    for (const name of ["install", "activate", "fetch", "push", "notificationclick"]) expect(typeof listeners[name], name).toBe("function");
  });

  it("shows a notification from a push message with the correct text, icon and click target", async () => {
    const { listeners, shown } = loadServiceWorker();
    const data = { title: "3 new stories", body: "• A\n• B", url: "/malawi", tag: "daily-briefing" };
    await dispatch(listeners.push, { data: { json: () => data } });
    expect(shown).toHaveLength(1);
    expect(shown[0].title).toBe("3 new stories");
    expect(shown[0].options.body).toBe("• A\n• B");
    expect(shown[0].options.icon).toBe("/icons/icon-192.png");
    expect(shown[0].options.data.url).toBe("/malawi");
  });

  it("falls back to a generic notification for empty or broken payloads", async () => {
    const { listeners, shown } = loadServiceWorker();
    await dispatch(listeners.push, { data: null });
    await dispatch(listeners.push, { data: { json: () => { throw new Error("bad json"); } } });
    expect(shown.map((s) => s.title)).toEqual(["Daily News Malawi", "Daily News Malawi"]);
  });

  it("ignores external URLs in a push payload (cannot be used to open other sites)", async () => {
    const { listeners, shown } = loadServiceWorker();
    await dispatch(listeners.push, { data: { json: () => ({ title: "x", body: "y", url: "https://evil.example/phish" }) } });
    expect(shown[0].options.data.url).toBe("/");
  });

  it("opens the app when a notification is clicked", async () => {
    const { listeners, opened } = loadServiceWorker();
    let closed = false;
    await dispatch(listeners.notificationclick, { notification: { close: () => (closed = true), data: { url: "/malawi" } } });
    expect(closed).toBe(true);
    expect(opened).toEqual(["https://dnm.example/malawi"]);
  });

  it("precaches the app shell on install and removes old caches on activate", async () => {
    const { listeners, cacheStore } = loadServiceWorker();
    cacheStore.set("dnm-v0-shell", new Map());
    await dispatch(listeners.install, {});
    expect(cacheStore.get("dnm-v2-shell")?.has("/index.html")).toBe(true);
    await dispatch(listeners.activate, {});
    expect(cacheStore.has("dnm-v0-shell")).toBe(false);
    expect(cacheStore.has("dnm-v2-shell")).toBe(true);
  });

  it("never intercepts non-GET or cross-origin requests (news API stays live)", () => {
    const { listeners } = loadServiceWorker();
    let responded = false;
    const mk = (method: string, url: string) => ({ request: { method, url, mode: "cors" }, respondWith: () => (responded = true) });
    listeners.fetch(mk("POST", "https://dnm.example/x"));
    listeners.fetch(mk("GET", "https://abcd.supabase.co/rest/v1/articles"));
    expect(responded).toBe(false);
  });
});
