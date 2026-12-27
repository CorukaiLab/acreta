import * as THREE from "three";

const STAGE_VER = "20261227o";

const PRESETS = {
  lima: {
    keyColor: new THREE.Color("#F4FFE0"),
    rimColor: new THREE.Color("#D7FF3B"),
    cssRim: "rgba(215, 255, 59, 0.24)",
  },
  carmesi: {
    keyColor: new THREE.Color("#FFE4E8"),
    rimColor: new THREE.Color("#FF2E4C"),
    cssRim: "rgba(255, 46, 76, 0.28)",
  },
  plata: {
    keyColor: new THREE.Color("#F2F6FF"),
    rimColor: new THREE.Color("#B8D0FF"),
    cssRim: "rgba(184, 208, 255, 0.24)",
  },
};

const GUST_GLSL = /* glsl */ `
  float hairGust(float t, float lag, float y) {
    return sin(t * 1.75 - lag * 1.6) + 0.36 * sin(t * 3.05 - lag * 2.2 + y * 9.5);
  }
`;

const VERT_PORTRAIT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const FRAG_PORTRAIT = /* glsl */ `
  precision highp float;

  uniform sampler2D uPaintA, uElevA, uSurfA, uMasksA, uFibersA;
  uniform sampler2D uPaintB, uElevB, uSurfB, uMasksB, uFibersB;

  uniform float uMorph;        // 0 = Look A, 1 = Look B
  uniform float uScanPos;      // sweeping scanline in UV.y [0..1.25]
  uniform float uScanActive;   // 0..1 glow intensity during morph

  uniform vec2 uPointer;       // normalized light aim [-1..1]
  uniform vec2 uProbeUv;       // cursor UV in portrait plane [0..1]
  uniform vec2 uCanvasPx;      // viewport canvas pixels
  uniform float uHover;        // smoothed interactive weight [0..1]
  uniform float uProbeStr;     // grid spotlight strength
  uniform float uGridIntense;  // 0 = subtle, 1 = intense wireframe presence
  uniform float uWind;         // 0 under reduced motion, 1 normal
  uniform float uTime;
  uniform vec3 uImpactWave;    // (hitU, hitV, progress [-1 = inactive, 0..1 = active])
  uniform vec3 uKeyColor;
  uniform vec3 uRimColor;

  varying vec2 vUv;

  ${GUST_GLSL}

  vec3 overlayInk(vec3 base, vec3 pigment) {
    return mix(2.0 * base * pigment, 1.0 - 2.0 * (1.0 - base) * (1.0 - pigment), step(vec3(0.5), base));
  }

  void gridDistances(vec2 cell, out float edge, out float node, out float grain) {
    vec3 lanes = vec3(cell, cell.x - cell.y);
    vec3 pixel = max(fwidth(lanes), vec3(0.001));
    vec3 dist = abs(fract(lanes + 0.5) - 0.5) / pixel;
    edge = min(min(dist.x, dist.y), dist.z);
    node = length((fract(cell + 0.5) - 0.5) / pixel.xy);
    grain = length((fract(cell * 3.0 + 0.5) - 0.5) / (3.0 * pixel.xy));
  }

  vec2 opticalWaveDisplacement(vec2 uv) {
    if (uImpactWave.z >= 0.0 && uImpactWave.z <= 1.0) {
      float t = uImpactWave.z;
      vec2 delta = uv - uImpactWave.xy;
      delta.x *= 0.8; // account for 4:5 aspect
      float dist = length(delta);
      float radius = 0.56 * (1.0 - pow(1.0 - t, 1.72));
      float width = 0.056 + 0.026 * t;
      float d = dist - radius;
      float env = exp(-(d * d) / (width * width * 0.44)) * smoothstep(0.0, 0.07, t) * (1.0 - smoothstep(0.58, 1.0, t));
      vec2 slope = (delta / max(dist, 0.001)) * (1.05 * sin(d * 102.0) * env);
      vec3 ray = refract(vec3(0.0, 0.0, -1.0), normalize(vec3(slope, 1.0)), 1.0 / 1.46);
      return 0.044 * ray.xy / max(0.22, -ray.z);
    }
    return vec2(0.0);
  }

  vec4 evaluateLook(
    sampler2D pTex, sampler2D eTex, sampler2D sTex, sampler2D mTex, sampler2D fTex,
    vec2 baseUv, vec2 waveOff
  ) {
    vec2 coord = clamp(baseUv + waveOff, vec2(0.001), vec2(0.999));

    // Read base elevation for wind & parallax gating
    vec3 elevCenter = texture2D(eTex, coord).rgb;
    float depth0 = elevCenter.r;
    float windMask = elevCenter.g;
    float eyeProtect = elevCenter.b;

    // 1. Anchored breeze ONLY on loose dangling side curls & outer wispy hair tips (0 on face/glasses/clothes)
    float gust = hairGust(uTime, 1.0 - coord.y, coord.y);
    float flutter = sin(uTime * 3.1 + coord.y * 22.0 + coord.x * 11.0);
    vec2 windShift = vec2(0.0095 * gust + 0.003 * flutter, -0.0055 * gust) * windMask * uWind;

    // 2. Depth-aware 2.5D studio parallax (anchor outer transparent silhouette to avoid border swim)
    float alphaRest = texture2D(pTex, coord).a;
    float silhouetteAnchor = smoothstep(0.08, 0.55, alphaRest);
    vec2 parallaxShift = -uPointer * vec2(0.0085, 0.0045) * depth0 * uHover * silhouetteAnchor;

    vec2 uv = clamp(coord + windShift + parallaxShift, vec2(0.001), vec2(0.999));
    vec4 paint = texture2D(pTex, uv);
    if (paint.a < 0.004) return vec4(0.0);

    vec3 elev = texture2D(eTex, uv).rgb;
    vec3 surf = texture2D(sTex, uv).rgb;
    vec3 msk  = texture2D(mTex, uv).rgb;
    vec3 fib  = texture2D(fTex, uv).rgb;

    float depth = elev.r;
    float relief = msk.r;
    float metal = msk.g;
    float glass = msk.b;
    float hairCov = fib.b * paint.a;

    // Reconstruct tangent normal & roughness
    vec2 nxy = surf.rg * 2.0 - 1.0;
    vec3 N = normalize(vec3(nxy, sqrt(max(0.002, 1.0 - dot(nxy, nxy)))));
    float rough = clamp(surf.b, 0.08, 0.96);

    // 3. Directional studio relighting via signed color difference against resting key
    vec3 L = normalize(vec3(uPointer.x * 1.55, 0.38 + uPointer.y * 0.98, 0.72));
    vec3 N0 = normalize(vec3(0.0, 0.38, 0.75));
    vec3 V = vec3(0.0, 0.0, 1.0);

    float diffDelta = dot(N, L) - dot(N, N0);
    vec3 col = paint.rgb * (1.0 + uHover * diffDelta * (0.34 + 0.14 * depth) * (1.0 - 0.35 * eyeProtect));

    // Shallow relief cast shadow
    float castRelief = texture2D(mTex, clamp(uv + L.xy * 0.017, vec2(0.001), vec2(0.999))).r - relief;
    col *= 1.0 - uHover * 0.11 * smoothstep(0.015, 0.09, castRelief) * (1.0 - 0.6 * eyeProtect);

    // Specular glint + diagonal optical sweep across Y2K glasses & chrome jewelry
    vec3 R = reflect(-L, N);
    vec3 R0 = reflect(-N0, N);
    float specExp = mix(128.0, 12.0, rough);
    float glint = pow(max(0.0, dot(R, V)), specExp);
    float glint0 = pow(max(0.0, dot(R0, V)), specExp);
    float gloss = (1.0 - rough) * (0.025 + 0.18 * glass + 0.24 * metal);
    col += uKeyColor * (glint - glint0 * 0.35) * gloss * uHover;

    // Crisp slanted studio light reflection strip on lenses & silver chains/star pendant
    float strip = exp(-pow((R.x + 0.12 + R.y * 0.26) / (0.055 + 0.16 * rough), 2.0)) * smoothstep(-0.2, 0.68, R.z);
    col += uKeyColor * strip * (0.14 * glass + 0.18 * metal) * uHover;

    // Chrome jewelry Fresnel sparkle (hoops, 3 silver chains, 4-point star pendant)
    float fresnel = pow(1.0 - max(0.0, N.z), 2.2);
    col += mix(uKeyColor, uRimColor, 0.45) * metal * (0.04 + 0.22 * fresnel * max(0.0, dot(N, L) + 0.3)) * (0.45 + 0.55 * uHover);

    // Anisotropic chestnut hair sheen following measured structure-tensor tangent
    float fiberAngle = 0.5 * atan(fib.g * 2.0 - 1.0, fib.r * 2.0 - 1.0);
    vec3 T = normalize(vec3(cos(fiberAngle), sin(fiberAngle), -0.68 * dot(nxy, vec2(cos(fiberAngle), sin(fiberAngle)))));
    vec3 warmHalf = normalize(vec3(-0.62 + uPointer.x * 0.58, 0.82 + uPointer.y * 0.24, 1.14));
    vec3 coolHalf = normalize(vec3(0.84 + uPointer.x * 0.46, 0.58 + uPointer.y * 0.18, 1.02));
    float copper = exp(-pow((abs(dot(T, warmHalf)) - 0.28) * 3.1, 2.0));
    float coolSheen = exp(-pow((abs(dot(T, coolHalf)) - 0.23) * 3.8, 2.0));
    float grain = smoothstep(0.01, 0.34, dot(paint.rgb, vec3(0.24, 0.53, 0.23)));
    float crown = smoothstep(0.35, 0.92, uv.y);
    col += hairCov * (0.25 + 0.75 * grain) * (0.55 + 0.45 * crown) * (uKeyColor * copper * 0.085 + uRimColor * coolSheen * 0.075) * (0.4 + 0.6 * uHover);

    // Atmospheric rim contour along hair & shoulders without washing out blacks
    vec2 rimStep = normalize(vec2(-L.x * 0.8 + 0.2, 0.55)) * 0.0042;
    float edgeMask = max(0.0, paint.a - texture2D(pTex, clamp(uv + rimStep, vec2(0.001), vec2(0.999))).a);
    float rimAngle = max(0.0, dot(N, -L));
    col += uRimColor * (edgeMask * 0.26 + fresnel * rimAngle * 0.09) * (0.42 + 0.58 * uHover);

    // 4. ACRETA Constellation Stellar Grid & Nova Wave Highlight
    vec2 sheet = uv + vec2(0.025 * depth, -0.03 * depth);
    vec2 cell = vec2(sheet.x * 40.0 + sheet.y * 20.0, sheet.y * 34.6);
    float edgeD, nodeD, grainD;
    gridDistances(cell, edgeD, nodeD, grainD);

    float quietFace = 1.0 - smoothstep(0.05, 0.55, eyeProtect);
    // Keep face interior cleaner during pointer hover / Nova pulse while lighting up hair, frames, chains & shirt
    float faceCore = 1.0 - 0.65 * (1.0 - smoothstep(0.05, 0.15, length((uv - vec2(0.515, 0.36)) * vec2(1.15, 0.78))));
    float pitch = clamp(uCanvasPx.y / 720.0, 0.78, 1.38);
    float wire = 1.0 - smoothstep(0.18, 1.15, edgeD);
    float nodeDot = 1.0 - smoothstep(0.75, 2.35, nodeD / pitch);
    float fineGrain = 1.0 - smoothstep(0.45, 1.65, grainD / pitch);

    // Ambient fringe stellar dots (intense mode reveals full structural mesh on shoulders/hair)
    float fringe = smoothstep(0.32, 0.85, length((uv - vec2(0.51, 0.44)) * vec2(1.9, 1.45)));
    float ambientMask = (0.04 + 0.16 * uGridIntense) * fringe * (1.0 - 0.5 * metal) * quietFace * smoothstep(0.22, 0.85, paint.a);
    col = mix(col, mix(col, uRimColor, 0.65), ambientMask * (wire * 0.25 + nodeDot * 0.55 + fineGrain * 0.45));

    // Probe pointer constellation spotlight + crisp 1.8px chromatic fringe
    if (uProbeStr > 0.004) {
      vec2 pOff = (baseUv - uProbeUv) * vec2(0.8, 1.0) * uCanvasPx.y;
      float pRad = clamp(uCanvasPx.y * 0.15, 62.0, 140.0);
      float reach = (1.0 - smoothstep(pRad * 0.22, pRad, length(pOff))) * uProbeStr * uHover * quietFace * faceCore;

      // Also boost wave front dots during Nova click ripple
      if (uImpactWave.z >= 0.0 && uImpactWave.z <= 1.0) {
        vec2 wDelta = (baseUv - uImpactWave.xy) * vec2(0.8, 1.0);
        float wRad = 0.56 * (1.0 - pow(1.0 - uImpactWave.z, 1.72));
        float wEnv = exp(-pow((length(wDelta) - wRad) / 0.045, 2.0)) * (1.0 - smoothstep(0.6, 1.0, uImpactWave.z));
        reach = max(reach, wEnv * 0.80 * quietFace * faceCore);
      }

      if (reach > 0.005) {
        vec2 shift = vec2(1.9, 0.45) * reach / max(uCanvasPx.xy, vec2(400.0));
        vec4 rS = texture2D(pTex, clamp(uv + shift, vec2(0.001), vec2(0.999)));
        vec4 bS = texture2D(pTex, clamp(uv - shift, vec2(0.001), vec2(0.999)));
        col.rb += vec2((rS.r - paint.r) * rS.a, (bS.b - paint.b) * bS.a) * 0.72 * smoothstep(0.15, 0.85, paint.a);
        col = mix(col, overlayInk(col, mix(vec3(0.75, 0.92, 0.95), uRimColor, 0.55)), wire * reach * 0.45);
        col = mix(col, uRimColor, nodeDot * reach * 0.65);
      }
    }

    return vec4(col, paint.a);
  }

  void main() {
    vec2 waveOff = opticalWaveDisplacement(vUv);

    if (uMorph < 0.002) {
      gl_FragColor = evaluateLook(uPaintA, uElevA, uSurfA, uMasksA, uFibersA, vUv, waveOff);
      return;
    }
    if (uMorph > 0.998) {
      gl_FragColor = evaluateLook(uPaintB, uElevB, uSurfB, uMasksB, uFibersB, vUv, waveOff);
      return;
    }

    vec4 colA = evaluateLook(uPaintA, uElevA, uSurfA, uMasksA, uFibersA, vUv, waveOff);
    vec4 colB = evaluateLook(uPaintB, uElevB, uSurfB, uMasksB, uFibersB, vUv, waveOff);

    // Optical downward Nova scanline transition
    float sy = 1.0 - uScanPos;
    float scanLine = smoothstep(sy - 0.07, sy + 0.07, vUv.y);
    float m = clamp(mix(uMorph, scanLine, uScanActive), 0.0, 1.0);
    vec4 outC = mix(colA, colB, m);

    float beam = exp(-pow((vUv.y - sy) / 0.026, 2.0)) * uScanActive;
    outC.rgb += uRimColor * beam * 0.72 * max(colA.a, colB.a);
    gl_FragColor = outC;
  }
`;

