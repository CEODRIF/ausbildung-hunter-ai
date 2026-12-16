"use client";

/**
 * Photorealistic Blender 3D Landing Hero:
 * An AusbildungsWeg Boeing 777-200ER descending and touching down at a German
 * international airport (Frankfurt · Deutschland, Runway 07R) — rendered in
 * Blender 4.0 as two frame-locked cinema passes:
 *   - Light Mode (Day): vivid cobalt-blue sky, white cumulus clouds, glowing sun,
 *     sunlit German airport & runway touchdown with tire smoke.
 *   - Dark Mode (Night): velvety starry night sky, textured glowing 3D moon,
 *     glowing cabin windows, landing headlights, PAPI & runway lights, and lit
 *     German terminal.
 *
 * Performance & universal device compatibility (weak phones → high-end desktops):
 *   - Hardware-decoded H.264 MP4 replaces heavy real-time WebGL (~1% CPU/GPU),
 *     paired with crisp 1920×1080 WebP posters for instant zero-flash paint.
 *   - Adaptive quality tier: serves HD (1280×720) to capable desktops and
 *     lightweight SD (854×480) to mobile, low-RAM (<=2 GB), low-core, or
 *     Save-Data devices.
 *   - Only the active theme video loads initially; the alternate theme loads
 *     on demand when toggled and seeks to the exact same `currentTime` so the
 *     aircraft continues landing seamlessly through a 2000 ms twilight
 *     sunset/sunrise transition animation.
 *   - Respects `prefers-reduced-motion` (static Full HD poster), manual header
 *     play/pause (`src/lib/motion-preference.ts`), hidden tabs (`visibilitychange`),
 *     and off-screen scrolling (`IntersectionObserver`).
 */
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { isMotionPaused, subscribeMotionPreference } from "@/lib/motion-preference";
import { HeroFallbackSky } from "./sky";

type QualityTier = "hd" | "sd";
type ThemeMode = "day" | "night";
type TransitionKind = "idle" | "to-night" | "to-day";

interface NavigatorExtras extends Navigator {
  deviceMemory?: number;
  connection?: {
    saveData?: boolean;
    effectiveType?: string;
  };
}

const TRANSITION_MS = 2000;

export const FLIGHT_MEDIA = {
  day: {
    hd: "/flight/landing-day-hd.mp4",
    sd: "/flight/landing-day-sd.mp4",
    poster: "/flight/landing-day-poster.webp",
  },
  night: {
    hd: "/flight/landing-night-hd.mp4",
    sd: "/flight/landing-night-sd.mp4",
    poster: "/flight/landing-night-poster.webp",
  },
} as const;

function readDomTheme(): ThemeMode {
  if (typeof document === "undefined") return "day";
  return document.documentElement.classList.contains("dark") ? "night" : "day";
}

function subscribeDomTheme(callback: () => void): () => void {
  if (typeof document === "undefined" || typeof MutationObserver === "undefined") {
    return () => {};
  }
  const observer = new MutationObserver(callback);
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["class"],
  });
  return () => observer.disconnect();
}

function detectQualityTier(): QualityTier {
  if (typeof window === "undefined") return "hd";
  const nav = navigator as NavigatorExtras;
  const saveData = Boolean(nav.connection?.saveData);
  const eff = nav.connection?.effectiveType;
  const slowNet = eff === "slow-2g" || eff === "2g" || eff === "3g";
  const lowRam = typeof nav.deviceMemory === "number" && nav.deviceMemory <= 2;
  const lowCpu = typeof nav.hardwareConcurrency === "number" && nav.hardwareConcurrency <= 4;
  const narrowScreen = window.innerWidth <= 768;
  return saveData || slowNet || lowRam || lowCpu || narrowScreen ? "sd" : "hd";
}

function subscribeResize(callback: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  window.addEventListener("resize", callback, { passive: true });
  return () => window.removeEventListener("resize", callback);
}

function readReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function subscribeReducedMotion(callback: () => void): () => void {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return () => {};
  const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
  mq.addEventListener?.("change", callback);
  return () => mq.removeEventListener?.("change", callback);
}

function subscribeHydrated(): () => void {
  return () => {};
}

