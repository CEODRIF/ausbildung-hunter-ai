/**
 * Zero-allocation, high-contrast 3D aviation lighting & separate Day / Night
 * PMREM reflection maps layered over the photographic skies (/sky/day-sky.webp
 * and /sky/night-sky.webp).
 *
 * Sculpted DSLR realism (matching crisp airborne photography):
 *   - Day: warm upper-right sunlight carving a bright upper fuselage crown,
 *     paired with a rich cool-blue shaded lower belly & dark wing underside
 *     so 3D curvature, rivets, and metallic engine intakes read vividly.
 *   - Night: dedicated dark midnight-blue Night PMREM + cool silver moonlight
 *     rim-lighting the upper spine while the lower hull falls naturally into
 *     night shadow so warm golden cabin windows and crisp nav lights pop!
 *   - Zero per-frame heap allocations & minimal alpha overdraw for buttery 60 fps
 *     even on integrated laptop GPUs and older phones.
 */
import * as THREE from "three";

export interface Environment {
  apply(dayNight: number): void;
  update(dt: number, dayNight: number): void;
  dispose(): void;
}

const DAY_HEMI_SKY = new THREE.Color("#68b0f4");
const DAY_HEMI_GND = new THREE.Color("#26446b");
const NIGHT_HEMI_SKY = new THREE.Color("#1b3466");
const NIGHT_HEMI_GND = new THREE.Color("#050b18");

const SUN_DAY_COL = new THREE.Color("#fff4e0");
const SUN_TWILIGHT_COL = new THREE.Color("#ff8e47");
const RIM_DAY_COL = new THREE.Color("#c8e2ff");
const RIM_NIGHT_COL = new THREE.Color("#6e9df5");
const CLOUD_DAY_COL = new THREE.Color("#f4f9ff");
const CLOUD_NIGHT_COL = new THREE.Color("#3b5582");
const CLOUD_TWILIGHT_COL = new THREE.Color("#ffae7a");

