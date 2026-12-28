import { useCallback, useEffect, useMemo, useState } from "react";
import { envCheck } from "../lib/env";
import type { BriefingTime, CategorySlug } from "../types";
import { browserPushDeps, createPushClient, getPushSupport, showLocalTestNotification } from "../utils/push";
import { useSettings } from "./useSettings";

type Permission = NotificationPermission | "unsupported";

/** Everything the Settings page needs to manage push notifications. */
export function usePush() {
  const { settings, update } = useSettings();
  const support = useMemo(() => getPushSupport(), []);
  const client = useMemo(
    () => createPushClient(browserPushDeps(), envCheck.env?.vapidPublicKey ?? "", support),
    [support],
  );

  const [permission, setPermission] = useState<Permission>(() => (support.supported ? Notification.permission : "unsupported"));
  const [subscribed, setSubscribed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  // On load: is this device already subscribed? Also follow permission changes made in browser settings.
  useEffect(() => {
    if (!support.supported) return;
    let cancelled = false;
    void client.isSubscribed().then((value) => {
      if (!cancelled) setSubscribed(value);
    });
    let status: PermissionStatus | undefined;
    const onChange = () => setPermission(Notification.permission);
    void navigator.permissions
      ?.query({ name: "notifications" as PermissionName })
      .then((s) => {
        status = s;
        s.addEventListener("change", onChange);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      status?.removeEventListener("change", onChange);
    };
  }, [client, support.supported]);

  const enable = useCallback(async () => {
    setBusy(true);
    setMessage(null);
    const result = await client.enable({ categories: settings.categories, briefingTime: settings.briefingTime });
    setPermission(support.supported ? Notification.permission : "unsupported");
    if (result.ok) {
      setSubscribed(true);
      update({ notificationsEnabled: true });
    } else {
      setSubscribed(false);
      update({ notificationsEnabled: false });
      setMessage(result.message);
    }
    setBusy(false);
  }, [client, settings.categories, settings.briefingTime, support.supported, update]);

  const disable = useCallback(async () => {
    setBusy(true);
    setMessage(null);
    const result = await client.disable();
    setSubscribed(false);
    update({ notificationsEnabled: false });
    if (!result.ok) setMessage(result.message);
    setBusy(false);
  }, [client, update]);

  /** Call after changing categories or briefing time. */
  const syncPreferences = useCallback(
    async (next: { categories?: CategorySlug[]; briefingTime?: BriefingTime }) => {
      const merged = { categories: next.categories ?? settings.categories, briefingTime: next.briefingTime ?? settings.briefingTime };
      update(merged);
      if (!subscribed) return;
      const result = await client.updatePreferences(merged);
      setMessage(result.ok ? null : result.message);
    },
    [client, settings.categories, settings.briefingTime, subscribed, update],
  );

  const sendLocalTest = useCallback(async () => {
    const ok = await showLocalTestNotification();
    setMessage(ok ? "A test notification was shown on this device." : "Could not show a test notification. Is permission allowed?");
  }, []);

  return {
    support,
    permission,
    subscribed,
    busy,
    message,
    vapidConfigured: Boolean(envCheck.env?.vapidPublicKey),
    enable,
    disable,
    syncPreferences,
    sendLocalTest,
  };
}
