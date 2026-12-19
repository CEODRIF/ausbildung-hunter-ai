import Link from "next/link";
import { Card } from "@/components/ui";
import { getCurrentUserAndProfile } from "@/lib/auth";
import { resolveOAuthClient } from "@/lib/mcp/oauth";
import { McpAuthorizeClient } from "./consent-client";

export const dynamic = "force-dynamic";

function first(v: string | string[] | undefined): string {
  return (Array.isArray(v) ? v[0] : v) ?? "";
}

export default async function McpAuthorizePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const responseType = first(params.response_type).trim();
  const clientId = first(params.client_id).trim();
  const redirectUri = first(params.redirect_uri).trim();
  const codeChallenge = first(params.code_challenge).trim();
  const codeChallengeMethod = (first(params.code_challenge_method).trim() || "S256").toUpperCase();
  const state = first(params.state).trim();

  const clientCheck =
    responseType === "code" && codeChallenge && codeChallengeMethod === "S256"
      ? resolveOAuthClient(clientId, redirectUri)
      : {
          ok: false as const,
          message:
            "Invalid OAuth 2.1 request parameters (response_type=code, client_id, redirect_uri, and PKCE S256 code_challenge are required).",
        };

  if (!clientCheck.ok) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas px-4 py-10">
        <Card className="w-full max-w-md space-y-3 p-6 text-center">
          <h1 className="text-lg font-bold text-ink">Invalid MCP Authorization Request</h1>
          <p className="text-xs leading-5 text-muted">{clientCheck.message}</p>
          <div className="pt-2">
            <Link
              href="/settings/profile#mcp"
              className="inline-flex h-10 items-center justify-center rounded-xl bg-accent px-4 text-xs font-bold text-white"
            >
              Open Profile AI Settings
            </Link>
          </div>
        </Card>
      </div>
    );
  }

  const { user, profile } = await getCurrentUserAndProfile();
  const activeUser =
    user && profile && profile.account_status === "active"
      ? {
          email: String(profile.email ?? user.email ?? ""),
          fullName: (profile.full_name as string | null) ?? null,
        }
      : null;

  return (
    <McpAuthorizeClient
      signedInUser={activeUser}
      clientId={clientId}
      clientName={clientCheck.clientName}
      redirectUri={redirectUri}
      codeChallenge={codeChallenge}
      state={state}
    />
  );
}
