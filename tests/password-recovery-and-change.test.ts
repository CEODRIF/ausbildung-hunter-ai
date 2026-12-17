import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const {
  mockCreateServerClient,
  mockCreateClient,
  mockCreateRecoveryEmailClient,
  mockCheckRateLimit,
  mockExchangeCodeForSession,
  mockVerifyOtp,
  mockSetSession,
  mockGetUser,
  mockSignInWithPassword,
  mockUpdateUser,
  mockResetPasswordForEmail,
} = vi.hoisted(() => ({
  mockCreateServerClient: vi.fn(),
  mockCreateClient: vi.fn(),
  mockCreateRecoveryEmailClient: vi.fn(),
  mockCheckRateLimit: vi.fn(),
  mockExchangeCodeForSession: vi.fn(),
  mockVerifyOtp: vi.fn(),
  mockSetSession: vi.fn(),
  mockGetUser: vi.fn(),
  mockSignInWithPassword: vi.fn(),
  mockUpdateUser: vi.fn(),
  mockResetPasswordForEmail: vi.fn(),
}));

vi.mock("@supabase/ssr", () => ({
  createServerClient: mockCreateServerClient,
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: mockCreateClient,
}));

vi.mock("@/lib/supabase/recovery", () => ({
  createRecoveryEmailClient: mockCreateRecoveryEmailClient,
}));

vi.mock("@/lib/supabase/config", () => ({
  getSupabaseEnv: () => ({
    supabaseUrl: "https://example.supabase.co",
    supabaseAnonKey: "anon-key",
  }),
}));

vi.mock("@/lib/rate-limit", () => ({
  AUTH_RATE_LIMIT_MESSAGE:
    "Too many attempts from this device. Please wait a few minutes and try again.",
  checkRateLimit: mockCheckRateLimit,
  clientIpKey: vi.fn(async () => null),
}));

import {
  getPasswordResetCallbackUrl,
  scorePasswordStrength,
} from "@/lib/auth-recovery";
import {
  GET as recoveryGET,
  POST as recoveryPOST,
} from "@/app/api/auth/recovery/route";
import {
  changeAccountPassword,
  sendProfilePasswordResetEmail,
} from "@/app/settings/profile/actions";
import { updatePassword } from "@/app/reset-password/actions";

describe("auth-recovery helpers", () => {
  const originalAppUrl = process.env.APP_URL;
  const originalPublicAppUrl = process.env.NEXT_PUBLIC_APP_URL;

  afterEach(() => {
    if (originalAppUrl === undefined) delete process.env.APP_URL;
    else process.env.APP_URL = originalAppUrl;
    if (originalPublicAppUrl === undefined)
      delete process.env.NEXT_PUBLIC_APP_URL;
    else process.env.NEXT_PUBLIC_APP_URL = originalPublicAppUrl;
  });

  it("points password reset redirects to /reset-password for cross-device implicit recovery", () => {
    process.env.APP_URL = "https://ausbildungsweg.net/";
    expect(getPasswordResetCallbackUrl()).toBe(
      "https://ausbildungsweg.net/reset-password",
    );
  });

  it("scores password strength progressively from 0 to 4", () => {
    expect(scorePasswordStrength("").score).toBe(0);
    expect(scorePasswordStrength("abc").score).toBe(1);
    expect(scorePasswordStrength("abcdefgh").score).toBe(1);
    expect(scorePasswordStrength("abcdef12").score).toBe(2);
    expect(scorePasswordStrength("Abcdef12").score).toBe(3);
    expect(scorePasswordStrength("Abcdef12!xyz").score).toBe(4);
  });
});

