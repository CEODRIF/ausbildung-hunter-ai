import "server-only";

import { createClient } from "@supabase/supabase-js";
import { getSupabaseEnv } from "@/lib/supabase/config";

/**
 * Stateless implicit-flow Supabase Auth client used EXCLUSIVELY for
 * `auth.resetPasswordForEmail(...)`.
 *
 * Why this exists:
 * The main SSR client (`src/lib/supabase/server.ts`) uses `flowType: "pkce"`,
 * which binds recovery links to a browser-local `code_verifier` cookie. When a
 * user requests a password reset on one browser/device (e.g. desktop Chrome)
 * and taps the email link on another (e.g. Gmail's mobile in-app browser),
 * PKCE fails with `PKCE code verifier not found`.
 *
 * Calling `resetPasswordForEmail` with `flowType: "implicit"` omits the PKCE
 * `code_challenge`, so Supabase delivers a cross-device recovery link that
 * redirects to `/reset-password#access_token=...&refresh_token=...&type=recovery`,
 * which `/reset-password` immediately hands to `POST /api/auth/recovery` to
 * establish server-verified HTTP-only session cookies on any device or WebView.
 */
export function createRecoveryEmailClient() {
  const { supabaseUrl, supabaseAnonKey } = getSupabaseEnv();
  return createClient(supabaseUrl, supabaseAnonKey, {
    auth: {
      flowType: "implicit",
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}
