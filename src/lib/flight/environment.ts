/**
 * Physically-matched 3D lighting, IBL reflections, and atmospheric depth wisps
 * layered over the photographic Day & Night skies (/sky/day-sky.webp and
 * /sky/night-sky.webp).
 *
 * Because the WebGL canvas is transparent (`alpha: true`), the photographic
 * skies stay razor-sharp at native Retina/4K display resolution on every device,
 * while Three.js focuses 100% of its GPU budget on:
 *   - realistic PMREM sky-matched reflections on the clearcoat Boeing 777,
 *   - 3-point cinema sunlight (Day) ↔ cool silver moonlight (Night) with a warm
 *     golden-hour sunset/sunrise raking light during the ~2 s transition,
 *   - bright cloud-bounce underfill mimicking sunlit cumulus below the wings,
 *   - subtle drifting translucent cloud wisps across 4 depth bands (2 behind,
 *     2 low in front of the aircraft) and delicate twinkling star glints at night.
 */
import * as THREE from "three";

export interface Environment {
  /** Apply a full day/night state (dayNight: 0 = day, 1 = night). */
  apply(dayNight: number): void;
  /** Advance continuous motion (cloud drift, star shimmer). */
  update(dt: number, dayNight: number, elapsed: number): void;
  dispose(): void;
}

interface Palette {
  hemiSky: THREE.Color;
  hemiGround: THREE.Color;
  hemiIntensity: number;
  sunIntensity: number;
  underBounceIntensity: number;
  rimIntensity: number;
  moonIntensity: number;
  cloud: THREE.Color;
  cloudOpacity: number;
  envIntensity: number;
}

const DAY: Palette = {
  hemiSky: new THREE.Color("#5da8f2"),
  hemiGround: new THREE.Color("#e8f2fc"),
  hemiIntensity: 1.25,
  sunIntensity: 3.1,
  underBounceIntensity: 1.1,
  rimIntensity: 0.75,
  moonIntensity: 0,
  cloud: new THREE.Color("#ffffff"),
  cloudOpacity: 0.34,
  envIntensity: 1.25,
};

const NIGHT: Palette = {
  hemiSky: new THREE.Color("#2b4b82"),
  hemiGround: new THREE.Color("#14223c"),
  hemiIntensity: 0.55,
  sunIntensity: 0,
  underBounceIntensity: 0.28,
  rimIntensity: 0.45,
  moonIntensity: 1.45,
  cloud: new THREE.Color("#4a6696"),
  cloudOpacity: 0.22,
  envIntensity: 0.38,
};

const SUN_DAY_COLOR = new THREE.Color("#fff5e2");
const SUN_TWILIGHT_COLOR = new THREE.Color("#ff8e47");
const RIM_DAY_COLOR = new THREE.Color("#d8ecff");
const RIM_NIGHT_COLOR = new THREE.Color("#8ab4ff");

function lerpPalette(t: number): Palette {
  return {
    hemiSky: DAY.hemiSky.clone().lerp(NIGHT.hemiSky, t),
    hemiGround: DAY.hemiGround.clone().lerp(NIGHT.hemiGround, t),
    hemiIntensity: THREE.MathUtils.lerp(DAY.hemiIntensity, NIGHT.hemiIntensity, t),
    sunIntensity: THREE.MathUtils.lerp(DAY.sunIntensity, NIGHT.sunIntensity, t),
    underBounceIntensity: THREE.MathUtils.lerp(DAY.underBounceIntensity, NIGHT.underBounceIntensity, t),
    rimIntensity: THREE.MathUtils.lerp(DAY.rimIntensity, NIGHT.rimIntensity, t),
    moonIntensity: THREE.MathUtils.lerp(DAY.moonIntensity, NIGHT.moonIntensity, t),
    cloud: DAY.cloud.clone().lerp(NIGHT.cloud, t),
    cloudOpacity: THREE.MathUtils.lerp(DAY.cloudOpacity, NIGHT.cloudOpacity, t),
    envIntensity: THREE.MathUtils.lerp(DAY.envIntensity, NIGHT.envIntensity, t),
  };
}