describe("/api/auth/recovery (GET + POST)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetUser.mockResolvedValue({
      data: { user: { id: "user-1", email: "user@example.com" } },
      error: null,
    });
    mockExchangeCodeForSession.mockResolvedValue({ error: null });
    mockVerifyOtp.mockResolvedValue({ error: null });
    mockSetSession.mockResolvedValue({ error: null });

    mockCreateServerClient.mockImplementation(
      (
        _url: string,
        _key: string,
        opts: {
          cookies: {
            setAll: (
              list: Array<{ name: string; value: string; options?: object }>,
            ) => void;
          };
        },
      ) => ({
        auth: {
          exchangeCodeForSession: async (...args: unknown[]) => {
            const res = await mockExchangeCodeForSession(...args);
            if (!res.error) {
              opts.cookies.setAll([
                {
                  name: "sb-access-token",
                  value: "session-cookie-val",
                  options: { httpOnly: true, path: "/" },
                },
              ]);
            }
            return res;
          },
          verifyOtp: async (...args: unknown[]) => {
            const res = await mockVerifyOtp(...args);
            if (!res.error) {
              opts.cookies.setAll([
                {
                  name: "sb-access-token",
                  value: "otp-cookie-val",
                  options: { httpOnly: true, path: "/" },
                },
              ]);
            }
            return res;
          },
          setSession: async (...args: unknown[]) => {
            const res = await mockSetSession(...args);
            if (!res.error) {
              opts.cookies.setAll([
                {
                  name: "sb-access-token",
                  value: "implicit-cookie-val",
                  options: { httpOnly: true, path: "/" },
                },
              ]);
            }
            return res;
          },
          getUser: mockGetUser,
        },
      }),
    );
  });

  it("exchanges PKCE code, attaches session cookies, and redirects to /reset-password?ready=1", async () => {
    const req = new NextRequest(
      "https://ausbildungsweg.net/api/auth/recovery?code=pkce-code-123&sb_flow_id=flow-1",
    );
    const res = await recoveryGET(req);

    expect(mockExchangeCodeForSession).toHaveBeenCalledWith("pkce-code-123", {
      flowId: "flow-1",
    });
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe(
      "https://ausbildungsweg.net/reset-password?ready=1",
    );
    expect(res.cookies.get("sb-access-token")?.value).toBe(
      "session-cookie-val",
    );
  });

  it("verifies OTP token_hash recovery links and attaches session cookies", async () => {
    const req = new NextRequest(
      "https://ausbildungsweg.net/api/auth/recovery?token_hash=hash-abc&type=recovery",
    );
    const res = await recoveryGET(req);

    expect(mockVerifyOtp).toHaveBeenCalledWith({
      token_hash: "hash-abc",
      type: "recovery",
    });
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe(
      "https://ausbildungsweg.net/reset-password?ready=1",
    );
    expect(res.cookies.get("sb-access-token")?.value).toBe("otp-cookie-val");
  });

  it("redirects to /reset-password?expired=1 when parameters are missing or invalid", async () => {
    const req = new NextRequest("https://ausbildungsweg.net/api/auth/recovery");
    const res = await recoveryGET(req);

    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe(
      "https://ausbildungsweg.net/reset-password?expired=1",
    );
    expect(mockExchangeCodeForSession).not.toHaveBeenCalled();
  });

  it("redirects to /reset-password?expired=1 when exchangeCodeForSession fails", async () => {
    mockExchangeCodeForSession.mockResolvedValueOnce({
      error: { message: "PKCE code verifier not found" },
    });
    const req = new NextRequest(
      "https://ausbildungsweg.net/api/auth/recovery?code=expired-code",
    );
    const res = await recoveryGET(req);

    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe(
      "https://ausbildungsweg.net/reset-password?expired=1",
    );
    expect(res.cookies.get("sb-access-token")).toBeUndefined();
  });

  it("POST exchanges cross-device implicit recovery tokens into server session cookies", async () => {
    const req = new NextRequest("https://ausbildungsweg.net/api/auth/recovery", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        accessToken: "at-valid-123",
        refreshToken: "rt-valid-456",
      }),
    });
    const res = await recoveryPOST(req);

    expect(mockSetSession).toHaveBeenCalledWith({
      access_token: "at-valid-123",
      refresh_token: "rt-valid-456",
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, email: "user@example.com" });
    expect(res.cookies.get("sb-access-token")?.value).toBe(
      "implicit-cookie-val",
    );
  });

  it("POST rejects missing or invalid implicit tokens without setting cookies", async () => {
    const badReq = new NextRequest(
      "https://ausbildungsweg.net/api/auth/recovery",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ accessToken: "" }),
      },
    );
    const badRes = await recoveryPOST(badReq);
    expect(badRes.status).toBe(400);

    mockSetSession.mockResolvedValueOnce({
      error: { message: "Invalid Refresh Token" },
    });
    const expiredReq = new NextRequest(
      "https://ausbildungsweg.net/api/auth/recovery",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          accessToken: "expired-at",
          refreshToken: "expired-rt",
        }),
      },
    );
    const expiredRes = await recoveryPOST(expiredReq);
    expect(expiredRes.status).toBe(401);
    expect(expiredRes.cookies.get("sb-access-token")).toBeUndefined();
  });
});

