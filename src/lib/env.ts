// Reads and validates the public (browser-safe) environment variables.
// Only VITE_* variables are ever exposed to the browser by Vite.

export interface PublicEnv {
  supabaseUrl: string;
  supabaseAnonKey: string;
  vapidPublicKey: string;
}

export interface EnvCheck {
  env: PublicEnv | null;
  problems: string[];
}

const PLACEHOLDER = /your-|your_|<|example\.com/i;

/** A Supabase "service_role" JWT must never be shipped to a browser. */
export function looksLikeServiceRoleKey(key: string): boolean {
  if (key.startsWith("sb_secret_")) return true;
  const parts = key.split(".");
  if (parts.length !== 3) return false;
  try {
    const payload = JSON.parse(atob(parts[1].replace(/-/g, "+").replace(/_/g, "/")));
    return payload?.role === "service_role";
  } catch {
    return false;
  }
}

export function checkEnv(raw: ImportMetaEnv | Record<string, string | undefined>): EnvCheck {
  const problems: string[] = [];
  const url = (raw.VITE_SUPABASE_URL ?? "").trim().replace(/\/$/, "");
  const anon = (raw.VITE_SUPABASE_ANON_KEY ?? "").trim();
  const vapid = (raw.VITE_VAPID_PUBLIC_KEY ?? "").trim();

  if (!url) problems.push("VITE_SUPABASE_URL is missing.");
  else if (!/^https:\/\/[a-z0-9.-]+$/i.test(url) && !/^http:\/\/localhost(:\d+)?$/.test(url)) {
    problems.push("VITE_SUPABASE_URL must look like https://abcd1234.supabase.co");
  } else if (PLACEHOLDER.test(url)) problems.push("VITE_SUPABASE_URL still has the placeholder value.");

  if (!anon) problems.push("VITE_SUPABASE_ANON_KEY is missing.");
  else if (PLACEHOLDER.test(anon)) problems.push("VITE_SUPABASE_ANON_KEY still has the placeholder value.");
  else if (looksLikeServiceRoleKey(anon)) {
    problems.push("VITE_SUPABASE_ANON_KEY contains a SERVICE ROLE key. Remove it immediately and use the public anon key instead.");
  }

  if (problems.length > 0) return { env: null, problems };
  // The VAPID key is optional: without it the app works, only push notifications are unavailable.
  return { env: { supabaseUrl: url, supabaseAnonKey: anon, vapidPublicKey: PLACEHOLDER.test(vapid) ? "" : vapid }, problems: [] };
}

export const envCheck: EnvCheck = checkEnv(import.meta.env);
