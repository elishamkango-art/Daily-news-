import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { envCheck } from "./env";

/**
 * The browser client uses ONLY the public anon key. Row Level Security in the database
 * allows it to read news and nothing else. If the environment is not configured,
 * `supabase` is null and the app shows a setup screen instead of crashing.
 */
export const supabase: SupabaseClient | null = envCheck.env
  ? createClient(envCheck.env.supabaseUrl, envCheck.env.supabaseAnonKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    })
  : null;

export const envProblems = envCheck.problems;