const VERT_PARTICLES = /* glsl */ `
  uniform float uTime, uHover, uDpr;
  uniform vec2 uPointer;
  uniform vec3 uImpactWave;
  attribute vec4 aSeed; // x=phase, y=size, z=orbitAmp, w=depth
  varying float vAlpha;
  varying float vSpin;

  void main() {
    vec3 p = position;
    float ph = aSeed.x;
    p.x += sin(uTime * 0.55 + ph * 6.28) * aSeed.z * 0.018;
    p.y += cos(uTime * 0.48 + ph * 9.42) * aSeed.z * 0.014;
    p.xy += uPointer * vec2(0.018, 0.010) * aSeed.w * uHover;

    if (uImpactWave.z >= 0.0 && uImpactWave.z <= 1.0) {
      vec2 uvPos = p.xy + 0.5;
      vec2 d = uvPos - uImpactWave.xy;
      float dist = length(d);
      float rad = 0.56 * (1.0 - pow(1.0 - uImpactWave.z, 1.72));
      float push = exp(-pow((dist - rad) / 0.075, 2.0)) * (1.0 - uImpactWave.z);
      p.xy += normalize(d + vec2(0.0001)) * push * 0.065;
    }

    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = clamp(aSeed.y * uDpr, 2.0, 12.0);
    vAlpha = 0.35 + 0.45 * sin(uTime * 1.4 + ph * 12.0);
    vSpin = ph * 3.14 + uTime * 0.4;
  }
`;

