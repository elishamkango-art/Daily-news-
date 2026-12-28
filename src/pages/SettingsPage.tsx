import { Bell, BellOff, Check, Download, Info, RefreshCw, Smartphone } from "lucide-react";
import { useState, type ReactNode } from "react";
import { PageHeader } from "../components/PageHeader";
import { Toggle } from "../components/Toggle";
import { useDocumentTitle } from "../hooks/useDocumentTitle";
import { clearArticleCache } from "../hooks/useArticles";
import { useInstallPrompt } from "../hooks/useInstallPrompt";
import { usePush } from "../hooks/usePush";
import { useSettings } from "../hooks/useSettings";
import { fetchArticles, friendlyError } from "../lib/articlesApi";
import { BRIEFING_TIMES, CATEGORY_SLUGS, type BriefingTime, type CategorySlug } from "../types";
import { CATEGORY_LABELS } from "../utils/categories";
import { formatRelative } from "../utils/date";

function Card({ title, icon, children }: { title: string; icon: ReactNode; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <h2 className="mb-3 flex items-center gap-2 text-base font-bold text-slate-900">
        <span className="text-brand-700" aria-hidden="true">
          {icon}
        </span>
        {title}
      </h2>
      {children}
    </section>
  );
}

const PERMISSION_TEXT: Record<string, { label: string; style: string }> = {
  granted: { label: "Allowed", style: "bg-green-100 text-green-800" },
  denied: { label: "Blocked in browser settings", style: "bg-red-100 text-red-800" },
  default: { label: "Not asked yet", style: "bg-slate-100 text-slate-700" },
  unsupported: { label: "Not supported here", style: "bg-slate-100 text-slate-700" },
};