function safePlay(video: HTMLVideoElement | null): void {
  if (!video) return;
  const promise = video.play();
  if (promise && typeof promise.catch === "function") {
    promise.catch(() => {
      /* Autoplay policy or background-tab pause — poster stays crisp underneath. */
    });
  }
}

export function HeroFlight() {
  const wrapRef = useRef<HTMLDivElement>(null);
  const dayVideoRef = useRef<HTMLVideoElement>(null);
  const nightVideoRef = useRef<HTMLVideoElement>(null);

  const hydrated = useSyncExternalStore(subscribeHydrated, () => true, () => false);
  const mode = useSyncExternalStore<ThemeMode>(subscribeDomTheme, readDomTheme, () => "day");
  const tier = useSyncExternalStore<QualityTier>(subscribeResize, detectQualityTier, () => "hd");
  const reducedMotion = useSyncExternalStore(subscribeReducedMotion, readReducedMotion, () => false);
  const motionPaused = useSyncExternalStore(
    (cb) => subscribeMotionPreference(() => cb()),
    isMotionPaused,
    () => false,
  );

  // Lazy-mount each theme video only once it has been needed (saves 50% initial bandwidth)
  const [activatedModes, setActivatedModes] = useState<{ day: boolean; night: boolean }>({
    day: false,
    night: false,
  });
  const [dayReady, setDayReady] = useState(false);
  const [nightReady, setNightReady] = useState(false);
  const [transition, setTransition] = useState<{ kind: TransitionKind; seq: number }>({
    kind: "idle",
    seq: 0,
  });

  const prevModeRef = useRef<ThemeMode | null>(null);
  const inViewRef = useRef(true);
  const transitionTimerRef = useRef<number | null>(null);

  const dayShouldLoad = hydrated && !reducedMotion && (mode === "day" || activatedModes.day);
  const nightShouldLoad = hydrated && !reducedMotion && (mode === "night" || activatedModes.night);

  /* -- 1. Viewport visibility, hidden tab, and manual pause sync -- */
  useEffect(() => {
    const wrap = wrapRef.current;
    if (wrap) wrap.classList.toggle("hero-motion-paused", motionPaused);

    const syncPlayback = () => {
      const shouldRun = !reducedMotion && !motionPaused && inViewRef.current && !document.hidden;
      const dayV = dayVideoRef.current;
      const nightV = nightVideoRef.current;
      const active = mode === "night" ? nightV : dayV;
      const inactive = mode === "night" ? dayV : nightV;

      if (shouldRun) {
        safePlay(active);
      } else {
        dayV?.pause();
        nightV?.pause();
      }
      if (!transitionTimerRef.current && inactive && !inactive.paused) {
        inactive.pause();
      }
    };

    syncPlayback();
    document.addEventListener("visibilitychange", syncPlayback);

    let viewObserver: IntersectionObserver | null = null;
    if (wrap && typeof IntersectionObserver !== "undefined") {
      viewObserver = new IntersectionObserver(
        (entries) => {
          inViewRef.current = entries.some((e) => e.isIntersecting);
          syncPlayback();
        },
        { threshold: 0.02 },
      );
      viewObserver.observe(wrap);
    }

    return () => {
      document.removeEventListener("visibilitychange", syncPlayback);
      viewObserver?.disconnect();
    };
  }, [mode, reducedMotion, motionPaused]);

  /* -- 2. Day ↔ Night 2000ms sunset/sunrise transition & frame-locked timestamp sync -- */
  useEffect(() => {
    if (!hydrated) return;
    const prev = prevModeRef.current;
    prevModeRef.current = mode;

    if (prev === null || prev === mode) return;

    const kind: TransitionKind = mode === "night" ? "to-night" : "to-day";
    const fromV = prev === "night" ? nightVideoRef.current : dayVideoRef.current;
    const toV = mode === "night" ? nightVideoRef.current : dayVideoRef.current;

    // Schedule state updates via microtask so React never flags synchronous effect setState
    queueMicrotask(() => {
      setActivatedModes((cur) =>
        cur[prev] && cur[mode] ? cur : { ...cur, [prev]: true, [mode]: true },
      );
      if (!reducedMotion && !motionPaused) {
        setTransition((cur) => ({ kind, seq: cur.seq + 1 }));
      }
    });

    if (!reducedMotion && !motionPaused) {
      if (fromV && toV) {
        const syncAndPlay = () => {
          try {
            if (Number.isFinite(fromV.currentTime) && fromV.currentTime > 0) {
              toV.currentTime = fromV.currentTime % (toV.duration || 5.5);
            }
          } catch {
            /* Ignore seek before metadata — retried on loadeddata */
          }
          if (!document.hidden && inViewRef.current) {
            safePlay(toV);
          }
        };
        if (toV.readyState >= 2) {
          syncAndPlay();
        } else {
          toV.addEventListener("loadeddata", syncAndPlay, { once: true });
        }
      }

      if (transitionTimerRef.current !== null) {
        window.clearTimeout(transitionTimerRef.current);
      }
      transitionTimerRef.current = window.setTimeout(() => {
        transitionTimerRef.current = null;
        setTransition((cur) => ({ ...cur, kind: "idle" }));
        const hiddenV = mode === "night" ? dayVideoRef.current : nightVideoRef.current;
        hiddenV?.pause();
      }, TRANSITION_MS + 120);
    }

    return () => {
      if (transitionTimerRef.current !== null) {
        window.clearTimeout(transitionTimerRef.current);
        transitionTimerRef.current = null;
      }
    };
  }, [hydrated, mode, reducedMotion, motionPaused]);

  const isNight = mode === "night";

  return (
    <div
      ref={wrapRef}
      className="pointer-events-none absolute inset-0 overflow-hidden"
      aria-hidden="true"
      data-hero-mode={mode}
      data-hero-tier={tier}
    >
      {/* Layer 1: Instant zero-JS CSS sky fallback (renders on first byte). */}
      <HeroFallbackSky />

      {/* Layer 2: Photorealistic Blender 3D Day Landing (Blue Sky, White Clouds, Sun, German Airport) */}
      <div
        className={`hero-flight-layer hero-flight-layer--day${isNight ? " is-hidden" : " is-active"}`}
      >
        <div
          className="hero-flight-media hero-flight-poster"
          style={{ backgroundImage: `url("${FLIGHT_MEDIA.day.poster}")` }}
        />
        {dayShouldLoad && (
          <video
            ref={dayVideoRef}
            className={`hero-flight-media hero-flight-video${dayReady ? " is-ready" : ""}`}
            src={FLIGHT_MEDIA.day[tier]}
            poster={FLIGHT_MEDIA.day.poster}
            muted
            loop
            playsInline
            autoPlay={!isNight && !motionPaused}
            preload="auto"
            disablePictureInPicture
            disableRemotePlayback
            onCanPlay={() => {
              setDayReady(true);
              if (!reducedMotion && !motionPaused && !isNight && inViewRef.current) {
                safePlay(dayVideoRef.current);
              }
            }}
          />
        )}
      </div>

      {/* Layer 3: Photorealistic Blender 3D Night Landing (Starry Sky, Moon, Runway & Terminal Lights) */}
      <div
        className={`hero-flight-layer hero-flight-layer--night${isNight ? " is-active" : " is-hidden"}`}
      >
        <div
          className="hero-flight-media hero-flight-poster"
          style={{ backgroundImage: `url("${FLIGHT_MEDIA.night.poster}")` }}
        />
        {nightShouldLoad && (
          <video
            ref={nightVideoRef}
            className={`hero-flight-media hero-flight-video${nightReady ? " is-ready" : ""}`}
            src={FLIGHT_MEDIA.night[tier]}
            poster={FLIGHT_MEDIA.night.poster}
            muted
            loop
            playsInline
            autoPlay={isNight && !motionPaused}
            preload="auto"
            disablePictureInPicture
            disableRemotePlayback
            onCanPlay={() => {
              setNightReady(true);
              if (!reducedMotion && !motionPaused && isNight && inViewRef.current) {
                safePlay(nightVideoRef.current);
              }
            }}
          />
        )}
      </div>

      {/* Layer 4: Animated Day ↔ Night Sunset / Sunrise Atmospheric Sweep (runs during 2000ms theme switch) */}
      {transition.kind !== "idle" && (
        <div
          key={transition.seq}
          className={`hero-twilight-sweep hero-twilight-sweep--${transition.kind}`}
        >
          <div className="hero-twilight-horizon" />
          <div className="hero-twilight-orb" />
        </div>
      )}
    </div>
  );
}