const FRAG_PARTICLES = /* glsl */ `
  precision highp float;
  uniform vec3 uRimColor;
  varying float vAlpha;
  varying float vSpin;

  void main() {
    vec2 q = gl_PointCoord - 0.5;
    float c = cos(vSpin), s = sin(vSpin);
    vec2 r = vec2(q.x * c - q.y * s, q.x * s + q.y * c);
    float core = exp(-dot(r, r) * 26.0);
    float crossArm = exp(-abs(r.x) * 22.0 - abs(r.y) * 5.0) + exp(-abs(r.y) * 22.0 - abs(r.x) * 5.0);
    float mask = clamp(core * 0.85 + crossArm * 0.45, 0.0, 1.0) * (1.0 - smoothstep(0.32, 0.50, length(q)));
    if (mask < 0.02) discard;
    gl_FragColor = vec4(mix(vec3(1.0), uRimColor, 0.65), mask * vAlpha * 0.72);
  }
`;

// Studio look outer silhouette wind wisps (strictly outer bun crown & outer hanging curls)
const HAIR_GUIDES = [
  [3, 0.345, 0.475, 0.325, 0.525, 0.335, 0.575, 0.318, 0.618],
  [3, 0.688, 0.468, 0.708, 0.518, 0.698, 0.568, 0.716, 0.612],
  [3, 0.405, 0.275, 0.382, 0.252, 0.362, 0.265, 0.345, 0.292],
  [3, 0.585, 0.272, 0.612, 0.252, 0.634, 0.268, 0.652, 0.298],
];

