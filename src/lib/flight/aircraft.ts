/**
 * Photorealistic flying Boeing 777 (NASA public domain — see
 * public/models/airliner-LICENSE.txt):
 *
 *   - Uses fast hardware-friendly MeshStandardMaterial (keeping the NASA 777's
 *     real normal maps, panel lines, rivets, and cargo doors with boosted normal
 *     depth) for crisp aviation DSLR realism AND buttery 60 fps on every GPU.
 *   - Projects the official high-resolution AusbildungsWeg + German livery
 *     (/sky/aircraft-livery.png) directly into PaintM/PaintPM via object-space
 *     shader coordinates — zero floating geometry, zero nose clipping, 100%
 *     flush with curved aluminum panels and specular sunlight reflections.
 *   - Realistic working aviation lights with crisp pinpoint LEDs and natural
 *     additive lens-flare halos (toggling .visible cleanly so zero dark spheres
 *     ever appear): red port & green starboard nav lights, double-flashing white
 *     wingtip & tail strobes, pulsing red top & belly anti-collision beacons,
 *     warm wing-root landing lights, warm golden glowing cabin & cockpit windows
 *     at night (GlassM), and a subtle night tail logo floodlight.
 *   - Interactive mouse & touch grab-and-drag physics with critically-damped
 *     spring return back to the live flight path.
 *
 * Model space (NASA B777, metres): nose +Z, starboard +X, port −X, up +Y.
 */
import * as THREE from "three";
import { flightPose, staticPose, type FlightPose } from "./path";

export interface Aircraft {
  setFlightPose(elapsed: number, dt?: number): void;
  setStaticPose(): void;
  update(dt: number, dayNight: number): void;
  setAnimated(animated: boolean): void;
  getHitMesh(): THREE.Mesh;
  getWorldPosition(target: THREE.Vector3): THREE.Vector3;
  beginDrag(): void;
  dragToWorld(worldX: number, worldY: number, dt: number): void;
  endDrag(): void;
  isInteracting(): boolean;
  dispose(): void;
}

const SCALE = 0.48;
const FUSELAGE_CENTERLINE_MODEL_Y = 0.445;
const TARGET_CENTER_Y = 3.76;
const OFFSET_Y = TARGET_CENTER_Y - FUSELAGE_CENTERLINE_MODEL_Y * SCALE;
const LIVERY_URL = "/sky/aircraft-livery.png";

/* Model-space anchors, measured from the 777 geometry (metres). */
const WINGTIP_STARBOARD = new THREE.Vector3(30.49, 2.18, -10.92); // green — starboard +X
const WINGTIP_PORT = new THREE.Vector3(-30.49, 2.18, -10.92); // red — port −X (camera-side)
const WING_LANDING_PORT = new THREE.Vector3(-4.9, -0.35, 5.8);
const WING_LANDING_STARBOARD = new THREE.Vector3(4.9, -0.35, 5.8);
const FIN_TOP = new THREE.Vector3(0, 13.05, -29.9);
const BEACON_TOP = new THREE.Vector3(0, 4.02, 4.2);
const BEACON_BELLY = new THREE.Vector3(0, -2.85, -3.5);
const TAIL_CONE = new THREE.Vector3(0, 0.445, -32.0);
const ENGINE_PORT_EXHAUST = new THREE.Vector3(-9.7, -2.95, -5.8);
const ENGINE_STBD_EXHAUST = new THREE.Vector3(9.7, -2.95, -5.8);

const BASE_ORIENT = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.PI / 2, 0));