describe("profile password actions & reset-password action", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCheckRateLimit.mockResolvedValue({ allowed: true });
    mockGetUser.mockResolvedValue({
      data: { user: { id: "user-1", email: "user@example.com" } },
      error: null,
    });
    mockSignInWithPassword.mockResolvedValue({ error: null });
    mockUpdateUser.mockResolvedValue({ error: null });
    mockResetPasswordForEmail.mockResolvedValue({ error: null });
    mockCreateClient.mockResolvedValue({
      auth: {
        getUser: mockGetUser,
        signInWithPassword: mockSignInWithPassword,
        updateUser: mockUpdateUser,
        resetPasswordForEmail: mockResetPasswordForEmail,
      },
    });
    mockCreateRecoveryEmailClient.mockReturnValue({
      auth: {
        resetPasswordForEmail: mockResetPasswordForEmail,
      },
    });
  });

  it("rejects unauthenticated password changes", async () => {
    mockGetUser.mockResolvedValueOnce({ data: { user: null }, error: null });
    const fd = new FormData();
    fd.set("currentPassword", "OldPass123!");
    fd.set("newPassword", "NewPass123!");
    fd.set("confirmPassword", "NewPass123!");

    expect(await changeAccountPassword(fd)).toEqual({
      ok: false,
      error: "unauthorized",
    });
  });

  it("validates short, mismatched, and identical passwords before calling Supabase", async () => {
    const shortFd = new FormData();
    shortFd.set("currentPassword", "OldPass123!");
    shortFd.set("newPassword", "short");
    shortFd.set("confirmPassword", "short");
    expect(await changeAccountPassword(shortFd)).toEqual({
      ok: false,
      error: "too_short",
    });

    const mismatchFd = new FormData();
    mismatchFd.set("currentPassword", "OldPass123!");
    mismatchFd.set("newPassword", "NewPass123!");
    mismatchFd.set("confirmPassword", "OtherPass123!");
    expect(await changeAccountPassword(mismatchFd)).toEqual({
      ok: false,
      error: "mismatch",
    });

    const sameFd = new FormData();
    sameFd.set("currentPassword", "OldPass123!");
    sameFd.set("newPassword", "OldPass123!");
    sameFd.set("confirmPassword", "OldPass123!");
    expect(await changeAccountPassword(sameFd)).toEqual({
      ok: false,
      error: "same_password",
    });
    expect(mockSignInWithPassword).not.toHaveBeenCalled();
  });

  it("rejects wrong current password without updating", async () => {
    mockSignInWithPassword.mockResolvedValueOnce({
      error: { message: "Invalid login credentials" },
    });
    const fd = new FormData();
    fd.set("currentPassword", "WrongPass!");
    fd.set("newPassword", "NewStrongPass1!");
    fd.set("confirmPassword", "NewStrongPass1!");

    expect(await changeAccountPassword(fd)).toEqual({
      ok: false,
      error: "invalid_current",
    });
    expect(mockUpdateUser).not.toHaveBeenCalled();
  });

  it("verifies current password and updates password cleanly", async () => {
    const fd = new FormData();
    fd.set("currentPassword", "OldPass123!");
    fd.set("newPassword", "NewStrongPass1!");
    fd.set("confirmPassword", "NewStrongPass1!");

    expect(await changeAccountPassword(fd)).toEqual({ ok: true });
    expect(mockSignInWithPassword).toHaveBeenCalledWith({
      email: "user@example.com",
      password: "OldPass123!",
    });
    expect(mockUpdateUser).toHaveBeenCalledWith({
      password: "NewStrongPass1!",
    });
  });

  it("sends a cross-device recovery link from profile settings to the user's own email", async () => {
    expect(await sendProfilePasswordResetEmail()).toEqual({ ok: true });
    expect(mockCreateRecoveryEmailClient).toHaveBeenCalledTimes(1);
    expect(mockResetPasswordForEmail).toHaveBeenCalledWith(
      "user@example.com",
      expect.objectContaining({
        redirectTo: expect.stringMatching(/\/reset-password$/),
      }),
    );
  });

  it("maps same-password error cleanly in updatePassword action", async () => {
    mockUpdateUser.mockResolvedValueOnce({
      error: {
        message: "New password should be different from the old password.",
      },
    });
    const fd = new FormData();
    fd.set("password", "NewStrongPass1!");
    fd.set("confirmPassword", "NewStrongPass1!");

    const res = await updatePassword({}, fd);
    expect(res).toEqual({
      error:
        "Choose a new password that is different from your current password.",
    });
  });
});
