import { useCallback, useSyncExternalStore } from "react";
import type { UserSettings } from "../types";
import { sanitizeSettings } from "../utils/settings";
import { createPersistentStore } from "../utils/store";

export const settingsStore = createPersistentStore<UserSettings>("settings", sanitizeSettings);

export function useSettings() {
  const settings = useSyncExternalStore(settingsStore.subscribe, settingsStore.get);

  const update = useCallback((changes: Partial<UserSettings>) => {
    settingsStore.set(sanitizeSettings({ ...settingsStore.get(), ...changes }));
  }, []);

  return { settings, update };
}
