import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  createEmptyManualProfile,
  normalizeManualProfile,
} from "@/lib/auto-bewerb/manual-profile";

const { mockFrom } = vi.hoisted(() => ({
  mockFrom: vi.fn(),
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({ from: mockFrom }),
}));

import { getAutoBewerbProfile } from "@/lib/auto-bewerb/engine";

function makeProfile(name: string) {
  const p = createEmptyManualProfile();
  p.candidate.full_name = name;
  return normalizeManualProfile(p);
}

function mockProfileTables(opts: {
  autoRow: Record<string, unknown> | null;
  scannerRow: Record<string, unknown> | null;
}) {
  mockFrom.mockImplementation((table: string) => {
    if (table === "auto_bewerb_profiles") {
      return {
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({ data: opts.autoRow, error: null }),
          }),
        }),
      };
    }
    if (table === "candidate_profiles") {
      return {
        select: () => ({
          eq: () => ({
            order: () => ({
              limit: () => ({
                maybeSingle: async () => ({ data: opts.scannerRow, error: null }),
              }),
            }),
          }),
        }),
      };
    }
    throw new Error(`Unexpected table: ${table}`);
  });
}

beforeEach(() => {
  mockFrom.mockReset();
});

describe("getAutoBewerbProfile — Bewerbung Scanner auto-sync", () => {
  it("loads automatically from candidate_profiles when auto_bewerb_profiles is empty", async () => {
    mockProfileTables({
      autoRow: null,
      scannerRow: {
        id: "cp-1",
        profile_json: makeProfile("Amina Scanner"),
        created_at: "2026-12-18T10:00:00.000Z",
        updated_at: "2026-12-18T10:05:00.000Z",
      },
    });

    const row = await getAutoBewerbProfile("user-1");
    expect(row).not.toBeNull();
    expect(row?.extracted?.candidate.full_name).toBe("Amina Scanner");
    expect(row?.cv_file_name).toBe("bewerbung-scanner");
    expect(row?.analyzed_at).toBe("2026-12-18T10:05:00.000Z");
  });

  it("prefers the newer candidate_profiles record over an older auto_bewerb_profiles row", async () => {
    mockProfileTables({
      autoRow: {
        id: "ab-1",
        user_id: "user-1",
        cv_file_name: "manual-profile",
        cv_mime_type: "application/x-manual-profile",
        cv_size_bytes: 0,
        cv_storage_path: "",
        cv_hash: "old",
        extracted: makeProfile("Old Auto Name"),
        analyzed_at: "2026-12-17T10:00:00.000Z",
        created_at: "2026-12-17T10:00:00.000Z",
        updated_at: "2026-12-17T10:00:00.000Z",
      },
      scannerRow: {
        id: "cp-2",
        profile_json: makeProfile("Fresh Scanner Name"),
        created_at: "2026-12-18T12:00:00.000Z",
        updated_at: "2026-12-18T12:30:00.000Z",
      },
    });

    const row = await getAutoBewerbProfile("user-1");
    expect(row?.extracted?.candidate.full_name).toBe("Fresh Scanner Name");
  });

  it("keeps existing auto_bewerb_profiles data when no scanner profile exists", async () => {
    mockProfileTables({
      autoRow: {
        id: "ab-1",
        user_id: "user-1",
        cv_file_name: "manual-profile",
        cv_mime_type: "application/x-manual-profile",
        cv_size_bytes: 0,
        cv_storage_path: "",
        cv_hash: "legacy",
        extracted: makeProfile("Existing User"),
        analyzed_at: "2026-12-17T10:00:00.000Z",
        created_at: "2026-12-17T10:00:00.000Z",
        updated_at: "2026-12-17T10:00:00.000Z",
      },
      scannerRow: null,
    });

    const row = await getAutoBewerbProfile("user-1");
    expect(row?.extracted?.candidate.full_name).toBe("Existing User");
  });

  it("returns null when neither table has a profile", async () => {
    mockProfileTables({ autoRow: null, scannerRow: null });
    const row = await getAutoBewerbProfile("user-1");
    expect(row).toBeNull();
  });
});