function buildHairGeometry() {
  const positions = [], tangents = [], fibers = [], indices = [];
  let seed = 833;
  const rand = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  const jit = () => rand() - 0.5;

  for (const [count, x, y, ax, ay, bx, by, ex, ey] of HAIR_GUIDES) {
    for (let i = 0; i < count; i++) {
      const sp = jit(), ph = jit(), w = 0.55 + 0.45 * rand();
      const pt = (px, py) => new THREE.Vector3(px, 1.0 - py, 0.0);
      const curve = new THREE.CubicBezierCurve3(
        pt(x + jit() * 0.015, y + jit() * 0.012),
        pt(ax + jit() * 0.018, ay + sp * 0.020),
        pt(bx + sp * 0.024, by + jit() * 0.024),
        pt(ex + jit() * 0.020, ey + sp * 0.032)
      );
      const len = curve.getLength();
      const steps = 20;
      const reach = i === 0 ? 1.0 : 0.65 + rand() * 0.35;
      for (let j = 0; j <= steps; j++) {
        const s = j / steps;
        const p = curve.getPoint(s * reach);
        const t = curve.getTangent(s * reach);
        const idx = positions.length / 3;
        for (const side of [-1, 1]) {
          positions.push(p.x - 0.5, p.y - 0.5, side);
          tangents.push(t.x, t.y);
          fibers.push(s, ph, w, len * reach);
        }
        if (j > 0) indices.push(idx - 2, idx - 1, idx, idx, idx - 1, idx + 1);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("aTangent", new THREE.Float32BufferAttribute(tangents, 2));
  geo.setAttribute("aFiber", new THREE.Float32BufferAttribute(fibers, 4));
  geo.setIndex(indices);
  return geo;
}

const VERT_HAIR = /* glsl */ `
  uniform float uTime, uWind, uHover;
  uniform vec2 uPointer, uCanvasPx;
  uniform vec3 uKeyColor, uRimColor;
  attribute vec4 aFiber;
  attribute vec2 aTangent;
  varying vec3 vColor;
  varying vec2 vCov;
  ${GUST_GLSL}
  void main() {
    float s = aFiber.x, ph = aFiber.y, weight = aFiber.z;
    vec2 p = position.xy;
    vec2 normal = vec2(-aTangent.y, aTangent.x);
    float gust = hairGust(uTime, s + 0.42 * ph, p.y + 0.5);
    float flutter = sin(uTime * 3.8 - 5.2 * s + ph * 6.0 + p.x * 14.0);
    float bend = uWind * aFiber.w * s * s * (1.15 - weight * 0.35);
    p += bend * (vec2(0.065, 0.045) * gust + normal * (0.024 * flutter));
    p += uPointer * vec2(0.0025, 0.0012) * uHover * (1.0 - s);

    float width = clamp(uCanvasPx.x / 720.0, 0.75, 1.35) * (0.45 + 0.45 * weight) * (1.0 - 0.38 * s);
    vec2 screenShift = normal * position.z * (width / max(uCanvasPx, vec2(400.0)));
    vec4 mv = modelViewMatrix * vec4(p + screenShift, 0.02, 1.0);
    gl_Position = projectionMatrix * mv;

    float spec = exp(-pow((s - 0.52 - ph * 0.25 - 0.16 * gust) / 0.15, 2.0));
    vec3 rim = mix(vec3(0.24, 0.13, 0.09), mix(uKeyColor, uRimColor, 0.45), 0.18 + 0.58 * spec);
    vColor = rim;
    float a = smoothstep(0.05, 0.32, s) * (1.0 - smoothstep(0.62, 1.0, s)) * (0.36 + 0.40 * weight);
    vCov = vec2(position.z, a);
  }
`;

const FRAG_HAIR = /* glsl */ `
  precision highp float;
  varying vec3 vColor;
  varying vec2 vCov;
  void main() {
    float a = vCov.y * exp(-4.8 * vCov.x * vCov.x);
    if (a < 0.01) discard;
    gl_FragColor = vec4(vColor, a);
  }
`;

export function initHeiStage({
  container,
  canvas,
  posterImg,
  assetRoot = "assets/hei-stage",
  look = "drop001",
  preset = "lima",
  gridMode = "subtle",
  onFirstPulse = null,
}) {
  if (!container || !canvas) return null;

  const prefersReducedMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const loader = new THREE.TextureLoader();
  loader.setCrossOrigin("anonymous");

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas,
      alpha: true,
      antialias: true,
      powerPreference: "high-performance",
      premultipliedAlpha: false,
    });
  } catch (err) {
    console.warn("WebGL unavailable, keeping static poster:", err);
    return null;
  }

  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.setClearColor(0x000000, 0);

  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-0.5, 0.5, 0.5, -0.5, 0.1, 10);
  camera.position.z = 2;

  const cache = {};
  const loading = {};

  function loadTex(url, isColor) {
    return new Promise((resolve, reject) => {
      loader.load(
        url,
        (tex) => {
          tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
          tex.minFilter = THREE.LinearFilter;
          tex.magFilter = THREE.LinearFilter;
          tex.wrapS = THREE.ClampToEdgeWrapping;
          tex.wrapT = THREE.ClampToEdgeWrapping;
          tex.generateMipmaps = false;
          tex.needsUpdate = true;
          resolve(tex);
        },
        undefined,
        reject
      );
    });
  }

  async function ensureLook(name) {
    if (cache[name]) return cache[name];
    if (loading[name]) return loading[name];
    const base = `${assetRoot}/${name}`;
    const q = `?v=${STAGE_VER}`;
    loading[name] = Promise.all([
      loadTex(`${base}/paint.webp${q}`, true),
      loadTex(`${base}/elevation.webp${q}`, false),
      loadTex(`${base}/surface.webp${q}`, false),
      loadTex(`${base}/masks.webp${q}`, false),
      loadTex(`${base}/fibers.webp${q}`, false),
    ]).then(([paint, elev, surf, masks, fibers]) => {
      cache[name] = { paint, elev, surf, masks, fibers };
      return cache[name];
    });
    return loading[name];
  }

  const dummyTex = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1, THREE.RGBAFormat);
  dummyTex.needsUpdate = true;

  const activePreset = PRESETS[preset] || PRESETS.lima;
  const uniforms = {
    uPaintA: { value: dummyTex },
    uElevA: { value: dummyTex },
    uSurfA: { value: dummyTex },
    uMasksA: { value: dummyTex },
    uFibersA: { value: dummyTex },
    uPaintB: { value: dummyTex },
    uElevB: { value: dummyTex },
    uSurfB: { value: dummyTex },
    uMasksB: { value: dummyTex },
    uFibersB: { value: dummyTex },
    uMorph: { value: 0 },
    uScanPos: { value: 0 },
    uScanActive: { value: 0 },
    uPointer: { value: new THREE.Vector2(0, 0) },
    uProbeUv: { value: new THREE.Vector2(0.5, 0.5) },
    uCanvasPx: { value: new THREE.Vector2(800, 1000) },
    uHover: { value: 0 },
    uProbeStr: { value: 0 },
    uGridIntense: { value: gridMode === "intense" ? 1 : 0 },
    uWind: { value: prefersReducedMotion ? 0 : 1 },
    uTime: { value: 0 },
    uImpactWave: { value: new THREE.Vector3(0.5, 0.5, -1) },
    uKeyColor: { value: activePreset.keyColor.clone() },
    uRimColor: { value: activePreset.rimColor.clone() },
    uDpr: { value: Math.min(window.devicePixelRatio || 1, 1.5) },
  };

  const portraitMat = new THREE.ShaderMaterial({
    vertexShader: VERT_PORTRAIT,
    fragmentShader: FRAG_PORTRAIT,
    uniforms,
    transparent: true,
    depthWrite: false,
    depthTest: false,
  });
  const portraitMesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), portraitMat);
  portraitMesh.renderOrder = 0;
  scene.add(portraitMesh);

  // Subtle floating 3D ACRETA star particles in the outer aura ring around Hei (never obstructing face/eyes)
  const P_COUNT = 96;
  const pPos = new Float32Array(P_COUNT * 3);
  const pSeed = new Float32Array(P_COUNT * 4);
  for (let i = 0; i < P_COUNT; i++) {
    const angle = (i / P_COUNT) * Math.PI * 2 + Math.random() * 0.35;
    const rx = 0.25 + Math.random() * 0.24;
    const ry = 0.20 + Math.random() * 0.26;
    pPos[i * 3] = Math.cos(angle) * rx;
    pPos[i * 3 + 1] = Math.sin(angle) * ry;
    pPos[i * 3 + 2] = 0.05;
    pSeed[i * 4] = Math.random();
    pSeed[i * 4 + 1] = 4.2 + Math.random() * 5.2;
    pSeed[i * 4 + 2] = 0.4 + Math.random() * 0.9;
    pSeed[i * 4 + 3] = 0.3 + Math.random() * 0.7;
  }
  const pGeo = new THREE.BufferGeometry();
  pGeo.setAttribute("position", new THREE.BufferAttribute(pPos, 3));
  pGeo.setAttribute("aSeed", new THREE.BufferAttribute(pSeed, 4));
  const particleMat = new THREE.ShaderMaterial({
    vertexShader: VERT_PARTICLES,
    fragmentShader: FRAG_PARTICLES,
    uniforms,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: THREE.AdditiveBlending,
  });
  const particlesMesh = new THREE.Points(pGeo, particleMat);
  particlesMesh.visible = !prefersReducedMotion;
  particlesMesh.renderOrder = 2;
  scene.add(particlesMesh);

  // Subtle side flyaway hair strands synced with the breeze (only on studio portrait framing; disabled under reduced motion)
  const hairMesh = new THREE.Mesh(
    buildHairGeometry(),
    new THREE.ShaderMaterial({
      vertexShader: VERT_HAIR,
      fragmentShader: FRAG_HAIR,
      uniforms,
      side: THREE.DoubleSide,
      transparent: true,
      depthWrite: false,
      depthTest: false,
    })
  );
  hairMesh.renderOrder = 1;
  hairMesh.visible = false; // enabled cleanly when close-up studio look is active
  scene.add(hairMesh);

  let currentLook = look;
  let currentPreset = preset;
  let disposed = false;
  let paused = false;
  let texturesLoaded = false;
  let rafId = 0;

  // Motion & morph state
  const targetPtr = new THREE.Vector2(0, 0);
  const targetProbe = new THREE.Vector2(0.5, 0.5);
  let targetHover = 0;
  let targetProbeStr = 0;
  let waveStart = -1;
  let pulseFired = false;

  let morphing = false;
  let morphStart = 0;
  let morphDur = 760;
  let pendingLook = null;

  function syncSizes() {
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(2, Math.round(rect.width));
    const h = Math.max(2, Math.round(rect.height));
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);
    uniforms.uCanvasPx.value.set(w * dpr, h * dpr);
    uniforms.uDpr.value = dpr;
  }

  const ro = new ResizeObserver(syncSizes);
  ro.observe(canvas);
  syncSizes();

  function assignGroup(prefix, grp) {
    uniforms[`uPaint${prefix}`].value = grp.paint;
    uniforms[`uElev${prefix}`].value = grp.elev;
    uniforms[`uSurf${prefix}`].value = grp.surf;
    uniforms[`uMasks${prefix}`].value = grp.masks;
    uniforms[`uFibers${prefix}`].value = grp.fibers;
  }

  function applyLookImmediate(name) {
    const grp = cache[name];
    if (!grp) return;
    assignGroup("A", grp);
    assignGroup("B", grp);
    uniforms.uMorph.value = 0;
    uniforms.uScanActive.value = 0;
    currentLook = name;
    hairMesh.visible = false; // both 1:1 medium-shot looks animate native painted curls via elev.g
  }

  // Interaction listeners (additive pointer effects, never hijacking touch vertical scroll)
  function updateFromPointer(e) {
    const r = canvas.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return;
    const u = (e.clientX - r.left) / r.width;
    const v = 1.0 - (e.clientY - r.top) / r.height;

    const hr = container.getBoundingClientRect();
    const nx = ((e.clientX - hr.left) / Math.max(1, hr.width)) * 2 - 1;
    const ny = -(((e.clientY - hr.top) / Math.max(1, hr.height)) * 2 - 1);

    targetPtr.set(THREE.MathUtils.clamp(nx, -1, 1), THREE.MathUtils.clamp(ny, -1, 1));
    targetProbe.set(THREE.MathUtils.clamp(u, 0, 1), THREE.MathUtils.clamp(v, 0, 1));
    targetHover = 1;
    targetProbeStr = e.pointerType === "touch" ? 0.5 : 1.0;

    container.style.setProperty("--halo-x", `${(THREE.MathUtils.clamp((e.clientX - hr.left) / Math.max(1, hr.width), 0.1, 0.9) * 100).toFixed(1)}%`);
    container.style.setProperty("--halo-y", `${(THREE.MathUtils.clamp((e.clientY - hr.top) / Math.max(1, hr.height), 0.1, 0.9) * 100).toFixed(1)}%`);
  }

  let downX = 0, downY = 0;
  function onPointerDown(e) {
    if (e.target.closest("a, button, input, select")) return;
    downX = e.clientX;
    downY = e.clientY;
    updateFromPointer(e);
  }

  function onPointerUp(e) {
    if (e.target.closest("a, button, input, select")) return;
    const moveDist = Math.hypot(e.clientX - downX, e.clientY - downY);
    if (moveDist > 12) return;
    const r = canvas.getBoundingClientRect();
    const u = THREE.MathUtils.clamp((e.clientX - r.left) / Math.max(1, r.width), 0.05, 0.95);
    const v = THREE.MathUtils.clamp(1.0 - (e.clientY - r.top) / Math.max(1, r.height), 0.05, 0.95);
    triggerPulse(u, v);
  }

  function onPointerLeave() {
    targetHover = 0.25;
    targetProbeStr = 0;
    targetPtr.set(0, 0);
  }

  function triggerPulse(u = 0.5, v = 0.42) {
    if (prefersReducedMotion) return;
    uniforms.uImpactWave.value.set(u, v, 0);
    waveStart = performance.now();
    targetHover = 1;
    if (!pulseFired) {
      pulseFired = true;
      onFirstPulse?.();
    }
  }

  container.addEventListener("pointermove", updateFromPointer, { passive: true });
  container.addEventListener("pointerdown", onPointerDown, { passive: true });
  container.addEventListener("pointerup", onPointerUp, { passive: true });
  container.addEventListener("pointerleave", onPointerLeave, { passive: true });

  // Keyboard support (arrows adjust light direction, Space fires Nova pulse)
  function onKeyDown(e) {
    if (!container.matches(":focus-within, :hover") && document.activeElement !== document.body) return;
    if (e.target.closest("input, textarea, select")) return;
    const step = 0.25;
    if (e.key === "ArrowLeft") { targetPtr.x = THREE.MathUtils.clamp(targetPtr.x - step, -1, 1); targetHover = 1; }
    else if (e.key === "ArrowRight") { targetPtr.x = THREE.MathUtils.clamp(targetPtr.x + step, -1, 1); targetHover = 1; }
    else if (e.key === "ArrowUp") { targetPtr.y = THREE.MathUtils.clamp(targetPtr.y + step, -1, 1); targetHover = 1; }
    else if (e.key === "ArrowDown") { targetPtr.y = THREE.MathUtils.clamp(targetPtr.y - step, -1, 1); targetHover = 1; }
    else if (e.code === "Space" && document.activeElement?.closest(".hei-hero, .studio-shell")) {
      e.preventDefault();
      triggerPulse(0.5, 0.45);
    }
  }
  window.addEventListener("keydown", onKeyDown);

  let lastTs = performance.now();
  function renderLoop(now) {
    if (disposed) return;
    rafId = requestAnimationFrame(renderLoop);
    if (paused || !texturesLoaded) return;

    const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
    lastTs = now;

    if (!prefersReducedMotion) {
      uniforms.uTime.value += dt;
    }

    const damp = 1.0 - Math.exp(-9.5 * dt);
    uniforms.uPointer.value.lerp(targetPtr, damp);
    uniforms.uProbeUv.value.lerp(targetProbe, damp);
    uniforms.uHover.value += (targetHover - uniforms.uHover.value) * damp;
    uniforms.uProbeStr.value += (targetProbeStr - uniforms.uProbeStr.value) * damp;

    // Update Nova refractive impact wave (860ms)
    if (waveStart >= 0) {
      const p = (now - waveStart) / 860;
      if (p >= 1) {
        waveStart = -1;
        uniforms.uImpactWave.value.z = -1;
      } else {
        uniforms.uImpactWave.value.z = p;
      }
    }

    // Optical look-switch scanner morph (760ms)
    if (morphing) {
      const t = Math.min(1, (now - morphStart) / morphDur);
      const ease = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      uniforms.uMorph.value = ease;
      uniforms.uScanPos.value = ease * 1.16 - 0.08;
      uniforms.uScanActive.value = Math.sin(t * Math.PI);
      if (t >= 1) {
        morphing = false;
        applyLookImmediate(pendingLook);
        pendingLook = null;
      }
    }

    renderer.render(scene, camera);
  }

  function onVisibility() {
    paused = document.hidden;
  }
  document.addEventListener("visibilitychange", onVisibility);

  // Kick off initial asset load without blocking poster visibility
  ensureLook(look)
    .then(() => {
      if (disposed) return;
      applyLookImmediate(look);
      texturesLoaded = true;
      targetHover = 0.55;
      renderer.render(scene, camera);
      if (posterImg) posterImg.classList.add("is-hidden");
      container.classList.add("is-webgl-ready");
      // Preload secondary look quietly in background
      const alt = look === "drop001" ? "studio" : "drop001";
      setTimeout(() => { if (!disposed) ensureLook(alt).catch(() => {}); }, 600);
    })
    .catch((err) => {
      console.warn("Failed to load Hei Stage textures:", err);
    });

  rafId = requestAnimationFrame(renderLoop);

  return {
    async setLook(nextLook) {
      if (disposed || (nextLook === currentLook && !morphing)) return;
      const grp = await ensureLook(nextLook);
      if (!grp || disposed) return;
      if (prefersReducedMotion) {
        applyLookImmediate(nextLook);
        return;
      }
      assignGroup("A", cache[currentLook]);
      assignGroup("B", grp);
      pendingLook = nextLook;
      morphStart = performance.now();
      morphing = true;
      uniforms.uMorph.value = 0.01;
      uniforms.uScanActive.value = 0.4;
      hairMesh.visible = false;
      triggerPulse(0.51, 0.38);
    },
    setPreset(name) {
      const p = PRESETS[name] || PRESETS.lima;
      currentPreset = name;
      uniforms.uKeyColor.value.copy(p.keyColor);
      uniforms.uRimColor.value.copy(p.rimColor);
      container.style.setProperty("--halo-col", p.cssRim);
      container.dataset.preset = name;
    },
    setGridMode(mode) {
      uniforms.uGridIntense.value = mode === "intense" ? 1.0 : 0.0;
    },
    setLight(x, y) {
      targetPtr.set(THREE.MathUtils.clamp(x, -1, 1), THREE.MathUtils.clamp(y, -1, 1));
      targetHover = 1.0;
    },
    triggerPulse,
    pause() { paused = true; },
    resume() { paused = document.hidden; },
    getPreset() { return currentPreset; },
    getLook() { return currentLook; },
    dispose() {
      disposed = true;
      cancelAnimationFrame(rafId);
      ro.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("keydown", onKeyDown);
      container.removeEventListener("pointermove", updateFromPointer);
      container.removeEventListener("pointerdown", onPointerDown);
      container.removeEventListener("pointerup", onPointerUp);
      container.removeEventListener("pointerleave", onPointerLeave);
      Object.values(cache).forEach((g) => {
        Object.values(g).forEach((t) => t?.dispose?.());
      });
      portraitMesh.geometry.dispose();
      portraitMat.dispose();
      pGeo.dispose();
      particleMat.dispose();
      hairMesh.geometry.dispose();
      hairMesh.material.dispose();
      dummyTex.dispose();
      renderer.dispose();
    },
  };
}
