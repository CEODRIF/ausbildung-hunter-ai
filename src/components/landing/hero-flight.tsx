"use client";

/**
 * Interactive Photorealistic 3D Flight Hero:
 * A glossy clearcoat Boeing 777 (NASA public domain, upgraded in
 * src/lib/flight/aircraft.ts with AusbildungsWeg + German livery, working
 * starburst nav/strobe/beacon/landing lights, and engine contrails) flying
 * across real photographic Day & Night skies (/sky/day-sky.webp and
 * /sky/night-sky.webp) with physically-matched 3D lighting and subtle drifting
 * clouds.
 *
 * Interactive grab-and-drag (desktop mouse + mobile touch):
 *   - Users can grab the 3D airplane directly with their mouse or finger and
 *     fly it anywhere across the sky with dynamic aerodynamic pitch & banking.
 *   - Releasing the airplane springs it smoothly back onto its live flight path.
 *   - Interactive UI controls (search bar, links, header buttons) and normal
 *     page scrolling are never obstructed.
 *
 * Theme & accessibility:
 *   - Single source of truth: the `dark` class on <html> (MutationObserver),
 *     tweening 3D sunlight/moonlight, cabin lights, and a golden-hour twilight
 *     sweep over 2000 ms while the aircraft keeps flying smoothly.
 *   - Adaptive pixel ratio, hidden-tab & off-screen pause, prefers-reduced-motion,
 *     manual header play/pause (src/lib/motion-preference.ts), and CSS fallback
 *     when WebGL is unavailable or lost.
 */
import { useEffect, useRef, useState } from "react";
import { isMotionPaused, subscribeMotionPreference } from "@/lib/motion-preference";
import { HeroFallbackSky } from "./sky";

const MODEL_URL = "/models/airliner.glb";
const TWILIGHT_MS = 2000;
const INTERACTIVE_UI_SELECTOR = "a, button, input, textarea, select, form, label, [role='button']";

type MemoryWindow = Window & { deviceMemory?: number };
type TwilightKind = "idle" | "to-night" | "to-day";

