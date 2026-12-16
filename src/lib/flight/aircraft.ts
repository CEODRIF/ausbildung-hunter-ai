/**
 * The flying aircraft: loads the NASA Boeing 777 GLB (public domain — see
 * public/models/airliner-LICENSE.txt for provenance) and upgrades it to
 * photorealistic aviation quality:
 *
 *   - Glossy clearcoat MeshPhysicalMaterial fuselage & wings (crisp sunlit
 *     white crown, cool sky-blue belly bounce, gleaming chrome engine intakes
 *     and leading edges),
 *   - Sleek AusbildungsWeg + German tricolor tail & winglet livery applied
 *     per-fragment (onBeforeCompile) so bands stay razor-sharp on sparse fin
 *     tessellation, plus high-DPI curved "AusbildungsWeg · GERMANY" fuselage
 *     branding + German flag + D-AUSB registration,
 *   - Full realistic working aviation lighting with additive glow halos &
 *     starburst flares: red port & green starboard nav lights, double-flashing
 *     white wingtip + tail strobes, flashing red top & belly anti-collision
 *     beacons, bright white wing-root landing/recognition lights, warm glowing
 *     night cabin & cockpit windows (GlassM), and a soft night tail floodlight,
 *   - Subtle twin high-altitude engine vapor contrails,
 *   - Interactive grab-and-drag flight physics: users can grab the 3D jet with
 *     mouse or touch, fly it anywhere across the sky with realistic velocity-
 *     driven pitch & wing bank, and watch it spring smoothly back onto its
 *     cruise path when released.
 *
 * Model space (NASA B777, metres): nose +Z, starboard +X, port −X, up +Y.
 * The root is oriented so the nose points world +X (flying left-to-right on
 * screen); the port side (−X) then faces the camera at world +Z.
 */
import * as THREE from "three";
import { flightPose, staticPose, type FlightPose } from "./path";

export interface Aircraft {
  /** Position/orientation from the flight path + interactive spring-return offset. */
  setFlightPose(elapsed: number, dt?: number): void;
  /** Fixed on-screen pose for prefers-reduced-motion. */
  setStaticPose(): void;
  /**
   * Advance light blinks, contrails, and apply the day/night lighting state.
   * With animated=false the strobe/beacon stay steadily lit (no flashing).
   */
  update(dt: number, dayNight: number): void;
  setAnimated(animated: boolean): void;
  /** Invisible generous proxy mesh attached to the airframe for mouse/touch Raycasting. */
  getHitMesh(): THREE.Mesh;
  /** Current world position of the aircraft rig (including active drag offset). */
  getWorldPosition(target: THREE.Vector3): THREE.Vector3;
  /** Begin dragging the aircraft from its current world position. */
  beginDrag(): void;
  /** Move the dragged aircraft smoothly to a world target (x, y) while keeping depth z. */
  dragToWorld(worldX: number, worldY: number, dt: number): void;
  /** Release the aircraft so spring-damper physics glide it back to its cruise path. */
  endDrag(): void;
  /** True while actively held by pointer or still springing back to path. */
  isInteracting(): boolean;
  dispose(): void;
}

/* 777 is 63.7 m long; scaled to the hero footprint (~39 m). */
const SCALE = 0.62;
const FUSELAGE_CENTERLINE_MODEL_Y = 0.445;
const TARGET_CENTER_Y = 3.76;
const OFFSET_Y = TARGET_CENTER_Y - FUSELAGE_CENTERLINE_MODEL_Y * SCALE;

/* Model-space anchors, measured from the 777 geometry (metres). */
const WINGTIP_STARBOARD = new THREE.Vector3(30.49, 2.18, -10.92); // green — starboard +X (far wing)
const WINGTIP_PORT = new THREE.Vector3(-30.49, 2.18, -10.92); // red — port −X (camera-side wing)
const WING_LANDING_PORT = new THREE.Vector3(-4.9, -0.35, 5.8);
const WING_LANDING_STARBOARD = new THREE.Vector3(4.9, -0.35, 5.8);
const FIN_TOP = new THREE.Vector3(0, 13.05, -29.9);
const BEACON_TOP = new THREE.Vector3(0, 4.02, 4.2);
const BEACON_BELLY = new THREE.Vector3(0, -2.85, -3.5);
const TAIL_CONE = new THREE.Vector3(0, 0.445, -32.0);
const ENGINE_PORT_EXHAUST = new THREE.Vector3(-9.7, -2.95, -5.8);
const ENGINE_STBD_EXHAUST = new THREE.Vector3(9.7, -2.95, -5.8);

