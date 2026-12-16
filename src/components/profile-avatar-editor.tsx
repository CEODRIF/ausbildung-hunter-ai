"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { updateProfileAvatar } from "@/app/settings/profile/actions";
import { Icon } from "@/components/icon";
import { UserAvatar } from "@/components/user-avatar";
import { useI18n } from "@/lib/i18n";
import {
  AVATAR_UPLOAD_MAX_BYTES,
  PROFILE_AVATAR_IDS,
  avatarAssetPath,
  type ProfileAvatarId,
} from "@/lib/profile-avatars";

type AvatarStatus =
  | { kind: "success" }
  | {
      kind: "error";
      code:
        | "invalid_file"
        | "unsupported_type"
        | "file_too_large"
        | "invalid_avatar"
        | "columns_pending"
        | "unauthorized"
        | "failed";
    }
  | null;

/**
 * Avatar editor — the image affordance that lives ON the hero avatar (the
 * camera badge) and opens a small panel with THREE ways to change the
 * picture: upload your own photo (jpeg/png/webp, ≤ 2 MB), pick one of the
 * 10 bundled gallery avatars, or remove the picture entirely (back to the
 * initials fallback).
 *
 *  - The displayed avatar stays SERVER-rendered (UserAvatar in the page);
 *    after a successful save we call router.refresh() so the new truth
 *    comes from the database — no client-side identity spoofing.
 *  - Uploads are validated twice: client-side (type + size, to spare a
 *    round trip) and server-side by MAGIC BYTES (the browser hint is never
 *    trusted). The object path is built from the session user id only.
 *  - Double submission is blocked by an in-flight ref AND useTransition.
 *  - Both affordances are gated on the SAME migration probes the page
 *    already uses (hasProfileAvatarUrlColumn / hasProfileAvatarColumn).
 */
