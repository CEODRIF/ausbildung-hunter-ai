"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { updateProfileIdentity } from "@/app/settings/profile/actions";
import { Icon } from "@/components/icon";
import { useI18n } from "@/lib/i18n";
import {
  DISPLAY_NAME_MAX_LENGTH,
  validateDisplayName,
} from "@/lib/profile-avatars";

/**
 * Inline display-name editor — the pencil affordance that lives NEXT TO the
 * profile name in the hero identity card (replaces the old standalone
 * "edit profile" form section).
 *
 *  - Reads the PERSISTED name; the working copy only reaches the database on
 *    a successful server action, then `router.refresh()` re-renders the
 *    server page from the new truth (no client-side name spoofing).
 *  - The server re-validates with the SAME validateDisplayName rules; the
 *    client check only prevents a known-bad round trip.
 *  - Double submission is blocked by an in-flight ref AND useTransition.
 *  - Only the display name is sent (`avatar: ""` = keep the current avatar),
 *    so the avatar is never touched by a name save.
 */
export function ProfileNameEditor({ initialName }: { initialName: string }) {
  const { t } = useI18n();
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(initialName);
  const [status, setStatus] = useState<
    | { kind: "success" }
    | {
        kind: "error";
        code: "invalid_name" | "invalid_avatar" | "unauthorized" | "failed";
      }
    | null
  >(null);
  const [isPending, startTransition] = useTransition();
  const inFlight = useRef(false);

  const trimmed = name.trim();
  const nameTooLong = trimmed.length > DISPLAY_NAME_MAX_LENGTH;
  const invalid = !validateDisplayName(name).ok;

  const save = () => {
    if (inFlight.current || isPending) return;
    const check = validateDisplayName(name);
    if (!check.ok) {
      setStatus({ kind: "error", code: "invalid_name" });
      return;
    }
    inFlight.current = true;
    setStatus(null);
    startTransition(async () => {
      try {
        const fd = new FormData();
        fd.set("fullName", check.value);
        fd.set("avatar", ""); // keep the current avatar untouched
        const result = await updateProfileIdentity(fd);
        if (result.ok) {
          setEditing(false);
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

  if (!editing) {
    return (
      <span className="inline-flex items-center gap-2">
        <button
          type="button"
          onClick={() => {
            setName(initialName);
            setStatus(null);
            setEditing(true);
          }}
          aria-label={t("profile.page.edit.name")}
          title={t("profile.page.edit.name")}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-line-strong bg-surface text-muted transition-colors hover:border-accent/50 hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
        >
          <Icon name="edit" size={14} />
        </button>
      </span>
    );
  }

  return (
    <span className="flex w-full flex-col items-center gap-2">
      <span className="flex w-full max-w-sm items-center gap-2">
        <input
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            setStatus(null);
          }}
          maxLength={DISPLAY_NAME_MAX_LENGTH + 10}
          aria-invalid={nameTooLong || invalid}
          aria-label={t("profile.page.edit.displayName")}
          className="h-10 w-full min-w-0 rounded-xl border border-line-strong bg-surface px-3 text-center text-sm font-bold text-ink outline-none transition-colors focus:border-accent focus-visible:ring-2 focus-visible:ring-accent/60"
          placeholder={t("profile.page.edit.displayNamePlaceholder")}
        />
        <button
          type="button"
          onClick={save}
          disabled={isPending || invalid || !trimmed}
          aria-label={t("profile.page.edit.save")}
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent text-white transition-colors hover:bg-accent-deep focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isPending ? (
            <span
              aria-hidden="true"
              className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white"
            />
          ) : (
            <Icon name="check" size={16} />
          )}
        </button>
        <button
          type="button"
          onClick={() => {
            setEditing(false);
            setName(initialName);
            setStatus(null);
          }}
          disabled={isPending}
          aria-label={t("profile.page.edit.cancel")}
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-line-strong bg-surface text-muted transition-colors hover:bg-surface-2 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70 disabled:cursor-not-allowed disabled:opacity-60"
        >
          <Icon name="x" size={16} />
        </button>
      </span>
      {status?.kind === "success" && (
        <span
          role="status"
          className="flex items-center gap-1.5 text-xs font-semibold text-success"
        >
          <Icon name="check" size={12} />
          {t("profile.page.edit.success")}
        </span>
      )}
      {status?.kind === "error" && (
        <span
          role="alert"
          className="flex items-center gap-1.5 text-xs font-semibold text-danger"
        >
          <Icon name="x" size={12} />
          {status.code === "invalid_name"
            ? t("profile.page.edit.invalidName")
            : t("profile.page.edit.error")}
        </span>
      )}
    </span>
  );
}