/** Soft organic wispy cloud sprite texture (subtle atmospheric drift over photographic sky). */
function cloudTexture(): THREE.Texture {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const blobs: Array<[number, number, number, number]> = [
    [128, 146, 98, 0.36],
    [72, 162, 74, 0.30],
    [186, 156, 78, 0.32],
    [124, 114, 82, 0.34],
    [50, 140, 50, 0.22],
    [206, 134, 52, 0.24],
    [152, 102, 56, 0.26],
  ];
  for (const [x, y, r, a] of blobs) {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(255,255,255,${a})`);
    g.addColorStop(0.5, `rgba(244,250,255,${a * 0.45})`);
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Crisp pinpoint star glint texture for subtle live twinkling over night sky. */
function starGlintTexture(): THREE.Texture {
  const size = 64;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const half = size / 2;
  const g = ctx.createRadialGradient(half, half, 0, half, half, half);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(0.22, "rgba(220,236,255,0.75)");
  g.addColorStop(0.55, "rgba(180,210,255,0.18)");
  g.addColorStop(1, "rgba(180,210,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Four subtle cloud depth bands: two behind, two low in front of the aircraft. */
const CLOUD_BANDS = [
  { z: -48, count: 6, wMin: 22, wMax: 36, yMin: -6.5, yMax: 2.0, speed: 0.5, opacity: 0.72 },
  { z: -18, count: 5, wMin: 18, wMax: 28, yMin: -7.5, yMax: 0.5, speed: 1.05, opacity: 0.78 },
  { z: 9, count: 4, wMin: 20, wMax: 34, yMin: -8.5, yMax: -3.5, speed: 1.85, opacity: 0.68 },
  { z: 16, count: 4, wMin: 26, wMax: 42, yMin: -9.5, yMax: -5.5, speed: 2.75, opacity: 0.55 },
] as const;

const CLOUD_RANGE = 200;

interface CloudSprite {
  mesh: THREE.Mesh;
  speed: number;
}

export function createEnvironment(scene: THREE.Scene, renderer: THREE.WebGLRenderer): Environment {
  const disposables: Array<{ dispose(): void }> = [];
  const track = <T extends { dispose(): void }>(d: T): T => {
    disposables.push(d);
    return d;
  };

  /* Sky-matched PMREM image-based lighting (gives the 777 clearcoat realistic
   * deep-blue zenith reflection, bright upper-right solar glint, and bright
   * white cumulus cloud bounce from below — matching crisp aviation DSLR photos). */
  const sunDir = new THREE.Vector3(0.45, 0.62, 0.64).normalize();
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  const envGeo = track(new THREE.SphereGeometry(50, 32, 16));
  const envMat = track(
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      fog: false,
      uniforms: {
        uTop: { value: new THREE.Color("#0d4ea8") },
        uMid: { value: new THREE.Color("#2e86de") },
        uCloudBounce: { value: new THREE.Color("#e8f3fc") },
        uSunDir: { value: sunDir.clone() },
      },
      vertexShader: `
        varying vec3 vDir;
        void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
      `,
      fragmentShader: `
        uniform vec3 uTop; uniform vec3 uMid; uniform vec3 uCloudBounce; uniform vec3 uSunDir;
        varying vec3 vDir;
        void main() {
          vec3 d = normalize(vDir);
          vec3 col = d.y >= 0.0
            ? mix(uMid, uTop, pow(clamp(d.y, 0.0, 1.0), 0.65))
            : mix(uMid, uCloudBounce, smoothstep(0.0, 0.55, -d.y));
          // Crisp solar highlight + soft warm halo for fuselage clearcoat reflection
          float sd = max(dot(d, uSunDir), 0.0);
          col += vec3(1.0, 0.97, 0.88) * (pow(sd, 520.0) * 14.0 + pow(sd, 18.0) * 0.45);
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    }),
  );
  envScene.add(new THREE.Mesh(envGeo, envMat));
  const envRT = pmrem.fromScene(envScene, 0, 0.1, 100);
  pmrem.dispose();
  scene.environment = envRT.texture;
  track(envRT);

  /* Live twinkling foreground star glints (only visible in Dark Mode) */
  const starTex = track(starGlintTexture());
  function starGroup(count: number, size: number, color: string): THREE.Points {
    const pos = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const x = (Math.random() - 0.5) * 165;
      const y = -6 + Math.random() * 58;
      const z = -95 - Math.random() * 35;
      pos[i * 3] = x;
      pos[i * 3 + 1] = y;
      pos[i * 3 + 2] = z;
    }
    const geo = track(new THREE.BufferGeometry());
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    const mat = track(
      new THREE.PointsMaterial({
        map: starTex,
        color: new THREE.Color(color),
        size,
        sizeAttenuation: true,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        fog: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    const points = new THREE.Points(geo, mat);
    points.renderOrder = -4;
    scene.add(points);
    return points;
  }
  const starsBright = starGroup(85, 1.15, "#ffffff");
  const starsFaint = starGroup(65, 0.72, "#bfd4ff");

  /* 3-Point Cinema Aircraft Lighting (Day Sun ↔ Golden Hour ↔ Night Moon) */
  const hemi = track(new THREE.HemisphereLight(DAY.hemiSky, DAY.hemiGround, DAY.hemiIntensity));
  scene.add(hemi);

  // Upper-right key sunlight matching the blazing sun in /sky/day-sky.webp
  const sunLight = track(new THREE.DirectionalLight(SUN_DAY_COLOR.clone(), DAY.sunIntensity));
  sunLight.position.set(28, 36, 34);
  scene.add(sunLight);

  // Bright cloud-bounce upward fill lighting the underside & engine cowlings cleanly
  const underBounce = track(new THREE.DirectionalLight(new THREE.Color("#e6f2ff"), DAY.underBounceIntensity));
  underBounce.position.set(-14, -26, 28);
  scene.add(underBounce);

  // Crisp edge rim highlight outlining fuselage crown & tail fin
  const rimLight = track(new THREE.DirectionalLight(RIM_DAY_COLOR.clone(), DAY.rimIntensity));
  rimLight.position.set(-34, 20, -24);
  scene.add(rimLight);

  // Cool silver moonlight matching the glowing full moon in /sky/night-sky.webp
  const moonLight = track(new THREE.DirectionalLight(new THREE.Color("#c8dcff"), 0));
  moonLight.position.set(24, 34, 36);
  scene.add(moonLight);

  /* Subtle drifting 3D wispy clouds (low band so sun/moon & headline stay crystal clear) */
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
        opacity: band.opacity * DAY.cloudOpacity,
      }),
    );
    cloudMats.push(mat);
    for (let i = 0; i < band.count; i++) {
      const mesh = new THREE.Mesh(cloudGeo, mat);
      const w = band.wMin + Math.random() * (band.wMax - band.wMin);
      mesh.scale.set(w, w * 0.48, 1);
      mesh.position.set(
        (Math.random() - 0.5) * CLOUD_RANGE,
        band.yMin + Math.random() * (band.yMax - band.yMin),
        band.z + (Math.random() - 0.5) * 3,
      );
      mesh.renderOrder = band.z < 0 ? 1 : 4;
      scene.add(mesh);
      cloudSprites.push({ mesh, speed: band.speed * (0.8 + Math.random() * 0.4) });
    }
  }

  const cloudColorTmp = new THREE.Color();
  const twilightColorTmp = new THREE.Color();

  function apply(t: number): void {
    const p = lerpPalette(t);

    // Golden-hour sunset/sunrise warmth peaking smoothly right at mid-transition (t = 0.5)!
    const twilight = Math.sin(Math.PI * THREE.MathUtils.clamp(t, 0, 1));
    sunLight.color.copy(SUN_DAY_COLOR).lerp(SUN_TWILIGHT_COLOR, twilight * 0.85);
    rimLight.color.copy(RIM_DAY_COLOR).lerp(RIM_NIGHT_COLOR, t);

    hemi.color.copy(p.hemiSky);
    hemi.groundColor.copy(p.hemiGround);
    hemi.intensity = p.hemiIntensity;
    sunLight.intensity = p.sunIntensity + twilight * 0.65;
    underBounce.intensity = p.underBounceIntensity;
    rimLight.intensity = p.rimIntensity;
    moonLight.intensity = p.moonIntensity;
    scene.environmentIntensity = p.envIntensity;

    // Subtle twilight tint on drifting cloud wisps during transition
    twilightColorTmp.set("#ffb88c");
    cloudColorTmp.copy(p.cloud).lerp(twilightColorTmp, twilight * 0.35);
    for (let i = 0; i < cloudMats.length; i++) {
      cloudMats[i].color.copy(cloudColorTmp);
      cloudMats[i].opacity = CLOUD_BANDS[i].opacity * p.cloudOpacity;
    }

    const starsA = THREE.MathUtils.clamp((t - 0.25) / 0.55, 0, 1);
    const starsB = THREE.MathUtils.clamp((t - 0.45) / 0.5, 0, 1);
    (starsBright.material as THREE.PointsMaterial).opacity = 0.72 * starsB;
    (starsFaint.material as THREE.PointsMaterial).opacity = 0.52 * starsA;
    starsBright.visible = starsB > 0.01;
    starsFaint.visible = starsA > 0.01;
  }

  function update(dt: number, dayNight: number, elapsed: number): void {
    apply(dayNight);
    for (const c of cloudSprites) {
      c.mesh.position.x -= c.speed * dt;
      if (c.mesh.position.x < -CLOUD_RANGE / 2) c.mesh.position.x += CLOUD_RANGE;
    }
    const twA = 0.78 + 0.22 * Math.sin(elapsed * 4.7);
    const twB = 0.82 + 0.18 * Math.cos(elapsed * 3.3 + 1.1);
    (starsBright.material as THREE.PointsMaterial).opacity *= twA;
    (starsFaint.material as THREE.PointsMaterial).opacity *= twB;
  }

  function dispose(): void {
    scene.remove(starsBright, starsFaint, hemi, sunLight, underBounce, rimLight, moonLight);
    for (const c of cloudSprites) scene.remove(c.mesh);
    scene.environment = null;
    for (const d of disposables) d.dispose();
  }

  return { apply, update, dispose };
}