export function ProfileAvatarEditor({
  avatar,
  avatarUrl,
  fullName,
  galleryEnabled,
  uploadEnabled,
}: {
  avatar: ProfileAvatarId | null;
  avatarUrl: string | null;
  fullName: string;
  galleryEnabled: boolean;
  uploadEnabled: boolean;
}) {
  const { t } = useI18n();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<AvatarStatus>(null);
  const [isPending, startTransition] = useTransition();
  const inFlight = useRef(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const hasPhoto = typeof avatarUrl === "string" && avatarUrl.trim().length > 0;
  const editorAvailable = uploadEnabled || galleryEnabled;

  const run = (build: (fd: FormData) => void) => {
    if (inFlight.current || isPending) return;
    inFlight.current = true;
    setStatus(null);
    startTransition(async () => {
      try {
        const fd = new FormData();
        build(fd);
        const result = await updateProfileAvatar(fd);
        if (result.ok) {
          setOpen(false);
          setStatus({ kind: "success" });
          router.refresh();
        } else {
          setStatus({ kind: "error", code: result.error });
        }
      } catch {
        setStatus({ kind: "error", code: "failed" });
      } finally {
        inFlight.current = false;
      }
    });
  };

  const onFilePicked = (file: File | null | undefined) => {
    if (!file) return;
    if (file.size > AVATAR_UPLOAD_MAX_BYTES) {
      setStatus({ kind: "error", code: "file_too_large" });
      return;
    }
    run((fd) => {
      fd.set("mode", "upload");
      fd.append("file", file);
    });
  };

  return (
    <>
      {/* camera badge — overlays the hero avatar (the page wraps it) */}
      {editorAvailable && (
        <button
          type="button"
          onClick={() => {
            setOpen((v) => !v);
            setStatus(null);
          }}
          aria-label={t("profile.page.edit.changePhoto")}
          aria-expanded={open}
          className="absolute -bottom-1 -end-1 z-10 flex h-9 w-9 items-center justify-center rounded-full bg-accent text-white shadow-[var(--shadow-card)] ring-[3px] ring-[var(--surface)] transition-colors hover:bg-accent-deep focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
        >
          <Icon name="image" size={15} />
        </button>
      )}

      {open && (
        <div
          role="dialog"
          aria-label={t("profile.page.edit.changePhoto")}
          className="relative z-10 mt-4 w-full max-w-md rounded-3xl border border-line-strong bg-surface p-4 shadow-[var(--shadow-float)]"
        >
          {/* current picture preview */}
          <div className="mb-3 flex items-center gap-3">
            <UserAvatar
              avatar={galleryEnabled ? avatar : null}
              avatarUrl={uploadEnabled ? avatarUrl : null}
              fullName={fullName}
              className="h-12 w-12 bg-surface-2 ring-2 ring-[var(--background)]"
              imgClassName="h-full w-full object-cover"
              initialsClassName="text-sm font-extrabold text-accent"
              label={fullName}
            />
            <p className="min-w-0 flex-1 truncate text-xs text-muted">
              {t("profile.page.edit.previewHint")}
            </p>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label={t("profile.page.edit.cancel")}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-faint transition-colors hover:bg-surface-2 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
            >
              <Icon name="x" size={14} />
            </button>
          </div>

          {/* upload your own photo */}
          {uploadEnabled && (
            <div className="mb-3">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="sr-only"
                aria-label={t("profile.page.edit.uploadPhoto")}
                onChange={(e) => {
                  onFilePicked(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
              <button
                type="button"
                disabled={isPending}
                onClick={() => fileInputRef.current?.click()}
                className="flex h-11 w-full items-center justify-center gap-2 rounded-2xl bg-accent px-4 text-sm font-bold text-white transition-colors hover:bg-accent-deep focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isPending ? (
                  <span
                    aria-hidden="true"
                    className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white"
                  />
                ) : (
                  <Icon name="upload" size={16} />
                )}
                {t("profile.page.edit.uploadPhoto")}
              </button>
              <p className="mt-1.5 text-center text-[11px] text-faint">
                {t("profile.page.edit.uploadHint")}
              </p>
            </div>
          )}

          {/* bundled gallery */}
          {galleryEnabled && (
            <div className="mb-3">
              <p className="mb-2 text-[11px] font-bold uppercase tracking-[0.08em] text-faint">
                {t("profile.page.edit.chooseAvatar")}
              </p>
              <div className="grid grid-cols-5 gap-2.5">
                {PROFILE_AVATAR_IDS.map((id) => {
                  const selected = avatar === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      aria-pressed={selected}
                      aria-label={t(`profile.page.edit.avatars.${id}`)}
                      title={t(`profile.page.edit.avatars.${id}`)}
                      disabled={isPending}
                      onClick={() =>
                        run((fd) => {
                          fd.set("mode", "gallery");
                          fd.set("avatar", id);
                        })
                      }
                      className={`group relative mx-auto flex h-12 w-12 items-center justify-center rounded-full p-0.5 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70 disabled:opacity-60 sm:h-13 sm:w-13 ${
                        selected
                          ? "ring-2 ring-accent ring-offset-2 ring-offset-[var(--surface)]"
                          : "ring-1 ring-line-strong hover:ring-2 hover:ring-accent/60"
                      }`}
                    >
                      <span className="h-full w-full overflow-hidden rounded-full bg-surface-2">
                        {/* eslint-disable-next-line @next/next/no-img-element -- bundled local 512×512 photorealistic WebP */}
                        <img
                          src={avatarAssetPath(id)}
                          width={512}
                          height={512}
                          alt=""
                          className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-110"
                        />
                      </span>
                      {selected && (
                        <span
                          aria-hidden="true"
                          className="absolute -end-1 -top-1 flex h-5 w-5 items-center justify-center rounded-full bg-accent text-white shadow-sm ring-2 ring-[var(--surface)]"
                        >
                          <Icon name="check" size={11} />
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* remove the picture */}
          {(hasPhoto || (galleryEnabled && avatar !== null)) && (
            <button
              type="button"
              disabled={isPending}
              onClick={() =>
                run((fd) => {
                  fd.set("mode", "remove");
                })
              }
              className="flex h-10 w-full items-center justify-center gap-2 rounded-2xl border border-line-strong bg-surface text-sm font-bold text-danger transition-colors hover:bg-danger-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <Icon name="trash" size={15} />
              {t("profile.page.edit.removePhoto")}
            </button>
          )}

          {/* status feedback */}
          {status?.kind === "success" && (
            <p
              role="status"
              className="mt-3 flex items-center gap-2 rounded-xl bg-success-soft px-3 py-2.5 text-sm font-semibold text-success"
            >
              <Icon name="check" size={14} />
              {t("profile.page.edit.success")}
            </p>
          )}
          {status?.kind === "error" && (
            <p
              role="alert"
              className="mt-3 flex items-center gap-2 rounded-xl bg-danger-soft px-3 py-2.5 text-sm font-semibold text-danger"
            >
              <Icon name="x" size={14} />
              {status.code === "file_too_large"
                ? t("profile.page.edit.fileTooLarge")
                : status.code === "unsupported_type" ||
                    status.code === "invalid_file"
                  ? t("profile.page.edit.unsupportedType")
                  : status.code === "invalid_avatar"
                    ? t("profile.page.edit.invalidAvatar")
                    : t("profile.page.edit.error")}
            </p>
          )}
        </div>
      )}
    </>
  );
}
