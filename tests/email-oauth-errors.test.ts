/**
 * Gmail OAuth callback — error surfacing.
 *
 * The callback redirects to /settings/email?error=connection_failed for ANY
 * failure inside its try block. The provider/DB details must survive in the
 * thrown message (and therefore in the function log) so the real cause —
 * e.g. Google's `invalid_client`, a 401 from userinfo, a missing
 * EMAIL_TOKEN_ENCRYPTION_KEY, or a PostgREST `42P01` — is diagnosable.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));

const { createAdminClient } = await import("@/lib/supabase/admin");
const {
  EmailAccountAlreadyLinkedError,
  exchangeGoogleCode,
  fetchGoogleIdentity,
  saveEmailAccount,
} = await import("@/lib/email-oauth");

function mockFetch(status: number, json?: unknown, nonJson = false) {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue({
      ok: status >= 200 && status < 300,
      status,
      json: async () => {
        if (nonJson) throw new Error("body is not json");
        return json;
      },
    }),
  );
}

beforeEach(() => {
  vi.stubEnv("GOOGLE_CLIENT_ID", "test-client-id");
  vi.stubEnv("GOOGLE_CLIENT_SECRET", "test-client-secret");
  vi.stubEnv(
    "GOOGLE_REDIRECT_URI",
    "https://example.com/api/email/callback/gmail",
  );
  vi.stubEnv("EMAIL_TOKEN_ENCRYPTION_KEY", "0".repeat(64));
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("exchangeGoogleCode", () => {
  it("keeps the happy path", async () => {
    mockFetch(200, {
      access_token: "at-123",
      refresh_token: "rt-456",
      expires_in: 3599,
      scope: "openid email",
    });
    const tokens = await exchangeGoogleCode("auth-code");
    expect(tokens.access_token).toBe("at-123");
    expect(tokens.refresh_token).toBe("rt-456");
  });

  it("surfaces Google's error code and description (e.g. bad client secret)", async () => {
    mockFetch(401, {
      error: "invalid_client",
      error_description: "Bad Request: client_secret is incorrect",
    });
    await expect(exchangeGoogleCode("auth-code")).rejects.toThrow(
      /Gmail authorization failed\. \(HTTP 401: invalid_client: Bad Request: client_secret is incorrect\)/,
    );
  });

  it("keeps the fallback when the error body is not JSON", async () => {
    mockFetch(502, undefined, true);
    await expect(exchangeGoogleCode("auth-code")).rejects.toThrow(
      /Gmail authorization failed\. \(HTTP 502\)/,
    );
  });
});

describe("fetchGoogleIdentity", () => {
  it("surfaces Google's error body on failure", async () => {
    mockFetch(401, {
      error: "invalid_scope",
      error_description: "Invalid or insufficient scope",
    });
    await expect(fetchGoogleIdentity("token")).rejects.toThrow(
      /Gmail account verification failed\. \(HTTP 401: invalid_scope: Invalid or insufficient scope\)/,
    );
  });

  it("keeps the fallback when the error body is not JSON", async () => {
    mockFetch(500, undefined, true);
    await expect(fetchGoogleIdentity("token")).rejects.toThrow(
      /Gmail account verification failed\. \(HTTP 500\)/,
    );
  });
});

function mockEmailAccountsAdmin(opts: {
  conflictById?: { id: string } | null;
  conflictByEmail?: { id: string } | null;
  existingOwn?: { refresh_token_encrypted: string | null } | null;
  upsertResult?: { data: unknown; error: unknown };
  onUpsert?: (row: Record<string, unknown>) => void;
}) {
  let selectCall = 0;
  const makeSelectChain = () => {
    const idx = selectCall++;
    const chain: Record<string, unknown> = {
      eq: () => chain,
      neq: () => chain,
      ilike: () => chain,
      limit: () => chain,
      maybeSingle: async () => {
        if (idx === 0) return { data: opts.conflictById ?? null, error: null };
        if (idx === 1) return { data: opts.conflictByEmail ?? null, error: null };
        return { data: opts.existingOwn ?? null, error: null };
      },
    };
    return chain;
  };
  vi.mocked(createAdminClient).mockReturnValue({
    from: () => ({
      select: () => makeSelectChain(),
      upsert: (row: Record<string, unknown>) => {
        opts.onUpsert?.(row);
        return {
          select: () => ({
            single: async () =>
              opts.upsertResult ?? { data: { id: "acc-1" }, error: null },
          }),
        };
      },
    }),
  } as never);
}

describe("saveEmailAccount", () => {
  it("includes the PostgREST error code when the upsert fails", async () => {
    mockEmailAccountsAdmin({
      upsertResult: {
        data: null,
        error: {
          message: 'relation "public.email_accounts" does not exist',
          code: "42P01",
        },
      },
    });
    await expect(
      saveEmailAccount({
        userId: "u-1",
        provider: "gmail",
        providerAccountId: "google-sub",
        email: "user@example.com",
        accessToken: "at",
        refreshToken: null,
        expiresAt: null,
        scopes: ["openid"],
      }),
    ).rejects.toThrow(
      /Saving email account failed \[42P01\]: relation "public.email_accounts" does not exist/,
    );
  });

  it("heals a flagged account on re-authorization (clears requires_reconnect + reconnect_reason)", async () => {
    let written: Record<string, unknown> | null = null;
    mockEmailAccountsAdmin({
      onUpsert: (row) => {
        written = row;
      },
    });
    await saveEmailAccount({
      userId: "u-1",
      provider: "gmail",
      providerAccountId: "google-sub",
      email: "user@example.com",
      accessToken: "at",
      refreshToken: "rt",
      expiresAt: null,
      scopes: ["openid"],
    });
    expect(written).toMatchObject({
      is_active: true,
      requires_reconnect: false,
      reconnect_reason: null,
    });
  });

  it("preserves an existing refresh_token_encrypted when the provider omits refresh_token on reconnect", async () => {
    let written: Record<string, unknown> | null = null;
    mockEmailAccountsAdmin({
      existingOwn: { refresh_token_encrypted: "enc-existing-rt" },
      onUpsert: (row) => {
        written = row;
      },
    });
    await saveEmailAccount({
      userId: "u-1",
      provider: "gmail",
      providerAccountId: "google-sub",
      email: "user@example.com",
      accessToken: "at",
      refreshToken: null,
      expiresAt: null,
      scopes: ["openid"],
    });
    expect(written).toMatchObject({
      refresh_token_encrypted: "enc-existing-rt",
    });
  });

  it("rejects linking a Gmail account already connected to another user", async () => {
    mockEmailAccountsAdmin({
      conflictById: { id: "other-acc" },
    });
    await expect(
      saveEmailAccount({
        userId: "u-2",
        provider: "gmail",
        providerAccountId: "google-sub",
        email: "user@example.com",
        accessToken: "at",
        refreshToken: "rt",
        expiresAt: null,
        scopes: ["openid"],
      }),
    ).rejects.toBeInstanceOf(EmailAccountAlreadyLinkedError);
  });

  it("rejects linking the same Gmail address already connected to another user", async () => {
    mockEmailAccountsAdmin({
      conflictByEmail: { id: "other-acc" },
    });
    await expect(
      saveEmailAccount({
        userId: "u-2",
        provider: "gmail",
        providerAccountId: "google-sub-2",
        email: "User@Example.com",
        accessToken: "at",
        refreshToken: "rt",
        expiresAt: null,
        scopes: ["openid"],
      }),
    ).rejects.toBeInstanceOf(EmailAccountAlreadyLinkedError);
  });

  it("propagates a missing encryption key as-is", async () => {
    vi.unstubAllEnvs();
    vi.stubEnv("GOOGLE_CLIENT_ID", "test-client-id");
    await expect(
      saveEmailAccount({
        userId: "u-1",
        provider: "gmail",
        providerAccountId: "google-sub",
        email: "user@example.com",
        accessToken: "at",
        refreshToken: null,
        expiresAt: null,
        scopes: ["openid"],
      }),
    ).rejects.toThrow(/EMAIL_TOKEN_ENCRYPTION_KEY is not configured/);
  });
});