function makeFlareTexture(innerHex: string, midRgba: string, outerRgba: string, starburst = false): THREE.CanvasTexture {
  const size = 128;
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const ctx = c.getContext("2d")!;
  const half = size / 2;

  const g = ctx.createRadialGradient(half, half, 0, half, half, half);
  g.addColorStop(0, innerHex);
  g.addColorStop(0.12, innerHex);
  g.addColorStop(0.32, midRgba);
  g.addColorStop(0.65, outerRgba);
  g.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);

  if (starburst) {
    ctx.save();
    ctx.translate(half, half);
    for (let i = 0; i < 4; i++) {
      ctx.rotate(Math.PI / 4);
      const rg = ctx.createLinearGradient(-half * 0.88, 0, half * 0.88, 0);
      rg.addColorStop(0, "rgba(255,255,255,0)");
      rg.addColorStop(0.46, "rgba(255,255,255,0.42)");
      rg.addColorStop(0.5, "rgba(255,255,255,0.95)");
      rg.addColorStop(0.54, "rgba(255,255,255,0.42)");
      rg.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = rg;
      ctx.fillRect(-half * 0.88, -1.2, half * 1.76, 2.4);
    }
    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeContrailTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 32;
  const ctx = c.getContext("2d")!;
  const gx = ctx.createLinearGradient(0, 0, 128, 0);
  gx.addColorStop(0, "rgba(255,255,255,0)");
  gx.addColorStop(0.14, "rgba(240,248,255,0.22)");
  gx.addColorStop(0.55, "rgba(232,242,255,0.09)");
  gx.addColorStop(1, "rgba(232,242,255,0)");
  ctx.fillStyle = gx;
  ctx.fillRect(0, 0, 128, 32);

  ctx.globalCompositeOperation = "destination-in";
  const gy = ctx.createLinearGradient(0, 0, 0, 32);
  gy.addColorStop(0, "rgba(0,0,0,0)");
  gy.addColorStop(0.5, "rgba(0,0,0,1)");
  gy.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = gy;
  ctx.fillRect(0, 0, 128, 32);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Project the official AusbildungsWeg + German airline livery directly onto
 * the Boeing 777 PaintM / PaintPM shader (MeshStandardMaterial) in object space,
 * keeping all original NASA panel lines, doors, rivets, and normal-map depth!
 */
function applyPhotorealLivery(
  material: THREE.Material,
  liveryTex: THREE.Texture,
  nightUniform: { value: number },
): void {
  const std = material as THREE.MeshStandardMaterial;
  if (!std.isMeshStandardMaterial) return;

  std.color.set("#ffffff");
  std.roughness = 0.28;
  std.metalness = 0.14;
  std.envMapIntensity = 0.95;
  if (std.normalMap) {
    std.normalScale.set(1.65, 1.65);
  }

  std.customProgramCacheKey = () => `ausbildungsweg-livery-v2-${std.name}`;
  const LV = "varying vec3 vObjPos;\nvarying vec3 vObjNrm;\n";
  std.onBeforeCompile = (shader: THREE.WebGLProgramParametersWithUniforms) => {
    shader.uniforms.uLiveryMap = { value: liveryTex };
    shader.uniforms.uNight = nightUniform;

    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\n" + LV)
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvObjPos = position;\nvObjNrm = normal;");

    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        "#include <common>\n" +
          LV +
          `uniform sampler2D uLiveryMap;
          uniform float uNight;
          vec3 wingletTricolor(float t){
            if(t >= 0.6667) return vec3(0.06, 0.07, 0.09);
            if(t >= 0.3333) return vec3(0.82, 0.10, 0.14);
            return vec3(0.94, 0.76, 0.12);
          }\n`,
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        {
          // Preserve subtle NASA panel-line & rivet luminance detail from diffuseColor
          float panelLum = clamp(dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114)), 0.58, 1.08);
          float ax = abs(vObjPos.x);
          bool isBodyOrFin = (ax < 3.55);
          bool isWinglet = (ax > 23.0 && vObjPos.y > 1.4 && vObjNrm.y < 0.6);

          if (isBodyOrFin) {
            // Side-profile object-space projection: z in [-32 (tail), +32 (nose)], y in [-3.2, +13.3]
            float u = clamp((vObjPos.z + 32.0) / 64.0, 0.001, 0.999);
            float v = clamp((vObjPos.y + 3.2) / 16.5, 0.001, 0.999);
            vec3 liv = texture2D(uLiveryMap, vec2(u, v)).rgb;
            // Multiply subtle panel shading into the painted livery so seams & doors read realistically!
            diffuseColor.rgb = liv * mix(1.0, panelLum, 0.52);
          } else if (isWinglet) {
            float t = clamp((vObjPos.y - 1.5) / 4.0, 0.0, 1.0);
            diffuseColor.rgb = wingletTricolor(t) * mix(1.0, panelLum, 0.35);
          } else {
            // Crisp aviation silver-white wings & engine nacelles preserving panel-line depth
            diffuseColor.rgb = vec3(0.89, 0.92, 0.95) * mix(1.0, panelLum, 0.62);
          }
        }`,
      )
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
        {
          // Subtle soft tail logo floodlight at night ONLY on the vertical stabilizer fin
          if (uNight > 0.01 && abs(vObjPos.x) < 2.2 && vObjPos.y > 3.8 && vObjPos.z < -15.5) {
            float u = clamp((vObjPos.z + 32.0) / 64.0, 0.001, 0.999);
            float v = clamp((vObjPos.y + 3.2) / 16.5, 0.001, 0.999);
            vec3 finCol = texture2D(uLiveryMap, vec2(u, v)).rgb;
            totalEmissiveRadiance += finCol * (0.26 * uNight);
          }
        }`,
      );
  };
}