export function SettingsPage() {
  useDocumentTitle("Settings");
  const { settings } = useSettings();
  const push = usePush();
  const install = useInstallPrompt();
  const [refreshNote, setRefreshNote] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [installNote, setInstallNote] = useState<string | null>(null);

  const permission = PERMISSION_TEXT[push.permission] ?? PERMISSION_TEXT.default;

  function toggleCategory(slug: CategorySlug) {
    const has = settings.categories.includes(slug);
    if (has && settings.categories.length === 1) return; // keep at least one
    const next = has ? settings.categories.filter((c) => c !== slug) : [...settings.categories, slug];
    void push.syncPreferences({ categories: next });
  }

  async function refreshNews() {
    setRefreshing(true);
    setRefreshNote(null);
    clearArticleCache();
    try {
      const { articles } = await fetchArticles({ filter: { type: "all" }, pageSize: 1 });
      setRefreshNote(
        articles[0]
          ? `News refreshed. Newest story was published ${formatRelative(articles[0].published_at)}.`
          : "News refreshed, but no stories have been collected yet.",
      );
    } catch (error) {
      setRefreshNote(friendlyError(error));
    }
    setRefreshing(false);
  }

  async function installApp() {
    const outcome = await install.install();
    setInstallNote(outcome === "accepted" ? "Installing…" : outcome === "dismissed" ? "Installation cancelled." : null);
  }

  return (
    <div className="space-y-4">
      <PageHeader title="Settings" subtitle="Your choices are saved on this device." />

      <Card title="Notifications" icon={push.subscribed ? <Bell size={20} /> : <BellOff size={20} />}>
        <div className="flex items-center justify-between gap-4">
          <div>
            <p className="text-sm font-medium text-slate-900">Alert me about new stories</p>
            <p className="mt-0.5 text-sm text-slate-600">One summary notification after each news collection.</p>
          </div>
          <Toggle
            label="Notifications"
            checked={push.subscribed}
            disabled={push.busy || !push.support.supported || !push.vapidConfigured}
            onChange={(on) => void (on ? push.enable() : push.disable())}
          />
        </div>

        <p className="mt-3 flex items-center gap-2 text-sm text-slate-700">
          Browser permission:
          <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${permission.style}`}>{permission.label}</span>
        </p>

        {!push.support.supported ? <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">{push.support.reason}</p> : null}
        {push.support.supported && !push.vapidConfigured ? (
          <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
            Notifications aren't set up yet: the site owner must add VITE_VAPID_PUBLIC_KEY (see docs/DEPLOYMENT.md).
          </p>
        ) : null}
        {push.permission === "denied" ? (
          <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
            Notifications are blocked. In Chrome on Android: open the lock icon next to the address, choose Permissions, allow Notifications.
          </p>
        ) : null}
        {push.message ? (
          <p role="status" className="mt-3 rounded-lg bg-brand-50 px-3 py-2 text-sm text-brand-900">
            {push.message}
          </p>
        ) : null}

        {push.subscribed ? (
          <button
            type="button"
            onClick={() => void push.sendLocalTest()}
            className="mt-3 rounded-full border border-slate-300 px-3.5 py-1.5 text-sm font-medium text-slate-800 hover:border-brand-600 hover:text-brand-700"
          >
            Show a test notification on this device
          </button>
        ) : null}
      </Card>

      <Card title="Preferred categories" icon={<Check size={20} />}>
        <p className="mb-3 text-sm text-slate-600">Notifications are sent only for the categories you tick.</p>
        <fieldset>
          <legend className="sr-only">Notification categories</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {CATEGORY_SLUGS.map((slug) => (
              <label key={slug} className="flex cursor-pointer items-center gap-3 rounded-xl border border-slate-200 px-3 py-2.5 text-sm hover:bg-slate-50">
                <input
                  type="checkbox"
                  className="h-4 w-4 accent-brand-700"
                  checked={settings.categories.includes(slug)}
                  onChange={() => toggleCategory(slug)}
                />
                {CATEGORY_LABELS[slug]}
              </label>
            ))}
          </div>
        </fieldset>
      </Card>

      <Card title="Daily briefing time" icon={<Bell size={20} />}>
        <label htmlFor="briefing-time" className="mb-2 block text-sm text-slate-600">
          When should your notification arrive? (Malawi time)
        </label>
        <select
          id="briefing-time"
          value={settings.briefingTime}
          onChange={(event) => void push.syncPreferences({ briefingTime: event.target.value as BriefingTime })}
          className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm sm:w-64"
        >
          {BRIEFING_TIMES.map((time) => (
            <option key={time} value={time}>
              {time}
              {time === "06:00" ? " (default)" : ""}
            </option>
          ))}
        </select>
        {settings.briefingTime !== "06:00" ? (
          <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
            The collector only runs at 06:00 by default. Notifications at {settings.briefingTime} work once the extra scheduled run is switched on
            in .github/workflows/daily-news.yml (see docs/DEPLOYMENT.md).
          </p>
        ) : null}
      </Card>

      <Card title="Refresh news" icon={<RefreshCw size={20} />}>
        <p className="mb-3 text-sm text-slate-600">Clears the 5-minute memory and checks for the latest stories.</p>
        <button
          type="button"
          onClick={() => void refreshNews()}
          disabled={refreshing}
          className="inline-flex items-center gap-2 rounded-full bg-brand-700 px-4 py-2 text-sm font-medium text-white hover:bg-brand-800 disabled:opacity-60"
        >
          <RefreshCw size={16} className={refreshing ? "animate-spin" : ""} aria-hidden="true" />
          {refreshing ? "Refreshing…" : "Refresh now"}
        </button>
        {refreshNote ? (
          <p role="status" className="mt-3 text-sm text-slate-700">
            {refreshNote}
          </p>
        ) : null}
      </Card>

      <Card title="Install the app" icon={<Smartphone size={20} />}>
        {install.installed ? (
          <p className="flex items-center gap-2 text-sm font-medium text-green-800">
            <Check size={16} aria-hidden="true" /> Daily News Malawi is installed on this device.
          </p>
        ) : install.canInstall ? (
          <button
            type="button"
            onClick={() => void installApp()}
            className="inline-flex items-center gap-2 rounded-full bg-brand-700 px-4 py-2 text-sm font-medium text-white hover:bg-brand-800"
          >
            <Download size={16} aria-hidden="true" /> Install app
          </button>
        ) : (
          <p className="text-sm text-slate-600">
            In Chrome on Android, tap the menu (⋮) and choose <strong>Install app</strong> or <strong>Add to Home screen</strong>. The Install button
            appears here when your browser allows it.
          </p>
        )}
        {installNote ? (
          <p role="status" className="mt-2 text-sm text-slate-700">
            {installNote}
          </p>
        ) : null}
      </Card>

      <Card title="About" icon={<Info size={20} />}>
        <dl className="space-y-1.5 text-sm text-slate-700">
          <div>
            <dt className="inline font-semibold">Daily News Malawi</dt> <dd className="inline">version 1.0.0</dd>
          </div>
          <p>
            Headlines are collected automatically each morning from public news feeds. We show only the headline, a short snippet, the date and
            the source, and always link to the original publisher for the full story.
          </p>
          <p>Your saved stories and settings stay on this device. No account is needed.</p>
        </dl>
      </Card>
    </div>
  );
}
