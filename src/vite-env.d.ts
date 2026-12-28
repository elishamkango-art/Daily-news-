/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Your Supabase project URL, e.g. https://abcd1234.supabase.co */
  readonly VITE_SUPABASE_URL?: string;
  /** The PUBLIC anon / publishable key. NEVER put the service role key here. */
  readonly VITE_SUPABASE_ANON_KEY?: string;
  /** Public VAPID key used for Web Push (safe to expose). */
  readonly VITE_VAPID_PUBLIC_KEY?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