function easeInOutCubic(x: number): number {
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

export function HeroFlight() {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [ready, setReady] = useState(false);
  const [twilight, setTwilight] = useState<{ kind: TwilightKind; seq: number }>({ kind: "idle", seq: 0 });

  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return;

    // Capability probe on a throwaway canvas so we don't claim the real canvas context.
    const probe = document.createElement("canvas");
    const gl = probe.getContext("webgl2") ?? probe.getContext("webgl");
    if (!gl) return; // Photorealistic CSS sky remains

    let disposed = false;
    let raf = 0;
    let stop: () => void = () => {};
    let disposeEngine: (() => void) | null = null;
    let themeObserver: MutationObserver | null = null;
    let resizeObserver: ResizeObserver | null = null;
    let viewObserver: IntersectionObserver | null = null;
    let onPointerMove: ((e: PointerEvent) => void) | null = null;
    let onPointerDown: ((e: PointerEvent) => void) | null = null;
    let onPointerUp: ((e: PointerEvent) => void) | null = null;
    let onTouchMove: ((e: TouchEvent) => void) | null = null;
    let onScroll: (() => void) | null = null;
    let onVisibility: (() => void) | null = null;
    let onContextLost: ((e: Event) => void) | null = null;
    let unsubscribeMotion: (() => void) | null = null;
    let twilightTimer: number | null = null;
    let parallaxOn = false;
    let motionPaused = false;

    const heroRoot = wrap.closest(".sky-hero") as HTMLElement | null;

    (async () => {
      try {
        const THREE = await import("three");
        const { createEnvironment } = await import("@/lib/flight/environment");
        const { loadAircraft } = await import("@/lib/flight/aircraft");

        const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        const finePointer = window.matchMedia("(pointer: fine)").matches;
        const mem = (window as MemoryWindow).deviceMemory;
        const memOk = mem === undefined || mem > 2;
        parallaxOn = finePointer && !reduced && memOk;

        const maxDpr = Math.min(window.devicePixelRatio || 1, 1.5);
        const renderer = new THREE.WebGLRenderer({
          canvas,
          // Supersampled DPR (>=1.25) already resolves edges cleanly; skip 4x MSAA
          // on HiDPI screens to cut GPU fill cost in half and eliminate lag!
          antialias: maxDpr < 1.25 && memOk,
          alpha: true,
          powerPreference: "high-performance",
        });
        renderer.setClearColor(0x000000, 0);
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 1.02;

        const scene = new THREE.Scene();
        const camera = new THREE.PerspectiveCamera(42, 1, 0.5, 400);
        // Heroic 3/4 slightly-low aviation photography angle (like air-to-air DSLR):
        // frames the Boeing 777 & AusbildungsWeg logo cleanly in the open upper sky above the headline!
        const camBase = new THREE.Vector3(7.5, 2.4, 46);
        const lookBase = new THREE.Vector3(0, 5.6, 0);
        camera.position.copy(camBase);
        camera.lookAt(lookBase);

        const env = createEnvironment(scene, renderer);
        const aircraft = await loadAircraft(scene, MODEL_URL);
        if (disposed) {
          aircraft.dispose();
          env.dispose();
          renderer.dispose();
          return;
        }

        /* -- day/night state (driven by the `dark` class on <html>) --------- */
        const tweenMs = reduced ? 450 : TWILIGHT_MS;
        let dayNight = document.documentElement.classList.contains("dark") ? 1 : 0;
        let tweenFrom = dayNight;
        let tweenTo = dayNight;
        let tweenStart = -1;

        /* -- interactive mouse & touch grab-and-drag state ------------------ */
        const raycaster = new THREE.Raycaster();
        const pointerNdc = new THREE.Vector2();
        const dragPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
        const dragHitPoint = new THREE.Vector3();
        const planeWorldPos = new THREE.Vector3();
        const projectedCenter = new THREE.Vector3();
        const grabOffset = new THREE.Vector2(0, 0);

        let isDragging = false;
        let activePointerId: number | null = null;
        let lastDragClientX = 0;
        let lastDragClientY = 0;
        let lastHoverProbeAt = 0;

        /* -- subtle parallax state ------------------------------------------ */
        let px = 0;
        let py = 0;
        let sy = 0;
        let targetX = 0;
        let targetY = 0;
        let targetS = 0;
        let heroHeight = wrap.offsetHeight || 1;

        const setHeroCursor = (cursor: "" | "grab" | "grabbing") => {
          if (heroRoot && heroRoot.style.cursor !== cursor) {
            heroRoot.style.cursor = cursor;
          }
        };

        const clientToNdc = (clientX: number, clientY: number): boolean => {
          const rect = canvas.getBoundingClientRect();
          if (rect.width <= 0 || rect.height <= 0) return false;
          if (
            clientX < rect.left ||
            clientX > rect.right ||
            clientY < rect.top ||
            clientY > rect.bottom
          ) {
            return false;
          }
          pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
          pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
          return true;
        };

        const hitsAircraft = (clientX: number, clientY: number, isTouch: boolean): boolean => {
          if (!clientToNdc(clientX, clientY)) return false;
          raycaster.setFromCamera(pointerNdc, camera);
          if (raycaster.intersectObject(aircraft.getHitMesh(), false).length > 0) {
            return true;
          }
          if (isTouch) {
            const rect = canvas.getBoundingClientRect();
            aircraft.getWorldPosition(planeWorldPos);
            projectedCenter.copy(planeWorldPos).project(camera);
            const screenX = rect.left + (projectedCenter.x * 0.5 + 0.5) * rect.width;
            const screenY = rect.top + (-projectedCenter.y * 0.5 + 0.5) * rect.height;
            const dx = clientX - screenX;
            const dy = clientY - screenY;
            const hitRadius = Math.max(95, Math.min(rect.width * 0.28, 160));
            return dx * dx + dy * dy <= hitRadius * hitRadius;
          }
          return false;
        };

        const projectClientToDragPlane = (clientX: number, clientY: number) => {
          const rect = canvas.getBoundingClientRect();
          if (rect.width <= 0 || rect.height <= 0) return null;
          pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
          pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
          raycaster.setFromCamera(pointerNdc, camera);
          return raycaster.ray.intersectPlane(dragPlane, dragHitPoint);
        };

        /* -- sizing + fast adaptive pixel ratio ----------------------------- */
        let dpr = maxDpr;
        const resize = () => {
          const w = wrap.clientWidth || 1;
          const h = wrap.clientHeight || 1;
          heroHeight = wrap.offsetHeight || 1;
          renderer.setPixelRatio(dpr);
          renderer.setSize(w, h, false);
          camera.aspect = w / h;
          camera.fov = camera.aspect < 1 ? 54 : 42;
          camera.updateProjectionMatrix();
        };
        resizeObserver = new ResizeObserver(resize);
        resizeObserver.observe(wrap);
        resize();

        /* -- loop bookkeeping ----------------------------------------------- */
        let inView = true;
        let last = 0;
        let elapsed = 0;
        let emaMs = 16;
        let frames = 0;

        /* -- frame render --------------------------------------------------- */
        const renderFrame = (dt: number) => {
          if (tweenStart >= 0) {
            const k = Math.min(1, (performance.now() - tweenStart) / tweenMs);
            dayNight = THREE.MathUtils.lerp(tweenFrom, tweenTo, easeInOutCubic(k));
            if (k >= 1) tweenStart = -1;
          }

          if (parallaxOn && !isDragging) {
            px += (targetX - px) * 0.055;
            py += (targetY - py) * 0.055;
            sy += (targetS - sy) * 0.08;
            camera.position.set(camBase.x + px * 1.4, camBase.y - py * 0.8 - sy * 0.45, camBase.z);
            camera.lookAt(lookBase.x + px * 2.0, lookBase.y - py * 1.1, lookBase.z);
          } else if (!isDragging) {
            camera.position.copy(camBase);
            camera.lookAt(lookBase);
          }

          if (isDragging) {
            const hit = projectClientToDragPlane(lastDragClientX, lastDragClientY);
            if (hit) {
              const clampedX = THREE.MathUtils.clamp(hit.x + grabOffset.x, -30, 30);
              const clampedY = THREE.MathUtils.clamp(hit.y + grabOffset.y, -6.5, 19.5);
              aircraft.dragToWorld(clampedX, clampedY, dt || 0.016);
            }
          } else if (reduced) {
            aircraft.setStaticPose();
          } else {
            elapsed += dt;
            aircraft.setFlightPose(elapsed, dt);
          }

          aircraft.update(reduced ? 0 : dt, dayNight);
          env.update(reduced ? 0 : dt, dayNight);
          renderer.render(scene, camera);
        };

        /* -- pointer / touch handlers for grabbing & flying the 3D jet ------ */
        onPointerDown = (e: PointerEvent) => {
          if (disposed || !inView) return;
          if (e.pointerType === "mouse" && e.button !== 0) return;
          const targetEl = e.target as HTMLElement | null;
          if (targetEl?.closest(INTERACTIVE_UI_SELECTOR)) return;

          const isTouch = e.pointerType === "touch";
          if (!hitsAircraft(e.clientX, e.clientY, isTouch)) return;

          isDragging = true;
          activePointerId = e.pointerId;
          lastDragClientX = e.clientX;
          lastDragClientY = e.clientY;

          aircraft.getWorldPosition(planeWorldPos);
          dragPlane.set(new THREE.Vector3(0, 0, 1), -planeWorldPos.z);
          const hit = projectClientToDragPlane(e.clientX, e.clientY);
          if (hit) {
            grabOffset.set(planeWorldPos.x - hit.x, planeWorldPos.y - hit.y);
          } else {
            grabOffset.set(0, 0);
          }

          aircraft.beginDrag();
          setHeroCursor("grabbing");
          if (motionPaused || reduced) renderFrame(0.016);
        };

        onPointerMove = (e: PointerEvent) => {
          if (parallaxOn) {
            targetX = (e.clientX / window.innerWidth - 0.5) * 2;
            targetY = (e.clientY / window.innerHeight - 0.5) * 2;
          }

          if (isDragging && (activePointerId === null || e.pointerId === activePointerId)) {
            lastDragClientX = e.clientX;
            lastDragClientY = e.clientY;
            if (motionPaused || reduced) renderFrame(0.016);
            return;
          }

          // Throttle hover raycast to ~12 Hz (80 ms) to keep CPU usage near zero
          if (e.pointerType === "mouse" && inView && !document.hidden) {
            const now = performance.now();
            if (now - lastHoverProbeAt < 80) return;
            lastHoverProbeAt = now;
            const targetEl = e.target as HTMLElement | null;
            if (targetEl?.closest(INTERACTIVE_UI_SELECTOR)) {
              setHeroCursor("");
            } else {
              setHeroCursor(hitsAircraft(e.clientX, e.clientY, false) ? "grab" : "");
            }
          }
        };

        onPointerUp = (e: PointerEvent) => {
          if (!isDragging) return;
          if (activePointerId !== null && e.pointerId !== activePointerId) return;
          isDragging = false;
          activePointerId = null;
          aircraft.endDrag();
          setHeroCursor("");
          // Ensure smooth spring return animates back if the loop wasn't running
          if (!raf && !reduced && !motionPaused && inView && !document.hidden) start();
        };

        // Block vertical page scroll on touchscreens ONLY while actively dragging the airplane
        onTouchMove = (e: TouchEvent) => {
          if (isDragging && e.cancelable) {
            e.preventDefault();
          }
        };

        onScroll = () => {
          targetS = Math.min(1, Math.max(0, window.scrollY / heroHeight));
        };

        /* -- theme watcher (2000 ms sunset/sunrise transition) -------------- */
        const onThemeChange = () => {
          const target = document.documentElement.classList.contains("dark") ? 1 : 0;
          if (target === tweenTo) return;
          tweenFrom = dayNight;
          tweenTo = target;
          if (reduced || motionPaused) {
            dayNight = target;
            renderFrame(0);
          } else {
            tweenStart = performance.now();
            const kind: TwilightKind = target === 1 ? "to-night" : "to-day";
            setTwilight((cur) => ({ kind, seq: cur.seq + 1 }));
            if (twilightTimer !== null) window.clearTimeout(twilightTimer);
            twilightTimer = window.setTimeout(() => {
              twilightTimer = null;
              setTwilight((cur) => ({ ...cur, kind: "idle" }));
            }, TWILIGHT_MS + 100);
          }
        };
        themeObserver = new MutationObserver(onThemeChange);
        themeObserver.observe(document.documentElement, {
          attributes: true,
          attributeFilter: ["class"],
        });

        /* -- pause: hidden tab + hero off-screen ---------------------------- */
        stop = () => {
          if (raf) {
            cancelAnimationFrame(raf);
            raf = 0;
          }
        };
        const start = () => {
          if (raf || reduced || motionPaused) return;
          last = 0;
          raf = requestAnimationFrame(loop);
        };
        const loop = (now: number) => {
          raf = 0;
          if (document.hidden || !inView) return;
          const raw = last ? now - last : 16;
          last = now;
          renderFrame(Math.min(0.05, raw / 1000));

          // Adaptive quality: smooth 60 fps lock on integrated GPUs
          emaMs = emaMs * 0.92 + raw * 0.08;
          if (++frames % 30 === 0 && emaMs > 28 && dpr > 1) {
            dpr = Math.max(1, dpr - 0.25);
            resize();
          }
          raf = requestAnimationFrame(loop);
        };

        viewObserver = new IntersectionObserver(
          (entries) => {
            inView = entries.some((e) => e.isIntersecting);
            if (!reduced) {
              if (inView && !document.hidden) start();
              else stop();
            }
          },
          { threshold: 0.02 },
        );
        viewObserver.observe(wrap);

        window.addEventListener("pointerdown", onPointerDown, { passive: true });
        window.addEventListener("pointermove", onPointerMove, { passive: true });
        window.addEventListener("pointerup", onPointerUp, { passive: true });
        window.addEventListener("pointercancel", onPointerUp, { passive: true });
        window.addEventListener("touchmove", onTouchMove, { passive: false });
        if (parallaxOn) {
          window.addEventListener("scroll", onScroll, { passive: true });
        }

        onVisibility = () => {
          if (document.hidden) {
            if (isDragging) {
              isDragging = false;
              activePointerId = null;
              aircraft.endDrag();
              setHeroCursor("");
            }
            stop();
          } else {
            start();
          }
        };
        document.addEventListener("visibilitychange", onVisibility);

        onContextLost = (e: Event) => {
          e.preventDefault();
          stop();
          canvas.style.opacity = "0";
        };
        canvas.addEventListener("webglcontextlost", onContextLost);

        /* -- manual play/pause (header button) ------------------------------ */
        unsubscribeMotion = subscribeMotionPreference((next) => {
          if (next === motionPaused) return;
          motionPaused = next;
          wrap.classList.toggle("hero-motion-paused", next);
          if (next) stop();
          else if (inView && !document.hidden) start();
        });
        motionPaused = isMotionPaused();
        wrap.classList.toggle("hero-motion-paused", motionPaused);

        /* -- first frame ---------------------------------------------------- */
        aircraft.setAnimated(!reduced);
        env.apply(dayNight);
        renderFrame(0);
        if (!disposed) setReady(true);
        start();

        disposeEngine = () => {
          setHeroCursor("");
          aircraft.dispose();
          env.dispose();
          renderer.dispose();
        };
      } catch (err) {
        console.error("[hero-init] failed, photorealistic sky stays:", err);
      }
    })();

    return () => {
      disposed = true;
      stop();
      disposeEngine?.();
      themeObserver?.disconnect();
      resizeObserver?.disconnect();
      viewObserver?.disconnect();
      if (twilightTimer !== null) window.clearTimeout(twilightTimer);
      if (onVisibility) document.removeEventListener("visibilitychange", onVisibility);
      if (onContextLost) canvas.removeEventListener("webglcontextlost", onContextLost);
      if (unsubscribeMotion) unsubscribeMotion();
      if (onPointerDown) window.removeEventListener("pointerdown", onPointerDown);
      if (onPointerMove) window.removeEventListener("pointermove", onPointerMove);
      if (onPointerUp) {
        window.removeEventListener("pointerup", onPointerUp);
        window.removeEventListener("pointercancel", onPointerUp);
      }
      if (onTouchMove) window.removeEventListener("touchmove", onTouchMove);
      if (parallaxOn && onScroll) {
        window.removeEventListener("scroll", onScroll);
      }
    };
  }, []);

  return (
    <div ref={wrapRef} className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
      <HeroFallbackSky />
      <canvas ref={canvasRef} className={`hero-flight-canvas${ready ? " is-ready" : ""}`} />
      {twilight.kind !== "idle" && (
        <div
          key={twilight.seq}
          className={`hero-twilight-sweep hero-twilight-sweep--${twilight.kind}`}
        >
          <div className="hero-twilight-horizon" />
        </div>
      )}
    </div>
  );
}
