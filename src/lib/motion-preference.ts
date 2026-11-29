/**
 * Shared play/pause state for the landing-hero background animation.
 *
 * The header toggle (site-header.tsx) writes here, the 3D flight scene
 * (hero-flight.tsx) reads it — the two components are siblings on the page,
 * so a tiny external store avoids prop-drilling through the server-rendered
 * page and survives without any React context.
 *
 * The choice persists to localStorage, so a visitor on an old machine keeps
 * the animation off on the next visit. SSR-safe: every access to storage is
 * guarded, and the server-side default is "playing" (the current behaviour).
 */

const STORAGE_KEY = "ah-hero-motion";

type Listener = (paused: boolean) => void;

let paused = false;
let hydrated = false;
const listeners = new Set<Listener>();

function readStored(): boolean {
  try {
    return window.localStorage.getItem(STORAGE_KEY) === "paused";
  } catch {
    return false; // storage unavailable (private mode, SSR) — keep default
  }
}

function hydrate(): void {
  if (hydrated || typeof window === "undefined") return;
  hydrated = true;
  paused = readStored();
}

/** Current state. Safe to call from render — never touches storage pre-hydration. */
export function isMotionPaused(): boolean {
  hydrate();
  return paused;
}

export function setMotionPaused(next: boolean): void {
  hydrate();
  if (next === paused) return;
  paused = next;
  try {
    window.localStorage.setItem(STORAGE_KEY, next ? "paused" : "playing");
  } catch {
    /* persistence is best-effort — the toggle still works for this visit */
  }
  listeners.forEach((listener) => listener(paused));
}

/** Subscribe to changes. Returns an unsubscribe function. */
export function subscribeMotionPreference(listener: Listener): () => void {
  hydrate();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