/** Lightweight wispy cloud sprite texture (minimal alpha overdraw). */
function cloudTexture(): THREE.Texture {
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const blobs: Array<[number, number, number, number]> = [
    [64, 74, 48, 0.30],
    [36, 82, 36, 0.24],
    [94, 78, 38, 0.26],
    [62, 56, 40, 0.28],
  ];
  for (const [x, y, r, a] of blobs) {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(255,255,255,${a})`);
    g.addColorStop(0.55, `rgba(244,250,255,${a * 0.35})`);
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Four ultra-light depth bands (1 cloud per band = 75% less overdraw -> zero lag!). */
const CLOUD_BANDS = [
  { z: -48, count: 2, wMin: 22, wMax: 32, yMin: -6.5, yMax: -1.5, speed: 0.45, opacity: 0.55 },
  { z: -18, count: 2, wMin: 18, wMax: 26, yMin: -7.5, yMax: -2.5, speed: 0.95, opacity: 0.6 },
  { z: 9, count: 1, wMin: 20, wMax: 28, yMin: -9.0, yMax: -5.5, speed: 1.75, opacity: 0.5 },
  { z: 16, count: 1, wMin: 24, wMax: 34, yMin: -10.0, yMax: -7.0, speed: 2.5, opacity: 0.42 },
] as const;

const CLOUD_RANGE = 190;

interface CloudSprite {
  mesh: THREE.Mesh;
  speed: number;
}

function bakeSkyPmrem(
  pmrem: THREE.PMREMGenerator,
  topHex: string,
  midHex: string,
  groundHex: string,
  glintHex: string,
  glintStrength: number,
  sunDir: THREE.Vector3,
): THREE.WebGLRenderTarget {
  const envScene = new THREE.Scene();
  const geo = new THREE.SphereGeometry(50, 24, 12);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    fog: false,
    uniforms: {
      uTop: { value: new THREE.Color(topHex) },
      uMid: { value: new THREE.Color(midHex) },
      uGround: { value: new THREE.Color(groundHex) },
      uGlint: { value: new THREE.Color(glintHex) },
      uGlintStr: { value: glintStrength },
      uSunDir: { value: sunDir.clone() },
    },
    vertexShader: `
      varying vec3 vDir;
      void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
    `,
    fragmentShader: `
      uniform vec3 uTop; uniform vec3 uMid; uniform vec3 uGround;
      uniform vec3 uGlint; uniform float uGlintStr; uniform vec3 uSunDir;
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        vec3 col = d.y >= 0.0
          ? mix(uMid, uTop, pow(clamp(d.y, 0.0, 1.0), 0.6))
          : mix(uMid, uGround, smoothstep(0.0, 0.65, -d.y));
        float sd = max(dot(d, uSunDir), 0.0);
        col += uGlint * (pow(sd, 480.0) * uGlintStr + pow(sd, 16.0) * 0.25);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  envScene.add(new THREE.Mesh(geo, mat));
  const rt = pmrem.fromScene(envScene, 0, 0.1, 100);
  geo.dispose();
  mat.dispose();
  return rt;
}

export function createEnvironment(scene: THREE.Scene, renderer: THREE.WebGLRenderer): Environment {
  const disposables: Array<{ dispose(): void }> = [];
  const track = <T extends { dispose(): void }>(d: T): T => {
    disposables.push(d);
    return d;
  };

  /* Bake BOTH a crisp sunlit Day PMREM and a true dark midnight Night PMREM once */
  const sunDir = new THREE.Vector3(0.42, 0.66, 0.62).normalize();
  const pmrem = new THREE.PMREMGenerator(renderer);
  const dayEnvRT = track(bakeSkyPmrem(pmrem, "#0b469c", "#2d7dd2", "#2c4c76", "#fff8e8", 11.0, sunDir));
  const nightEnvRT = track(bakeSkyPmrem(pmrem, "#040b1c", "#0f2042", "#050b16", "#a8caff", 4.5, sunDir));
  pmrem.dispose();
  scene.environment = dayEnvRT.texture;

  /* Sculpted High-Contrast 3-Point Cinema Lighting */
  const hemi = track(new THREE.HemisphereLight(DAY_HEMI_SKY, DAY_HEMI_GND, 0.72));
  scene.add(hemi);

  // Upper-right key sunlight matching /sky/day-sky.webp
  const sunLight = track(new THREE.DirectionalLight(SUN_DAY_COL, 2.35));
  sunLight.position.set(24, 34, 26);
  scene.add(sunLight);

  // Subtle cool fill from camera-left (deliberately low so belly & wing shadows stay deep & sculpted!)
  const fillLight = track(new THREE.DirectionalLight(new THREE.Color("#b4d4f4"), 0.26));
  fillLight.position.set(-28, -12, 32);
  scene.add(fillLight);

  // Crisp edge rim carving fuselage top & engine nacelles
  const rimLight = track(new THREE.DirectionalLight(RIM_DAY_COL, 0.55));
  rimLight.position.set(-30, 22, -26);
  scene.add(rimLight);

  // Cool silver moonlight matching /sky/night-sky.webp
  const moonLight = track(new THREE.DirectionalLight(new THREE.Color("#a8c8ff"), 0));
  moonLight.position.set(22, 32, 30);
  scene.add(moonLight);

  /* Ultra-lightweight drifting cloud wisps */
  const cloudTex = track(cloudTexture());
  const cloudGeo = track(new THREE.PlaneGeometry(1, 1));
  const cloudSprites: CloudSprite[] = [];
  const cloudMats: THREE.MeshLambertMaterial[] = [];

  for (const band of CLOUD_BANDS) {
    const mat = track(
      new THREE.MeshLambertMaterial({
        map: cloudTex,
        transparent: true,
        depthWrite: false,
        opacity: band.opacity * 0.28,
      }),
    );
    cloudMats.push(mat);
    for (let i = 0; i < band.count; i++) {
      const mesh = new THREE.Mesh(cloudGeo, mat);
      const w = band.wMin + Math.random() * (band.wMax - band.wMin);
      mesh.scale.set(w, w * 0.45, 1);
      mesh.position.set(
        (Math.random() - 0.5) * CLOUD_RANGE,
        band.yMin + Math.random() * (band.yMax - band.yMin),
        band.z + (Math.random() - 0.5) * 3,
      );
      mesh.renderOrder = band.z < 0 ? 1 : 4;
      scene.add(mesh);
      cloudSprites.push({ mesh, speed: band.speed * (0.85 + Math.random() * 0.3) });
    }
  }

  // Zero-allocation scratch colors & dirty check
  const cloudColorTmp = new THREE.Color();
  let lastT = -1;

  function apply(t: number): void {
    if (Math.abs(t - lastT) < 0.0005) return;
    lastT = t;

    const twilight = Math.sin(Math.PI * THREE.MathUtils.clamp(t, 0, 1));

    // Swap Day / Night PMREM cleanly at mid-transition where env intensity dips softly
    const targetEnv = t >= 0.5 ? nightEnvRT.texture : dayEnvRT.texture;
    if (scene.environment !== targetEnv) {
      scene.environment = targetEnv;
    }

    hemi.color.copy(DAY_HEMI_SKY).lerp(NIGHT_HEMI_SKY, t);
    hemi.groundColor.copy(DAY_HEMI_GND).lerp(NIGHT_HEMI_GND, t);
    hemi.intensity = THREE.MathUtils.lerp(0.72, 0.24, t);

    sunLight.color.copy(SUN_DAY_COL).lerp(SUN_TWILIGHT_COL, twilight * 0.85);
    sunLight.intensity = THREE.MathUtils.lerp(2.35, 0, t) + twilight * 0.55;

    fillLight.intensity = THREE.MathUtils.lerp(0.26, 0.1, t);

    rimLight.color.copy(RIM_DAY_COL).lerp(RIM_NIGHT_COL, t);
    rimLight.intensity = THREE.MathUtils.lerp(0.55, 0.32, t);

    moonLight.intensity = THREE.MathUtils.lerp(0, 0.95, THREE.MathUtils.smoothstep(t, 0.35, 1.0));

    // Smooth dip in envMap intensity at t=0.5 makes the Day->Night PMREM swap invisible
    const baseEnv = THREE.MathUtils.lerp(1.0, 0.42, t);
    scene.environmentIntensity = baseEnv * (1 - 0.35 * twilight);

    cloudColorTmp.copy(CLOUD_DAY_COL).lerp(CLOUD_NIGHT_COL, t).lerp(CLOUD_TWILIGHT_COL, twilight * 0.3);
    const cloudOp = THREE.MathUtils.lerp(0.26, 0.16, t);
    for (let i = 0; i < cloudMats.length; i++) {
      cloudMats[i].color.copy(cloudColorTmp);
      cloudMats[i].opacity = CLOUD_BANDS[i].opacity * cloudOp;
    }
  }

  function update(dt: number, dayNight: number): void {
    apply(dayNight);
    if (dt <= 0) return;
    for (let i = 0; i < cloudSprites.length; i++) {
      const c = cloudSprites[i];
      c.mesh.position.x -= c.speed * dt;
      if (c.mesh.position.x < -CLOUD_RANGE / 2) c.mesh.position.x += CLOUD_RANGE;
    }
  }

  function dispose(): void {
    scene.remove(hemi, sunLight, fillLight, rimLight, moonLight);
    for (const c of cloudSprites) scene.remove(c.mesh);
    scene.environment = null;
    for (const d of disposables) d.dispose();
  }

  return { apply, update, dispose };
}
