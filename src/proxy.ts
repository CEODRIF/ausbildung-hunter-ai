import { type NextRequest, NextResponse } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { validateApiCsrfRequest } from "@/lib/security/csrf";
import { needsSupabaseTokenRefresh } from "@/lib/supabase/session-freshness";

export async function proxy(request: NextRequest) {
  const csrf = validateApiCsrfRequest({
    method: request.method,
    pathname: request.nextUrl.pathname,
    requestOrigin: request.nextUrl.origin,
    headers: request.headers,
  });
  if (!csrf.ok) {
    return NextResponse.json(
      { error: "Forbidden", code: "csrf_origin_mismatch" },
      { status: 403 },
    );
  }

  let response = NextResponse.next({ request });
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!supabaseUrl || !supabaseAnonKey) return response;

  // Fast path: anonymous visitors / crawlers with no Supabase session cookie,
  // or authenticated users whose access token still has > 5 minutes before
  // expiry (every protected layout/page/API still validates the session
  // authoritatively via `supabase.auth.getUser()`), skip the redundant
  // proxy-level network round-trip to Supabase Auth.
  const cookies = request.cookies.getAll();
  if (!needsSupabaseTokenRefresh(cookies)) return response;

  const supabase = createServerClient(supabaseUrl, supabaseAnonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) =>
          request.cookies.set(name, value),
        );
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) =>
          response.cookies.set(name, value, options),
        );
      },
    },
  });

  await supabase.auth.getUser();
  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon\\.ico|robots\\.txt|.*\\.(?:svg|png|jpg|jpeg|gif|webp|avif|ico|ttf|pfb|woff|woff2|glb|gltf|mp4|webm|json|xml|txt|map|webmanifest|pdf|wasm)$).*)",
  ],
};