const FUSELAGE_CENTER_Y = FUSELAGE_CENTERLINE_MODEL_Y;
const FUSELAGE_RADIUS = 3.24;
const DECAL_Z = 9.5;
const DECAL_ARC = 0.64;
const DECAL_LENGTH = 20.5;

const BASE_ORIENT = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.PI / 2, 0));

function makeFlareTexture(innerHex: string, midRgba: string, outerRgba: string, starburst = false): THREE.CanvasTexture {
  const size = 256;
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const ctx = c.getContext("2d")!;
  const half = size / 2;

  const g = ctx.createRadialGradient(half, half, 0, half, half, half);
  g.addColorStop(0, innerHex);
  g.addColorStop(0.14, innerHex);
  g.addColorStop(0.36, midRgba);
  g.addColorStop(0.7, outerRgba);
  g.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);

  if (starburst) {
    ctx.save();
    ctx.translate(half, half);
    for (let i = 0; i < 4; i++) {
      ctx.rotate(Math.PI / 4);
      const rg = ctx.createLinearGradient(-half * 0.92, 0, half * 0.92, 0);
      rg.addColorStop(0, "rgba(255,255,255,0)");
      rg.addColorStop(0.45, "rgba(255,255,255,0.45)");
      rg.addColorStop(0.5, "rgba(255,255,255,0.95)");
      rg.addColorStop(0.55, "rgba(255,255,255,0.45)");
      rg.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = rg;
      ctx.fillRect(-half * 0.92, -2.2, half * 1.84, 4.4);
    }
    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeContrailTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 64;
  const ctx = c.getContext("2d")!;
  const gx = ctx.createLinearGradient(0, 0, 256, 0);
  gx.addColorStop(0, "rgba(255,255,255,0)");
  gx.addColorStop(0.12, "rgba(245,250,255,0.28)");
  gx.addColorStop(0.55, "rgba(235,244,255,0.12)");
  gx.addColorStop(1, "rgba(235,244,255,0)");
  ctx.fillStyle = gx;
  ctx.fillRect(0, 0, 256, 64);

  // Soft vertical edge fade
  ctx.globalCompositeOperation = "destination-in";
  const gy = ctx.createLinearGradient(0, 0, 0, 64);
  gy.addColorStop(0, "rgba(0,0,0,0)");
  gy.addColorStop(0.5, "rgba(0,0,0,1)");
  gy.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = gy;
  ctx.fillRect(0, 0, 256, 64);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * High-DPI fuselage branding decal hugging the port (-X) side:
 * crisp "AusbildungsWeg" aviation wordmark, stylized rising-steps mark,
 * subtle "GERMANY" + German flag + D-AUSB registration.
 */
function makeDecalTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 2048;
  const ctx = canvas.getContext("2d")!;
  ctx.clearRect(0, 0, 512, 2048);

  // Rotate -90° so drawing runs along fuselage Z (tail -> nose = left -> right)
  ctx.save();
  ctx.translate(256, 1024);
  ctx.rotate(-Math.PI / 2);

  // Sleek subtle teal-navy aerodynamic fuselage cheatline below the windows
  const stripeGrad = ctx.createLinearGradient(-920, 0, 920, 0);
  stripeGrad.addColorStop(0, "rgba(10,36,68,0.88)");
  stripeGrad.addColorStop(0.55, "rgba(13,148,136,0.88)");
  stripeGrad.addColorStop(1, "rgba(23,164,94,0.0)");
  ctx.fillStyle = stripeGrad;
  ctx.fillRect(-920, 96, 1780, 18);

  // Crisp gold hairline accent above the teal stripe
  ctx.fillStyle = "rgba(236,186,44,0.75)";
  ctx.fillRect(-860, 88, 1620, 5);

  // Rising-steps brand mark (mini emblem) to the left of the wordmark
  ctx.fillStyle = "#0b2a52";
  ctx.fillRect(-520, -28, 36, 16);
  ctx.fillStyle = "#0d9488";
  ctx.fillRect(-488, -46, 36, 16);
  ctx.fillStyle = "#17a45e";
  ctx.fillRect(-456, -64, 36, 16);

  // Crisp "AusbildungsWeg" wordmark painted above the cabin windows
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.font = "800 108px 'Plus Jakarta Sans', 'Segoe UI', Arial, Helvetica, sans-serif";
  ctx.fillStyle = "#0a2242";
  const leftWord = "Ausbildungs";
  const leftW = ctx.measureText(leftWord).width;
  const startX = -396;
  ctx.fillText(leftWord, startX, -38);
  ctx.fillStyle = "#0a9688";
  ctx.fillText("Weg", startX + leftW, -38);

  // Subtle crisp "GERMANY" + German flag badge + registration D-AUSB near rear
  const flagX = -860;
  const flagY = -62;
  const fw = 76;
  const fh = 15;
  ctx.fillStyle = "#14161a";
  ctx.fillRect(flagX, flagY, fw, fh);
  ctx.fillStyle = "#d41c24";
  ctx.fillRect(flagX, flagY + fh, fw, fh);
  ctx.fillStyle = "#f4c41c";
  ctx.fillRect(flagX, flagY + fh * 2, fw, fh);

  ctx.font = "700 34px 'Arial Narrow', Arial, Helvetica, sans-serif";
  ctx.fillStyle = "#18283e";
  ctx.fillText("GERMANY · D-AUSB", flagX + fw + 18, flagY + 24);

  ctx.restore();

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/**
 * Photorealistic German + AusbildungsWeg tail & winglet livery applied per-fragment
 * so stripes and curves stay razor-sharp on sparse fin tessellation, upgraded to
 * glossy aviation clearcoat MeshPhysicalMaterial matching crisp sunlight photography.
 */
function upgradeAirframePaint(material: THREE.Material): THREE.MeshPhysicalMaterial | null {
  const std = material as THREE.MeshStandardMaterial;
  if (!std.isMeshStandardMaterial) return null;

  const phys = new THREE.MeshPhysicalMaterial({
    name: std.name,
    color: new THREE.Color("#f6f9fc"),
    map: std.map,
    normalMap: std.normalMap,
    normalScale: std.normalScale ? std.normalScale.clone() : new THREE.Vector2(1, 1),
    roughnessMap: std.roughnessMap,
    metalnessMap: std.metalnessMap,
    aoMap: std.aoMap,
    roughness: 0.24,
    metalness: 0.08,
    clearcoat: 1.0,
    clearcoatRoughness: 0.07,
    reflectivity: 0.9,
    envMapIntensity: 1.55,
  });

  phys.customProgramCacheKey = () => `photoreal-german-livery-${phys.name}`;
  const LV = "varying vec3 vObjPos;\nvarying vec3 vObjNrm;\n";
  phys.onBeforeCompile = (shader: THREE.WebGLProgramParametersWithUniforms) => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\n" + LV)
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvObjPos = position;\nvObjNrm = normal;");
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        "#include <common>\n" +
          LV +
          `vec3 germanFinColor(float t, float zPos){
            // Top German tricolor accent band near fin tip (black / red / gold)
            if(t >= 0.88) return vec3(0.07, 0.08, 0.10);
            if(t >= 0.81) return vec3(0.84, 0.11, 0.14);
            if(t >= 0.74) return vec3(0.95, 0.76, 0.12);
            // Sleek diagonal navy & emerald-teal modern airline tail sweep
            float diag = t * 0.75 + clamp((-zPos - 14.0) / 18.0, 0.0, 1.0) * 0.45;
            vec3 navy = vec3(0.04, 0.13, 0.26);
            vec3 teal = vec3(0.05, 0.56, 0.52);
            vec3 emerald = vec3(0.09, 0.68, 0.42);
            if(diag > 0.72) return mix(teal, emerald, smoothstep(0.72, 1.05, diag));
            return mix(navy, teal, smoothstep(0.32, 0.72, diag));
          }
          vec3 wingletColor(float t){
            if(t >= 0.6667) return vec3(0.08, 0.09, 0.11);
            if(t >= 0.3333) return vec3(0.84, 0.11, 0.15);
            return vec3(0.95, 0.76, 0.12);
          }\n`,
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        {
          // Lift base white airframe paint cleanly (like crisp DSLR aviation photography)
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.95, 0.97, 0.99), 0.38);
          float ax = abs(vObjPos.x);
          bool fin = (ax < 3.6 && vObjPos.y > 2.8 && vObjPos.z < -8.0 && vObjNrm.y < 0.5);
          bool wl  = (ax > 23.0 && vObjPos.y > 1.4 && vObjNrm.y < 0.6);
          bool bellySweep = (ax < 3.5 && vObjPos.y < -1.15 && vObjPos.z < 22.0);
          if (fin) {
            float t = clamp((vObjPos.y - 3.6) / 9.45, 0.0, 1.0);
            diffuseColor.rgb = germanFinColor(t, vObjPos.z);
          } else if (wl) {
            float t = clamp((vObjPos.y - 1.5) / 4.0, 0.0, 1.0);
            diffuseColor.rgb = wingletColor(t);
          } else if (bellySweep) {
            // Sleek dark-navy lower belly contour matching real airline fuselages
            float b = smoothstep(-1.15, -1.65, vObjPos.y);
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.05, 0.14, 0.27), b * 0.92);
          }
        }`,
      );
  };

  std.dispose();
  return phys;
}

export async function loadAircraft(scene: THREE.Scene, url: string): Promise<Aircraft> {
  const { GLTFLoader } = await import("three/examples/jsm/loaders/GLTFLoader.js");
  const gltf = await new GLTFLoader().loadAsync(url);

  const rig = new THREE.Group();
  const model = gltf.scene;
  model.scale.setScalar(SCALE);
  model.position.y = OFFSET_Y;
  rig.add(model);

  const windowMats: THREE.MeshStandardMaterial[] = [];
  const paintMats: THREE.MeshPhysicalMaterial[] = [];
  const disposables: Array<{ dispose(): void }> = [];

  model.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (!mesh.isMesh) return;
    const isArray = Array.isArray(mesh.material);
    const mats = Array.isArray(mesh.material) ? [...mesh.material] : [mesh.material];
    let changed = false;

    for (let i = 0; i < mats.length; i++) {
      const m = mats[i];
      if (!m) continue;
      if (m.name === "GlassM") {
        const sm = m as THREE.MeshStandardMaterial;
        sm.color = new THREE.Color("#0b1628");
        sm.roughness = 0.06;
        sm.metalness = 0.32;
        sm.emissive = new THREE.Color("#ffb85c");
        sm.emissiveIntensity = 0;
        sm.envMapIntensity = 1.6;
        windowMats.push(sm);
      } else if (m.name === "PaintM" || m.name === "PaintPM") {
        const upgraded = upgradeAirframePaint(m);
        if (upgraded) {
          mats[i] = upgraded;
          paintMats.push(upgraded);
          disposables.push(upgraded);
          changed = true;
        }
      } else if (m.name === "MetalM" || m.name === "MetalPM") {
        const sm = m as THREE.MeshStandardMaterial;
        sm.metalness = 0.92;
        sm.roughness = 0.18;
        sm.envMapIntensity = 1.85;
      }
    }

    if (changed) {
      mesh.material = isArray ? mats : mats[0];
    }
  });

  /* Invisible generous hit-proxy mesh for effortless mouse & mobile finger grabbing */
  const hitGeo = new THREE.BoxGeometry(44, 16, 66);
  const hitMat = new THREE.MeshBasicMaterial({ visible: false });
  const hitMesh = new THREE.Mesh(hitGeo, hitMat);
  hitMesh.position.set(0, 3.0, 0);
  model.add(hitMesh);
  disposables.push(hitGeo, hitMat);

  /* Realistic aviation navigation, strobe, beacon & landing lights with lens-flare halos */
  const INV = 1 / SCALE;
  const redFlare = makeFlareTexture("#ffffff", "rgba(255,42,58,0.85)", "rgba(255,20,38,0.18)");
  const greenFlare = makeFlareTexture("#ffffff", "rgba(38,255,118,0.85)", "rgba(18,230,96,0.18)");
  const whiteStrobeFlare = makeFlareTexture("#ffffff", "rgba(232,245,255,0.92)", "rgba(190,224,255,0.22)", true);
  const landingFlare = makeFlareTexture("#fffdf5", "rgba(255,244,208,0.85)", "rgba(255,228,168,0.16)", true);
  disposables.push(redFlare, greenFlare, whiteStrobeFlare, landingFlare);

  type LightKind = "steady" | "strobe" | "beacon" | "landing";
  const lights: Array<{
    bulb: THREE.Mesh;
    halo: THREE.Sprite;
    baseHaloScale: number;
    kind: LightKind;
  }> = [];

  const bulbGeo = new THREE.SphereGeometry(1, 10, 10);
  disposables.push(bulbGeo);

  const addAviationLight = (
    pos: THREE.Vector3,
    color: number,
    flareTex: THREE.CanvasTexture,
    kind: LightKind,
    bulbSize: number,
    haloSize: number,
  ) => {
    const bulbMat = new THREE.MeshBasicMaterial({ color, toneMapped: false, transparent: true });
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
      opacity: 0.9,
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

  // Authentic commercial jet light placement
  addAviationLight(WINGTIP_PORT, 0xff283e, redFlare, "steady", 0.22, 2.8); // Red port wingtip
  addAviationLight(WINGTIP_STARBOARD, 0x26ff74, greenFlare, "steady", 0.22, 2.8); // Green starboard wingtip
  addAviationLight(WINGTIP_PORT.clone().add(new THREE.Vector3(0, 0.55, -0.4)), 0xffffff, whiteStrobeFlare, "strobe", 0.24, 5.2);
  addAviationLight(WINGTIP_STARBOARD.clone().add(new THREE.Vector3(0, 0.55, -0.4)), 0xffffff, whiteStrobeFlare, "strobe", 0.24, 5.2);
  addAviationLight(FIN_TOP, 0xffffff, whiteStrobeFlare, "strobe", 0.22, 4.4);
  addAviationLight(BEACON_TOP, 0xff1f30, redFlare, "beacon", 0.22, 4.2);
  addAviationLight(BEACON_BELLY, 0xff1f30, redFlare, "beacon", 0.22, 4.2);
  addAviationLight(TAIL_CONE, 0xfff8eb, landingFlare, "steady", 0.18, 2.2);
  addAviationLight(WING_LANDING_PORT, 0xfff8e2, landingFlare, "landing", 0.24, 4.0);
  addAviationLight(WING_LANDING_STARBOARD, 0xfff8e2, landingFlare, "landing", 0.24, 4.0);

  // Soft tail logo illumination light (only turns on at night so the tail fin glows realistically!)
  const tailFlood = new THREE.PointLight(0xdcebff, 0, 26, 1.4);
  tailFlood.position.set(-7.5, 6.5, -24.5);
  model.add(tailFlood);

  /* Subtle twin engine vapor contrails behind the turbofan exhausts */
  const contrailTex = makeContrailTexture();
  const contrailGeo = new THREE.PlaneGeometry(34, 2.6);
  const contrailMat = new THREE.MeshBasicMaterial({
    map: contrailTex,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  for (const exhaust of [ENGINE_PORT_EXHAUST, ENGINE_STBD_EXHAUST]) {
    const trail = new THREE.Mesh(contrailGeo, contrailMat);
    trail.position.set(exhaust.x, exhaust.y, exhaust.z - 17.5);
    trail.rotation.y = Math.PI / 2;
    trail.renderOrder = 3;
    model.add(trail);
  }
  disposables.push(contrailTex, contrailGeo, contrailMat);

  /* Curved "AusbildungsWeg" + "GERMANY · D-AUSB" decal on the port fuselage */
  const decalTex = makeDecalTexture();
  const decalGeo = new THREE.CylinderGeometry(
    FUSELAGE_RADIUS,
    FUSELAGE_RADIUS,
    DECAL_LENGTH,
    28,
    1,
    true,
    -Math.PI / 2 - DECAL_ARC / 2,
    DECAL_ARC,
  );
  const decalMat = new THREE.MeshStandardMaterial({
    map: decalTex,
    transparent: true,
    opacity: 0.98,
    roughness: 0.22,
    metalness: 0.05,
    side: THREE.FrontSide,
    depthWrite: false,
  });
  const decal = new THREE.Mesh(decalGeo, decalMat);
  decal.position.set(0, FUSELAGE_CENTER_Y, DECAL_Z);
  decal.rotation.x = Math.PI / 2;
  decal.renderOrder = 5;
  model.add(decal);
  disposables.push(decalGeo, decalMat, decalTex);

  scene.add(rig);

  /* Flight + interactive grab-and-drag spring-damper state */
  const orientation = new THREE.Quaternion();
  const euler = new THREE.Euler(0, 0, 0, "YZX");
  // Start gracefully entering the visible left-center sky on initial page load
  const phase = 5.5 + Math.random() * 2.5;
  let animated = true;
  let strobeClock = 0;
  let beaconClock = 0;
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
      // Smoothly pull aircraft to pointer world target with aerodynamic tilt!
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
      const targetPitch = THREE.MathUtils.clamp(dragVelY * 0.022, -0.38, 0.38);
      const targetBank = THREE.MathUtils.clamp(-dragVelX * 0.018 + dragVelY * 0.008, -0.48, 0.48);
      const targetYaw = THREE.MathUtils.clamp(-dragVelX * 0.012, -0.32, 0.32);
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
      // Critically-damped spring return back onto the live flight path!
      const stepDt = dt > 0 ? dt : 0.016;
      const decay = Math.exp(-4.2 * stepDt);
      const prevX = dragOffsetX;
      const prevY = dragOffsetY;
      dragOffsetX *= decay;
      dragOffsetY *= decay;
      const retVelX = (dragOffsetX - prevX) / stepDt;
      const retVelY = (dragOffsetY - prevY) / stepDt;
      // Gently bank back into the return glide, then level cleanly
      const retPitch = THREE.MathUtils.clamp(retVelY * 0.016, -0.26, 0.26);
      const retBank = THREE.MathUtils.clamp(-retVelX * 0.012, -0.30, 0.30);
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

  function setNight(dayNight: number): void {
    const glow = 1.35 * THREE.MathUtils.smoothstep(dayNight, 0.25, 0.82);
    for (const m of windowMats) m.emissiveIntensity = glow;

    // Subtle night ambient emissive lift on fuselage paint & decal so branding stays legible under moonlight
    const paintEnv = THREE.MathUtils.lerp(1.55, 0.65, dayNight);
    for (const pm of paintMats) pm.envMapIntensity = paintEnv;
    decalMat.emissive.setHex(0x88b2e8);
    decalMat.emissiveIntensity = 0.14 * dayNight;
    tailFlood.intensity = 18 * THREE.MathUtils.smoothstep(dayNight, 0.35, 0.9);
    contrailMat.opacity = THREE.MathUtils.lerp(0.42, 0.16, dayNight);

    // Steady & landing lights brighten vividly against the night sky
    const haloBoost = 1 + 0.55 * dayNight;
    for (const l of lights) {
      if (l.kind === "steady" || l.kind === "landing") {
        l.halo.scale.setScalar(l.baseHaloScale * haloBoost);
        (l.halo.material as THREE.SpriteMaterial).opacity =
          l.kind === "landing" ? THREE.MathUtils.lerp(0.55, 1.0, dayNight) : THREE.MathUtils.lerp(0.68, 1.0, dayNight);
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
        strobeClock = (strobeClock + dt) % 1.15;
        beaconClock = (beaconClock + dt) % 1.3;
        // Authentic Boeing double-flash white strobe & rotating red beacon pulse
        const strobeOn = strobeClock < 0.065 || (strobeClock > 0.14 && strobeClock < 0.205);
        const beaconPulse = beaconClock < 0.14 ? Math.sin((beaconClock / 0.14) * Math.PI) : 0;
        const nightBoost = 1 + 0.45 * dayNight;

        for (const l of lights) {
          if (l.kind === "strobe") {
            const op = strobeOn ? 1 : 0;
            (l.bulb.material as THREE.MeshBasicMaterial).opacity = op;
            (l.halo.material as THREE.SpriteMaterial).opacity = strobeOn ? 0.95 : 0;
            l.halo.scale.setScalar(l.baseHaloScale * (strobeOn ? nightBoost : 0.01));
          } else if (l.kind === "beacon") {
            (l.bulb.material as THREE.MeshBasicMaterial).opacity = 0.25 + 0.75 * beaconPulse;
            (l.halo.material as THREE.SpriteMaterial).opacity = beaconPulse * 0.95;
            l.halo.scale.setScalar(l.baseHaloScale * (0.35 + 0.85 * beaconPulse) * nightBoost);
          }
        }
      } else {
        for (const l of lights) {
          if (l.kind === "strobe" || l.kind === "beacon") {
            (l.bulb.material as THREE.MeshBasicMaterial).opacity = 0.8;
            (l.halo.material as THREE.SpriteMaterial).opacity = 0.65;
          }
        }
      }
      setNight(dayNight);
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