export async function loadAircraft(scene: THREE.Scene, url: string): Promise<Aircraft> {
  const { GLTFLoader } = await import("three/examples/jsm/loaders/GLTFLoader.js");
  const texLoader = new THREE.TextureLoader();

  const [gltf, liveryTex] = await Promise.all([
    new GLTFLoader().loadAsync(url),
    texLoader.loadAsync(LIVERY_URL),
  ]);

  liveryTex.colorSpace = THREE.SRGBColorSpace;
  liveryTex.anisotropy = 8;
  liveryTex.generateMipmaps = true;
  liveryTex.minFilter = THREE.LinearMipmapLinearFilter;
  liveryTex.magFilter = THREE.LinearFilter;

  const rig = new THREE.Group();
  const model = gltf.scene;
  model.scale.setScalar(SCALE);
  model.position.y = OFFSET_Y;
  rig.add(model);

  const nightUniform = { value: 0 };
  const windowMats: THREE.MeshStandardMaterial[] = [];
  const paintMats: THREE.MeshStandardMaterial[] = [];
  const metalMats: THREE.MeshStandardMaterial[] = [];
  const disposables: Array<{ dispose(): void }> = [liveryTex];

  model.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (!mesh.isMesh) return;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];

    for (const m of mats) {
      if (!m) continue;
      if (m.name === "GlassM") {
        const sm = m as THREE.MeshStandardMaterial;
        sm.color.set("#091322");
        sm.roughness = 0.08;
        sm.metalness = 0.38;
        sm.emissive.set("#ffbc54");
        sm.emissiveIntensity = 0;
        sm.envMapIntensity = 1.3;
        windowMats.push(sm);
      } else if (m.name === "PaintM" || m.name === "PaintPM") {
        applyPhotorealLivery(m, liveryTex, nightUniform);
        paintMats.push(m as THREE.MeshStandardMaterial);
      } else if (m.name === "MetalM" || m.name === "MetalPM") {
        const sm = m as THREE.MeshStandardMaterial;
        sm.color.set("#d8e0ea");
        sm.metalness = 0.88;
        sm.roughness = 0.22;
        sm.envMapIntensity = 1.35;
        if (sm.normalMap) sm.normalScale.set(1.4, 1.4);
        metalMats.push(sm);
      }
    }
  });

  /* Generous invisible hit-proxy box for effortless mouse & mobile finger grabbing */
  const hitGeo = new THREE.BoxGeometry(44, 16, 66);
  const hitMat = new THREE.MeshBasicMaterial({ visible: false });
  const hitMesh = new THREE.Mesh(hitGeo, hitMat);
  hitMesh.position.set(0, 3.0, 0);
  model.add(hitMesh);
  disposables.push(hitGeo, hitMat);

  /* Crisp, realistically scaled aviation lights (toggling .visible so ZERO black spheres!) */
  const INV = 1 / SCALE;
  const redFlare = makeFlareTexture("#ffffff", "rgba(255,44,58,0.82)", "rgba(255,20,38,0.14)");
  const greenFlare = makeFlareTexture("#ffffff", "rgba(38,255,118,0.82)", "rgba(18,230,96,0.14)");
  const whiteStrobeFlare = makeFlareTexture("#ffffff", "rgba(232,245,255,0.88)", "rgba(190,224,255,0.16)", true);
  const landingFlare = makeFlareTexture("#fffdf5", "rgba(255,244,208,0.80)", "rgba(255,228,168,0.14)", true);
  disposables.push(redFlare, greenFlare, whiteStrobeFlare, landingFlare);

  type LightKind = "steady" | "strobe" | "beacon" | "landing";
  const lights: Array<{
    bulb: THREE.Mesh;
    halo: THREE.Sprite;
    baseHaloScale: number;
    kind: LightKind;
  }> = [];

  const bulbGeo = new THREE.SphereGeometry(1, 8, 8);
  disposables.push(bulbGeo);

  const addAviationLight = (
    pos: THREE.Vector3,
    color: number,
    flareTex: THREE.CanvasTexture,
    kind: LightKind,
    bulbSize: number,
    haloSize: number,
  ) => {
    const bulbMat = new THREE.MeshBasicMaterial({
      color,
      toneMapped: false,
      transparent: true,
      depthWrite: false,
    });
    const bulb = new THREE.Mesh(bulbGeo, bulbMat);
    bulb.scale.setScalar(bulbSize * INV);
    bulb.position.copy(pos);
    bulb.renderOrder = 7;
    model.add(bulb);

    const haloMat = new THREE.SpriteMaterial({
      map: flareTex,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
      opacity: 0.85,
    });
    const halo = new THREE.Sprite(haloMat);
    halo.position.copy(pos);
    const scaledHalo = haloSize * INV;
    halo.scale.setScalar(scaledHalo);
    halo.renderOrder = 8;
    model.add(halo);

    lights.push({ bulb, halo, baseHaloScale: scaledHalo, kind });
    disposables.push(bulbMat, haloMat);
  };

  // Authentic refined commercial jet light proportions (delicate pinpoint LEDs + crisp realistic glare!)
  addAviationLight(WINGTIP_PORT, 0xff283e, redFlare, "steady", 0.085, 1.35);
  addAviationLight(WINGTIP_STARBOARD, 0x26ff74, greenFlare, "steady", 0.085, 1.35);
  addAviationLight(WINGTIP_PORT.clone().add(new THREE.Vector3(0, 0.35, -0.35)), 0xffffff, whiteStrobeFlare, "strobe", 0.095, 2.6);
  addAviationLight(WINGTIP_STARBOARD.clone().add(new THREE.Vector3(0, 0.35, -0.35)), 0xffffff, whiteStrobeFlare, "strobe", 0.095, 2.6);
  addAviationLight(FIN_TOP, 0xffffff, whiteStrobeFlare, "strobe", 0.085, 2.2);
  addAviationLight(BEACON_TOP, 0xff1f30, redFlare, "beacon", 0.09, 2.0);
  addAviationLight(BEACON_BELLY, 0xff1f30, redFlare, "beacon", 0.09, 2.0);
  addAviationLight(TAIL_CONE, 0xfff8eb, landingFlare, "steady", 0.075, 1.15);
  addAviationLight(WING_LANDING_PORT, 0xfff8e2, landingFlare, "landing", 0.095, 1.9);
  addAviationLight(WING_LANDING_STARBOARD, 0xfff8e2, landingFlare, "landing", 0.095, 1.9);

  /* Delicate twin engine vapor contrails behind the turbofan exhausts */
  const contrailTex = makeContrailTexture();
  const contrailGeo = new THREE.PlaneGeometry(32, 2.2);
  const contrailMat = new THREE.MeshBasicMaterial({
    map: contrailTex,
    transparent: true,
    opacity: 0.3,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  for (const exhaust of [ENGINE_PORT_EXHAUST, ENGINE_STBD_EXHAUST]) {
    const trail = new THREE.Mesh(contrailGeo, contrailMat);
    trail.position.set(exhaust.x, exhaust.y, exhaust.z - 16.5);
    trail.rotation.y = Math.PI / 2;
    trail.renderOrder = 3;
    model.add(trail);
  }
  disposables.push(contrailTex, contrailGeo, contrailMat);

  scene.add(rig);

  /* Flight + interactive grab-and-drag spring-damper state */
  const orientation = new THREE.Quaternion();
  const euler = new THREE.Euler(0, 0, 0, "YZX");
  // Enter cleanly into visible left-center sky on initial load
  const phase = 5.5 + Math.random() * 2.5;
  let animated = true;
  let strobeClock = 0;
  let beaconClock = 0;
  let lastAppliedNight = -1;
  let disposed = false;

  let basePose: FlightPose = staticPose();
  let dragging = false;
  let dragOffsetX = 0;
  let dragOffsetY = 0;
  let dragTargetX = 0;
  let dragTargetY = 0;
  let dragVelX = 0;
  let dragVelY = 0;
  let dragPitch = 0;
  let dragBank = 0;
  let dragYaw = 0;

  function applyPose(pose: FlightPose, dt = 0): void {
    basePose = pose;
    if (dragging) {
      const follow = dt > 0 ? 1 - Math.exp(-18 * dt) : 1;
      const desiredOffX = dragTargetX - pose.x;
      const desiredOffY = dragTargetY - pose.y;
      const prevX = dragOffsetX;
      const prevY = dragOffsetY;
      dragOffsetX += (desiredOffX - dragOffsetX) * follow;
      dragOffsetY += (desiredOffY - dragOffsetY) * follow;

      if (dt > 0.001) {
        dragVelX = THREE.MathUtils.lerp(dragVelX, (dragOffsetX - prevX) / dt, 0.3);
        dragVelY = THREE.MathUtils.lerp(dragVelY, (dragOffsetY - prevY) / dt, 0.3);
      }
      const targetPitch = THREE.MathUtils.clamp(dragVelY * 0.022, -0.36, 0.36);
      const targetBank = THREE.MathUtils.clamp(-dragVelX * 0.018 + dragVelY * 0.008, -0.46, 0.46);
      const targetYaw = THREE.MathUtils.clamp(-dragVelX * 0.012, -0.3, 0.3);
      const rotFollow = dt > 0 ? 1 - Math.exp(-10 * dt) : 1;
      dragPitch += (targetPitch - dragPitch) * rotFollow;
      dragBank += (targetBank - dragBank) * rotFollow;
      dragYaw += (targetYaw - dragYaw) * rotFollow;
    } else if (
      Math.abs(dragOffsetX) > 0.004 ||
      Math.abs(dragOffsetY) > 0.004 ||
      Math.abs(dragPitch) > 0.002 ||
      Math.abs(dragBank) > 0.002
    ) {
      const stepDt = dt > 0 ? dt : 0.016;
      const decay = Math.exp(-4.2 * stepDt);
      const prevX = dragOffsetX;
      const prevY = dragOffsetY;
      dragOffsetX *= decay;
      dragOffsetY *= decay;
      const retVelX = (dragOffsetX - prevX) / stepDt;
      const retVelY = (dragOffsetY - prevY) / stepDt;
      const retPitch = THREE.MathUtils.clamp(retVelY * 0.016, -0.24, 0.24);
      const retBank = THREE.MathUtils.clamp(-retVelX * 0.012, -0.28, 0.28);
      const rotDecay = 1 - Math.exp(-5.5 * stepDt);
      dragPitch += (retPitch - dragPitch) * rotDecay;
      dragBank += (retBank - dragBank) * rotDecay;
      dragYaw *= Math.exp(-5.5 * stepDt);
      dragVelX *= decay;
      dragVelY *= decay;
    } else {
      dragOffsetX = 0;
      dragOffsetY = 0;
      dragPitch = 0;
      dragBank = 0;
      dragYaw = 0;
    }

    rig.position.set(pose.x + dragOffsetX, pose.y + dragOffsetY, pose.z);
    euler.set(pose.pitch + dragPitch, pose.yaw + dragYaw, pose.bank + dragBank, "YZX");
    orientation.setFromEuler(euler).multiply(BASE_ORIENT);
    rig.quaternion.copy(orientation);
  }

  function applyNightState(dayNight: number): void {
    if (Math.abs(dayNight - lastAppliedNight) < 0.001) return;
    lastAppliedNight = dayNight;
    nightUniform.value = dayNight;

    // Warm golden glowing cabin & cockpit windows at night (crisp dark tinted glass by day)
    const windowGlow = 3.2 * THREE.MathUtils.smoothstep(dayNight, 0.22, 0.8);
    for (const m of windowMats) m.emissiveIntensity = windowGlow;

    // Keep env reflections realistic: crisp sunlit sky by day, subtle silver moonlight by night
    const paintEnv = THREE.MathUtils.lerp(0.95, 0.32, dayNight);
    for (const pm of paintMats) pm.envMapIntensity = paintEnv;
    const metalEnv = THREE.MathUtils.lerp(1.35, 0.52, dayNight);
    for (const mm of metalMats) mm.envMapIntensity = metalEnv;

    contrailMat.opacity = THREE.MathUtils.lerp(0.3, 0.12, dayNight);

    // Steady & landing lights gently brighten at night without turning into oversized neon blobs
    const haloBoost = 1 + 0.35 * dayNight;
    for (const l of lights) {
      if (l.kind === "steady" || l.kind === "landing") {
        l.bulb.visible = true;
        l.halo.visible = true;
        l.halo.scale.setScalar(l.baseHaloScale * haloBoost);
        (l.halo.material as THREE.SpriteMaterial).opacity =
          l.kind === "landing"
            ? THREE.MathUtils.lerp(0.42, 0.92, dayNight)
            : THREE.MathUtils.lerp(0.55, 0.95, dayNight);
      }
    }
  }

  return {
    setFlightPose(elapsed: number, dt = 0) {
      applyPose(flightPose(elapsed, phase), dt);
    },
    setStaticPose() {
      applyPose(staticPose(), 0);
    },
    update(dt: number, dayNight: number) {
      if (disposed) return;
      if (animated) {
        strobeClock = (strobeClock + dt) % 1.2;
        beaconClock = (beaconClock + dt) % 1.35;
        const strobeOn = strobeClock < 0.06 || (strobeClock > 0.14 && strobeClock < 0.2);
        const beaconPulse = beaconClock < 0.15 ? Math.sin((beaconClock / 0.15) * Math.PI) : 0;
        const beaconOn = beaconPulse > 0.04;
        const nightBoost = 1 + 0.3 * dayNight;

        for (const l of lights) {
          if (l.kind === "strobe") {
            l.bulb.visible = strobeOn;
            l.halo.visible = strobeOn;
            if (strobeOn) {
              (l.halo.material as THREE.SpriteMaterial).opacity = THREE.MathUtils.lerp(0.75, 1.0, dayNight);
              l.halo.scale.setScalar(l.baseHaloScale * nightBoost);
            }
          } else if (l.kind === "beacon") {
            l.bulb.visible = beaconOn;
            l.halo.visible = beaconOn;
            if (beaconOn) {
              (l.bulb.material as THREE.MeshBasicMaterial).opacity = 0.35 + 0.65 * beaconPulse;
              (l.halo.material as THREE.SpriteMaterial).opacity = beaconPulse * THREE.MathUtils.lerp(0.7, 0.96, dayNight);
              l.halo.scale.setScalar(l.baseHaloScale * (0.4 + 0.7 * beaconPulse) * nightBoost);
            }
          }
        }
      } else {
        for (const l of lights) {
          if (l.kind === "strobe" || l.kind === "beacon") {
            l.bulb.visible = true;
            l.halo.visible = true;
            (l.bulb.material as THREE.MeshBasicMaterial).opacity = 0.8;
            (l.halo.material as THREE.SpriteMaterial).opacity = 0.55;
          }
        }
      }
      applyNightState(dayNight);
    },
    setAnimated(value: boolean) {
      animated = value;
    },
    getHitMesh() {
      return hitMesh;
    },
    getWorldPosition(target: THREE.Vector3) {
      return rig.getWorldPosition(target);
    },
    beginDrag() {
      dragging = true;
      dragTargetX = basePose.x + dragOffsetX;
      dragTargetY = basePose.y + dragOffsetY;
      dragVelX = 0;
      dragVelY = 0;
    },
    dragToWorld(worldX: number, worldY: number, dt: number) {
      dragging = true;
      dragTargetX = worldX;
      dragTargetY = worldY;
      applyPose(basePose, dt);
    },
    endDrag() {
      dragging = false;
    },
    isInteracting() {
      return dragging || Math.abs(dragOffsetX) > 0.004 || Math.abs(dragOffsetY) > 0.004;
    },
    dispose() {
      disposed = true;
      scene.remove(rig);
      for (const d of disposables) d.dispose();
    },
  };
}
