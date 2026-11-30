/**
 * updateProfileAvatar — free photo upload for the profile page
 * (avatars bucket + profiles.avatar_url, migration 20261013000000).
 *
 * Runs the REAL server action against an in-memory `profiles` store and a
 * fake `avatars` bucket. Pins:
 *   - uploads are validated by MAGIC BYTES (a .png-named text file is
 *     rejected) and by the size ceiling — the browser's mime hint is never
 *     trusted;
 *   - the object path is BUILT FROM THE SESSION USER ID: a client-supplied
 *     userId/path can never redirect the upload or the row write;
 *   - exactly ONE avatar source is stored: a photo clears the gallery id
 *     and a gallery pick clears the photo URL;
 *   - stable error codes only (no Supabase text leaks to the browser);
 *   - deploy-before-migration safety: a missing column reports
 *     `columns_pending` instead of writing to a column that does not exist.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { updateProfileAvatar } from "@/app/settings/profile/actions";
import { AVATAR_UPLOAD_MAX_BYTES } from "@/lib/profile-avatars";

type Row = Record<string, unknown>;

const USER = { id: "user-1", email: "u@example.test" };
const OTHER = { id: "user-2", email: "other@example.test" };

const PNG_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0,
]);
const JPEG_BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0]);
const WEBP_BYTES = new Uint8Array([
  0x52, 0x49, 0x46, 0x46, 0x16, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
]);

const H = vi.hoisted(() => ({
  sessionUser: { id: "user-1", email: "u@example.test" } as unknown,
  urlSupported: true,
  gallerySupported: true,
  rows: [] as Row[],
  updateLog: [] as Array<{ patch: Record<string, unknown>; ids: unknown[] }>,
  uploads: [] as Array<{ path: string; contentType: string; bytes: number }>,
  removedPaths: [] as string[],
  listedFolder: null as string | null,
  failUpload: false,
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      let patch: Record<string, unknown> | null = null;
      let ids: unknown[] = [];
      const chain: Record<string, unknown> = {
        update: (p: Record<string, unknown>) => {
          patch = p;
          return chain;
        },
        eq: (_col: string, val: unknown) => {
          ids = [val];
          return chain;
        },
        select: async () => {
          if (!patch) return { data: H.rows.map((r) => ({ id: r.id })), error: null };
          const matched = H.rows.filter((r) => r.id === ids[0]);
          matched.forEach((r) => Object.assign(r, patch));
          H.updateLog.push({ patch: { ...patch }, ids: [...ids] });
          return {
            data: matched.map((r) => ({ id: r.id })),
            error: null,
          };
        },
      };
      expect(table).toBe("profiles");
      return chain;
    },
    storage: {
      from: (bucket: string) => {
        expect(bucket).toBe("avatars");
        return {
          upload: async (path: string, bytes: ArrayBuffer, opts: { contentType: string }) => {
            if (H.failUpload) return { error: { message: "boom" } };
            H.uploads.push({
              path,
              contentType: opts.contentType,
              bytes: bytes.byteLength,
            });
            return { error: null };
          },
          getPublicUrl: (path: string) => ({
            data: { publicUrl: `https://cdn.example/storage/avatars/${path}` },
          }),
          list: async (folder: string) => {
            H.listedFolder = folder;
            // The bucket always holds the user's previous avatar object.
            return { data: [{ name: "avatar.png" }] };
          },
          remove: async (paths: string[]) => {
            H.removedPaths.push(...paths);
            return { error: null };
          },
        };
      },
    },
  }),
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: H.sessionUser } }) },
  }),
}));

vi.mock("@/lib/contact-name-support", () => ({
  hasProfileAvatarUrlColumn: async () => H.urlSupported,
  hasProfileAvatarColumn: async () => H.gallerySupported,
  hasApplicantProfileColumns: async () => true,
}));

const seedRow = (id: string, email: string): Row => ({
  id,
  full_name: id === USER.id ? "Yassine Salmi" : "Other Person",
  email,
  account_status: "active",
  avatar: "avatar-03",
  avatar_url: null,
});

const form = (fields: Record<string, string | File>): FormData => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return fd;
};

beforeEach(() => {
  H.sessionUser = USER;
  H.urlSupported = true;
  H.gallerySupported = true;
  H.rows = [seedRow(USER.id, USER.email), seedRow(OTHER.id, OTHER.email)];
  H.updateLog = [];
  H.uploads = [];
  H.removedPaths = [];
  H.listedFolder = null;
  H.failUpload = false;
});

describe("updateProfileAvatar — upload (free photo of the user's choice)", () => {
  it("stores a PNG photo: magic-byte type, session-owned path, public URL, gallery cleared", async () => {
    const res = await updateProfileAvatar(
      form({ mode: "upload", file: new File([PNG_BYTES], "me.png", { type: "image/png" }) }),
    );
    expect(res).toEqual({ ok: true });

    expect(H.uploads).toHaveLength(1);
    expect(H.uploads[0].path).toBe(`${USER.id}/avatar.png`);
    expect(H.uploads[0].contentType).toBe("image/png");

    const row = H.rows.find((r) => r.id === USER.id)!;
    expect(row.avatar_url).toBe(
      `https://cdn.example/storage/avatars/${USER.id}/avatar.png`,
    );
    expect(row.avatar).toBeNull(); // one source at a time
    expect(H.updateLog).toHaveLength(1);
    expect(H.updateLog[0].ids).toEqual([USER.id]);
  });

  it("detects jpeg and webp from the CONTENT, not the file name or mime hint", async () => {
    // A .txt-named file with JPEG content is a JPEG (content wins).
    await expect(
      updateProfileAvatar(
        form({ mode: "upload", file: new File([JPEG_BYTES], "not-an-image.txt", { type: "text/plain" }) }),
      ),
    ).resolves.toEqual({ ok: true });
    expect(H.uploads[0].path).toBe(`${USER.id}/avatar.jpg`);
    expect(H.uploads[0].contentType).toBe("image/jpeg");

    H.uploads = [];
    await updateProfileAvatar(
      form({ mode: "upload", file: new File([WEBP_BYTES], "x.bin", { type: "application/octet-stream" }) }),
    );
    expect(H.uploads[0].contentType).toBe("image/webp");
  });

  it("rejects a non-image file even with an image file name (magic bytes)", async () => {
    const text = new Uint8Array([...Buffer.from("hello world, not an image")]);
    const res = await updateProfileAvatar(
      form({ mode: "upload", file: new File([text], "evil.png", { type: "image/png" }) }),
    );
    expect(res).toEqual({ ok: false, error: "unsupported_type" });
    expect(H.uploads).toHaveLength(0);
    expect(H.updateLog).toHaveLength(0);
  });

  it("rejects files above the 2 MB ceiling WITHOUT touching storage or the database", async () => {
    const tooBig = new Uint8Array(AVATAR_UPLOAD_MAX_BYTES + 1);
    tooBig.set(PNG_BYTES, 0); // valid magic bytes, oversized
    const res = await updateProfileAvatar(
      form({ mode: "upload", file: new File([tooBig], "big.png", { type: "image/png" }) }),
    );
    expect(res).toEqual({ ok: false, error: "file_too_large" });
    expect(H.uploads).toHaveLength(0);
    expect(H.updateLog).toHaveLength(0);
  });

  it("rejects a missing file and an unauthenticated request without any write", async () => {
    expect(
      await updateProfileAvatar(form({ mode: "upload" })),
    ).toEqual({ ok: false, error: "invalid_file" });
    H.sessionUser = null;
    expect(
      await updateProfileAvatar(
        form({ mode: "upload", file: new File([PNG_BYTES], "me.png") }),
      ),
    ).toEqual({ ok: false, error: "unauthorized" });
    expect(H.uploads).toHaveLength(0);
    expect(H.updateLog).toHaveLength(0);
  });

  it("a storage failure reports the stable code `failed` (no provider text)", async () => {
    H.failUpload = true;
    const res = await updateProfileAvatar(
      form({ mode: "upload", file: new File([PNG_BYTES], "me.png") }),
    );
    expect(res).toEqual({ ok: false, error: "failed" });
    expect(H.updateLog).toHaveLength(0); // the row was never written
  });

  it("reports columns_pending while the avatar_url column is missing (no write to a missing column)", async () => {
    H.urlSupported = false;
    const res = await updateProfileAvatar(
      form({ mode: "upload", file: new File([PNG_BYTES], "me.png") }),
    );
    expect(res).toEqual({ ok: false, error: "columns_pending" });
    expect(H.uploads).toHaveLength(0);
    expect(H.updateLog).toHaveLength(0);
  });
});

describe("updateProfileAvatar — gallery pick and removal", () => {
  it("a gallery pick stores the id and clears the photo URL (one source at a time)", async () => {
    const row = H.rows.find((r) => r.id === USER.id)!;
    row.avatar_url = "https://cdn.example/storage/avatars/user-1/avatar.png";
    row.avatar = null;

    const res = await updateProfileAvatar(
      form({ mode: "gallery", avatar: "avatar-07" }),
    );
    expect(res).toEqual({ ok: true });
    expect(row.avatar).toBe("avatar-07");
    expect(row.avatar_url).toBeNull();
    expect(H.uploads).toHaveLength(0);
  });

  it("rejects a gallery identifier outside the 10-id allowlist without any write", async () => {
    for (const bad of ["avatar-00", "avatar-11", "https://evil.example/x.svg", ""]) {
      expect(
        await updateProfileAvatar(form({ mode: "gallery", avatar: bad })),
      ).toEqual({ ok: false, error: "invalid_avatar" });
    }
    expect(H.updateLog).toHaveLength(0);
  });

  it("reports columns_pending while the gallery column is missing", async () => {
    H.gallerySupported = false;
    expect(
      await updateProfileAvatar(form({ mode: "gallery", avatar: "avatar-01" })),
    ).toEqual({ ok: false, error: "columns_pending" });
    expect(H.updateLog).toHaveLength(0);
  });

  it("remove clears BOTH sources and best-effort deletes the stored object", async () => {
    const row = H.rows.find((r) => r.id === USER.id)!;
    row.avatar_url = `https://cdn.example/storage/avatars/${USER.id}/avatar.png`;
    const res = await updateProfileAvatar(form({ mode: "remove" }));
    expect(res).toEqual({ ok: true });
    expect(row.avatar).toBeNull();
    expect(row.avatar_url).toBeNull();
    expect(H.listedFolder).toBe(USER.id);
    expect(H.removedPaths).toEqual([`${USER.id}/avatar.png`]);
  });

  it("the object path always comes from the SESSION user id, never from the form", async () => {
    const fd = form({
      mode: "upload",
      file: new File([PNG_BYTES], "me.png"),
      // Must be ignored entirely:
      userId: OTHER.id,
      path: `${OTHER.id}/stolen.png`,
    });
    await expect(updateProfileAvatar(fd)).resolves.toEqual({ ok: true });
    expect(H.uploads[0].path).toBe(`${USER.id}/avatar.png`);
    expect(H.updateLog[0].ids).toEqual([USER.id]);
    const other = H.rows.find((r) => r.id === OTHER.id)!;
    expect(other.avatar_url).toBeNull();
  });
});
