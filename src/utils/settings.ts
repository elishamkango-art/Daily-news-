import { BRIEFING_TIMES, CATEGORY_SLUGS, type BriefingTime, type CategorySlug, type UserSettings } from "../types";

export const DEFAULT_SETTINGS: UserSettings = {
  notificationsEnabled: false,
  categories: [...CATEGORY_SLUGS],
  briefingTime: "06:00",
};

/** Turn whatever is in storage into valid settings (never trust stored data). */
export function sanitizeSettings(raw: unknown): UserSettings {
  if (typeof raw !== "object" || raw === null) return { ...DEFAULT_SETTINGS, categories: [...DEFAULT_SETTINGS.categories] };
  const value = raw as Record<string, unknown>;

  const categories = Array.isArray(value.categories)
    ? [...new Set(value.categories.filter((c): c is CategorySlug => (CATEGORY_SLUGS as readonly unknown[]).includes(c)))]
    : [];

  const briefingTime = (BRIEFING_TIMES as readonly unknown[]).includes(value.briefingTime)
    ? (value.briefingTime as BriefingTime)
    : DEFAULT_SETTINGS.briefingTime;

  return {
    notificationsEnabled: value.notificationsEnabled === true,
    categories: categories.length > 0 ? categories : [...DEFAULT_SETTINGS.categories],
    briefingTime,
  };
}
