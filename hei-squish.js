/* =========================================================
   ACRETA — HEI SQUISH FACE (Raw WebGL 1 Soft-Toy Engine)
   60fps damped wave skin mesh, floppy neck, live eyes, blinks,
   idle routines, hair dye, tap reactions & instant outfit swap.
   Zero external libraries.
   ========================================================= */
(() => {
  "use strict";

  const EXPRESSIONS = ["smile", "hovered", "held", "pulled", "dazed", "fedUp"];
  const GRID_N = 72; // 72x72 cells => 73x73 nodes
  const MARGIN = 0.16;
  const SPAN = 1 + MARGIN * 2; // 1.32
  const H_STEP = SPAN / GRID_N;

  // Physics constants from spec
  const W_FREQ = 2.4 * Math.PI * 2;
  const C2 = (0.1 * W_FREQ) ** 2;
  const GAMMA = 2 * 0.15 * W_FREQ;
  const NU = 0.009;
  const FIXED_DT = 1 / 240;

  // Hair dye palette adapted for Hei (0 = natural chestnut)
  const HAIR_DYES = [
    { name: "Castaño Hei", rgb: null },
    { name: "Carmesí ACRETA", rgb: [0.95, 0.14, 0.28] },
    { name: "Lima Ácida", rgb: [0.80, 0.96, 0.20] },
    { name: "Azul Eléctrico", rgb: [0.13, 0.27, 1.0] },
    { name: "Rosa Neón", rgb: [1.0, 0.20, 0.55] },
    { name: "Platino Polar", rgb: [0.92, 0.90, 0.86] },
    { name: "Mandarina Nova", rgb: [1.0, 0.45, 0.10] },
  ];

  // Fallback landmarks in case zones.json fails
  const DEFAULT_ZONES = {
    eyeL: [0.458, 0.3887, 0.0459, 0.0283],
    eyeR: [0.6113, 0.3887, 0.0449, 0.0273],
    irisL: [0.459, 0.3887],
    irisR: [0.6094, 0.3887],
    irisRadius: 0.0312,
    irisRadiusL: 0.0317,
    irisRadiusR: 0.0308,
    nose: [0.548, 0.466, 0.048, 0.036],
    mouth: [0.5381, 0.5293, 0.084, 0.0312],
    kissMouth: [0.558, 0.530, 0.046, 0.026],
    earL: [0.312, 0.47, 0.048, 0.074],
    earR: [0.68, 0.515, 0.036, 0.055],
    blushL: [0.422, 0.484],
    blushR: [0.635, 0.476],
    neckPivot: [0.49, 0.655],
    faceBottomV: 0.65,
  };

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function smoothstep(a, b, x) {
    const t = clamp((x - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
  }

  function compileShader(gl, type, src) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(s);
      gl.deleteShader(s);
      throw new Error("WebGL1 shader compile error: " + log);
    }
    return s;
  }

  function createProgram(gl, vsSrc, fsSrc) {
    const vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc);
    const p = gl.createProgram();
    gl.attachShader(p, vs);
    gl.attachShader(p, fs);
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      throw new Error("WebGL1 link error: " + gl.getProgramInfoLog(p));
    }
    return p;
  }

  const VS_SRC = `
    attribute vec2 aPos;
    attribute vec2 aUv;
    attribute float aShade;
    uniform vec4 uBox;      // x, y, s, unused
    uniform vec2 uViewport; // w, h (CSS px)
    varying vec2 vUv;
    varying float vShade;
    void main() {
      vec2 px = uBox.xy + aPos * uBox.z;
      vec2 ndc = vec2(
        (px.x / uViewport.x) * 2.0 - 1.0,
        1.0 - (px.y / uViewport.y) * 2.0
      );
      vUv = aUv;
      vShade = aShade;
      gl_Position = vec4(ndc, 0.0, 1.0);
    }
  `;

  const FS_SRC = `
    precision highp float;
    varying vec2 vUv;
    varying float vShade;

    uniform sampler2D uTexA;
    uniform sampler2D uTexB;
    uniform sampler2D uHairA;
    uniform sampler2D uHairB;
    uniform sampler2D uClean;
    uniform sampler2D uSmile;

    uniform float uMix;
    uniform float uIsSmileA;
    uniform float uIsSmileB;
    uniform float uBottomFade;

    // Live face controls (resting smile expression)
    uniform vec4 uEyeL;       // cx, cy, rx, ry
    uniform vec4 uEyeR;
    uniform vec2 uIrisL;
    uniform vec2 uIrisR;
    uniform float uIrisRadL;
    uniform float uIrisRadR;
    uniform vec2 uGazeL;
    uniform vec2 uGazeR;
    uniform float uBlinkL;    // 0 = open, 1 = closed
    uniform float uBlinkR;

    // Kiss & blush
    uniform vec4 uCleanMouth; // wide smile erase bounds
    uniform vec4 uKissMouth;  // sculpted centered kiss lips cx, cy, rx, ry
    uniform float uKissAmt;
    uniform vec2 uBlushL;
    uniform vec2 uBlushR;
    uniform float uBlushAmt;

    // Hair dye
    uniform vec3 uDyeColor;
    uniform float uDyeAmt;

    vec4 applyAliveSmile(vec2 uv) {
      vec4 base = texture2D(uSmile, uv);
      if (base.a < 0.01) return base;
      vec3 rgb = base.rgb;
      vec3 auxS = texture2D(uHairA, uv).rgb; // R=hair, G=exact eye opening behind glasses, B=lens tint

      // 1) Procedural Pixar Live Eyes & Curved Almond Eyelids (blends seamlessly to original render at rest!)
      if (auxS.g > 0.015) {
        float useR = step(0.535, uv.x);
        vec4 e = mix(uEyeL, uEyeR, useR);
        vec2 ic = mix(uIrisL, uIrisR, useR);
        vec2 gz = mix(uGazeL, uGazeR, useR);
        float blink = mix(uBlinkL, uBlinkR, useR);
        float irad = mix(uIrisRadL, uIrisRadR, useR);

        float aliveEye = smoothstep(0.0022, 0.0085, length(gz) + blink * 0.06);
        vec3 eyeRgb = rgb;
        if (aliveEye > 0.005) {
          vec3 cleanRgb = texture2D(uClean, uv).rgb;
          vec2 dIris = (uv - (ic + gz)) / vec2(irad * 0.96, irad * 0.98);
          float rIris = length(dIris);
          float irisMask = (1.0 - smoothstep(0.78, 1.02, rIris)) * smoothstep(0.05, 0.42, auxS.g);

          // Luminous chestnut-honey Pixar iris matching Hei + soft specular catchlights & plum-smoked lens tint
          float limbal = smoothstep(0.72, 0.98, rIris);
          float fibers = sin(atan(dIris.y, dIris.x) * 26.0) * 0.024 * (1.0 - limbal);
          float lowerWarm = smoothstep(-0.20, 0.65, dIris.y) * (1.0 - limbal * 0.50);
          vec3 irisCol = mix(vec3(0.32, 0.16, 0.095), vec3(0.46, 0.25, 0.13), lowerWarm) + vec3(fibers);
          irisCol = mix(irisCol, vec3(0.14, 0.07, 0.045), limbal);
          float pupil = 1.0 - smoothstep(0.34, 0.46, rIris);
          irisCol = mix(irisCol, vec3(0.04, 0.022, 0.022), pupil);

          float catchMain = exp(-dot(dIris - vec2(-0.26, -0.26), dIris - vec2(-0.26, -0.26)) / (0.14 * 0.14));
          float catchFill = exp(-dot(dIris - vec2(0.22, 0.30), dIris - vec2(0.22, 0.30)) / (0.075 * 0.075));
          irisCol += vec3(0.92, 0.94, 0.98) * (0.76 * catchMain + 0.22 * catchFill);

          float lidAO = mix(0.78, 1.0, smoothstep(e.y - e.w * 0.85, e.y + e.w * 0.10, uv.y));
          irisCol *= lidAO * mix(vec3(1.0), vec3(0.76, 0.69, 0.71), auxS.b);
          vec3 dynRgb = mix(cleanRgb, irisCol, irisMask);

          // Curved almond upper eyelid arch & warm orbital skin with soft cast shadow below lash
          if (blink > 0.01) {
            vec2 rel = (uv - e.xy) / e.zw;
            float arch = e.w * (0.36 * rel.x * rel.x);
            float topEdge = e.y - e.w * 1.04 + arch;
            float botEdge = e.y + e.w * 0.98 - arch * 0.60;
            float lidY = mix(topEdge, botEdge, blink);
            // Soft downward shadow cast by upper lid onto sclera/iris
            float dropShadow = exp(-pow(max(0.0, uv.y - lidY) / (e.w * 0.22), 2.0)) * step(lidY, uv.y) * smoothstep(0.04, 0.35, blink);
            dynRgb *= (1.0 - 0.30 * dropShadow);
            if (uv.y < lidY + 0.003) {
              float vt = clamp((uv.y - (e.y - e.w)) / max(0.001, 2.0 * e.w), 0.0, 1.0);
              vec3 lidCol = mix(vec3(0.75, 0.50, 0.40), vec3(0.64, 0.40, 0.32), vt);
              lidCol *= mix(vec3(1.0), vec3(0.76, 0.69, 0.71), auxS.b);
              float lashBand = exp(-pow((uv.y - lidY) / (e.w * 0.11), 2.0));
              lidCol = mix(lidCol, vec3(0.15, 0.075, 0.065), lashBand * 0.64 * smoothstep(0.04, 0.25, blink));
              float cover = smoothstep(-0.0025, 0.0025, lidY - uv.y) * smoothstep(0.0, 0.14, blink);
              dynRgb = mix(dynRgb, lidCol, cover);
            }
          }
          eyeRgb = mix(rgb, dynRgb, aliveEye);
        }
        rgb = mix(rgb, eyeRgb, smoothstep(0.06, 0.46, auxS.g));
      }

      // 2) Smooth Sculpted 3D Kiss Lips (centered at Cupid's bow, full corner erase via uCleanMouth)
      if (uKissAmt > 0.005) {
        vec2 mRel = (uv - uCleanMouth.xy) / vec2(uCleanMouth.z * 1.15, uCleanMouth.w * 1.24);
        float cleanMask = 1.0 - smoothstep(0.62, 1.02, length(mRel));
        rgb = mix(rgb, texture2D(uClean, uv).rgb, cleanMask * uKissAmt);

        vec2 d = uv - uKissMouth.xy;
        float ca = cos(-0.05), sa = sin(-0.05);
        vec2 rd = vec2(d.x * ca - d.y * sa, d.x * sa + d.y * ca);
        vec2 lipRel = rd / vec2(uKissMouth.z * 0.86, uKissMouth.w * 0.92);
        // Soft Cupid's bow upper lip + fuller plump lower lip
        float cupid = (lipRel.y < 0.0) ? (0.18 * exp(-lipRel.x * lipRel.x * 9.0) - 0.10 * exp(-pow((abs(lipRel.x) - 0.42) * 3.5, 2.0))) : 0.0;
        float ld = length(vec2(lipRel.x, lipRel.y + cupid));
        if (ld < 1.32) {
          float lipMask = 1.0 - smoothstep(0.82, 1.00, ld);
          float vGrad = clamp(lipRel.y * 0.52 + 0.5, 0.0, 1.0);
          vec3 lipCol = mix(vec3(0.84, 0.49, 0.44), vec3(0.64, 0.30, 0.29), vGrad);
          float hi = exp(-pow(lipRel.x * 1.7, 2.0) - pow((lipRel.y - 0.34) * 3.0, 2.0));
          lipCol += vec3(0.20, 0.14, 0.12) * hi;
          float crease = exp(-pow(lipRel.y * 6.5, 2.0)) * (1.0 - smoothstep(0.32, 0.85, abs(lipRel.x)));
          lipCol *= (1.0 - 0.44 * crease);
          float shw = exp(-pow(lipRel.x * 1.4, 2.0) - pow((lipRel.y - 1.05) * 3.0, 2.0)) * 0.14;
          rgb *= (1.0 - shw * uKissAmt);
          rgb = mix(rgb, lipCol, lipMask * uKissAmt);
        }
      }

      return vec4(rgb, base.a);
    }

    void main() {
      if (vUv.x < 0.0 || vUv.x > 1.0 || vUv.y < 0.0 || vUv.y > 1.0) discard;

      vec4 colA = (uIsSmileA > 0.5) ? applyAliveSmile(vUv) : texture2D(uTexA, vUv);
      vec4 colB = (uIsSmileB > 0.5) ? applyAliveSmile(vUv) : texture2D(uTexB, vUv);

      float a = mix(colA.a, colB.a, uMix);
      if (a < 0.01) discard;
      vec3 rgb = mix(colA.rgb, colB.rgb, uMix);

      // Cheek blush (kiss or pulled)
      if (uBlushAmt > 0.005) {
        float bL = exp(-dot(vUv - uBlushL, vUv - uBlushL) / (0.044 * 0.044));
        float bR = exp(-dot(vUv - uBlushR, vUv - uBlushR) / (0.044 * 0.044));
        float bMask = clamp((bL + bR) * 0.30 * uBlushAmt, 0.0, 0.50);
        rgb = mix(rgb, vec3(1.0, 0.42, 0.45), bMask);
      }

      // Natural strand-preserving hair dye (Channel R of *-hair.png)
      if (uDyeAmt > 0.005) {
        float hA = texture2D(uHairA, vUv).r;
        float hB = texture2D(uHairB, vUv).r;
        float hm = mix(hA, hB, uMix);
        if (hm > 0.02) {
          float lum = dot(rgb, vec3(0.299, 0.587, 0.114));
          vec3 deepCol = uDyeColor * 0.28;
          vec3 midCol = uDyeColor * 1.12;
          vec3 hiCol = mix(uDyeColor, vec3(1.0), 0.55);
          vec3 dyed = mix(deepCol, midCol, smoothstep(0.05, 0.45, lum));
          dyed = mix(dyed, hiCol, smoothstep(0.48, 0.85, lum) * 0.65);
          rgb = mix(rgb, clamp(dyed, 0.0, 1.0), clamp(hm * uDyeAmt * 0.92, 0.0, 0.94));
        }
      }

      // Dynamic deformation lighting (stretched highlights, bunched shadows)
      rgb = clamp(rgb * vShade, 0.0, 1.0);

      // Soft bottom alpha fade when picture bottom doesn't touch screen bottom
      if (uBottomFade > 0.5) {
        a *= smoothstep(0.995, 0.90, vUv.y);
      }

      gl_FragColor = vec4(rgb * a, a);
    }
  `;

  window.initHeiSquish = function initHeiSquish(opts) {
    const container = opts.container;
    const canvas = opts.canvas;
    const fallbackImg = opts.fallbackImg || null;
    const wordmarkEl = opts.wordmarkEl || null;
    const hintEl = opts.hintEl || null;
    const assetRoot = (opts.assetRoot || "assets/hei-squish").replace(/\/+$/, "");
    const multiSection = Boolean(opts.multiSection);
    const reducedMotion = opts.reducedMotion ?? window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let currentOutfit = opts.outfit === "drop001" ? "drop001" : "base";
    let currentBackdrop = opts.backdrop === "crimson" ? "crimson" : "dark";
    let destroyed = false;
    let paused = false;
    let zones = JSON.parse(JSON.stringify(DEFAULT_ZONES));

    // GL context
    const gl = canvas.getContext("webgl", { alpha: true, antialias: true, premultipliedAlpha: true });
    if (!gl) {
      return {
        setOutfit: () => {},
        setBackdrop: () => {},
        pause: () => {},
        resume: () => {},
        destroy: () => {},
      };
    }

    const prog = createProgram(gl, VS_SRC, FS_SRC);
    gl.useProgram(prog);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);

    // Uniform & attribute locations
    const loc = {
      aPos: gl.getAttribLocation(prog, "aPos"),
      aUv: gl.getAttribLocation(prog, "aUv"),
      aShade: gl.getAttribLocation(prog, "aShade"),
      uBox: gl.getUniformLocation(prog, "uBox"),
      uViewport: gl.getUniformLocation(prog, "uViewport"),
      uTexA: gl.getUniformLocation(prog, "uTexA"),
      uTexB: gl.getUniformLocation(prog, "uTexB"),
      uHairA: gl.getUniformLocation(prog, "uHairA"),
      uHairB: gl.getUniformLocation(prog, "uHairB"),
      uClean: gl.getUniformLocation(prog, "uClean"),
      uSmile: gl.getUniformLocation(prog, "uSmile"),
      uMix: gl.getUniformLocation(prog, "uMix"),
      uIsSmileA: gl.getUniformLocation(prog, "uIsSmileA"),
      uIsSmileB: gl.getUniformLocation(prog, "uIsSmileB"),
      uBottomFade: gl.getUniformLocation(prog, "uBottomFade"),
      uEyeL: gl.getUniformLocation(prog, "uEyeL"),
      uEyeR: gl.getUniformLocation(prog, "uEyeR"),
      uIrisL: gl.getUniformLocation(prog, "uIrisL"),
      uIrisR: gl.getUniformLocation(prog, "uIrisR"),
      uIrisRadL: gl.getUniformLocation(prog, "uIrisRadL"),
      uIrisRadR: gl.getUniformLocation(prog, "uIrisRadR"),
      uGazeL: gl.getUniformLocation(prog, "uGazeL"),
      uGazeR: gl.getUniformLocation(prog, "uGazeR"),
      uBlinkL: gl.getUniformLocation(prog, "uBlinkL"),
      uBlinkR: gl.getUniformLocation(prog, "uBlinkR"),
      uCleanMouth: gl.getUniformLocation(prog, "uCleanMouth"),
      uKissMouth: gl.getUniformLocation(prog, "uKissMouth"),
      uKissAmt: gl.getUniformLocation(prog, "uKissAmt"),
      uBlushL: gl.getUniformLocation(prog, "uBlushL"),
      uBlushR: gl.getUniformLocation(prog, "uBlushR"),
      uBlushAmt: gl.getUniformLocation(prog, "uBlushAmt"),
      uDyeColor: gl.getUniformLocation(prog, "uDyeColor"),
      uDyeAmt: gl.getUniformLocation(prog, "uDyeAmt"),
    };

    // Grid arrays (73x73 = 5329 nodes)
    const S = GRID_N + 1;
    const NODE_COUNT = S * S;
    const restX = new Float32Array(NODE_COUNT);
    const restY = new Float32Array(NODE_COUNT);
    const dispX = new Float32Array(NODE_COUNT);
    const dispY = new Float32Array(NODE_COUNT);
    const velX = new Float32Array(NODE_COUNT);
    const velY = new Float32Array(NODE_COUNT);
    const accX = new Float32Array(NODE_COUNT);
    const accY = new Float32Array(NODE_COUNT);
    const omega2 = new Float32Array(NODE_COUNT);
    const headW = new Float32Array(NODE_COUNT);

    const posOut = new Float32Array(NODE_COUNT * 2);
    const uvStatic = new Float32Array(NODE_COUNT * 2);
    const shadeOut = new Float32Array(NODE_COUNT);

    for (let j = 0; j < S; j++) {
      const y = -MARGIN + j * H_STEP;
      for (let i = 0; i < S; i++) {
        const x = -MARGIN + i * H_STEP;
        const k = j * S + i;
        restX[k] = x;
        restY[k] = y;
        uvStatic[k * 2] = x;
        uvStatic[k * 2 + 1] = y;
        omega2[k] = W_FREQ * W_FREQ * (1 + 2.5 * smoothstep(0.68, 0.86, y));
        headW[k] = 1 - smoothstep(0.66, 0.78, y);
        shadeOut[k] = 1;
      }
    }

    // Indices
    const indices = new Uint16Array(GRID_N * GRID_N * 6);
    let idxPtr = 0;
    for (let j = 0; j < GRID_N; j++) {
      for (let i = 0; i < GRID_N; i++) {
        const a = j * S + i;
        const b = a + 1;
        const c = (j + 1) * S + i;
        const d = c + 1;
        indices[idxPtr++] = a;
        indices[idxPtr++] = c;
        indices[idxPtr++] = b;
        indices[idxPtr++] = b;
        indices[idxPtr++] = c;
        indices[idxPtr++] = d;
      }
    }

    const bufPos = gl.createBuffer();
    const bufUv = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, bufUv);
    gl.bufferData(gl.ARRAY_BUFFER, uvStatic, gl.STATIC_DRAW);

    const bufShade = gl.createBuffer();
    const bufIdx = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, bufIdx);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);

    // Hit-test 256x256 offscreen data
    const HIT_SIZE = 256;
    let alphaHit = null; // Uint8Array(256*256)
    let hairHit = null;  // Uint8Array(256*256)

    function extractChannel(img, channelIndex) {
      const c = document.createElement("canvas");
      c.width = HIT_SIZE;
      c.height = HIT_SIZE;
      const ctx = c.getContext("2d");
      ctx.drawImage(img, 0, 0, HIT_SIZE, HIT_SIZE);
      const d = ctx.getImageData(0, 0, HIT_SIZE, HIT_SIZE).data;
      const out = new Uint8Array(HIT_SIZE * HIT_SIZE);
      for (let i = 0; i < out.length; i++) out[i] = d[i * 4 + channelIndex];
      return out;
    }

    function createTextureFromImage(img) {
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
      return tex;
    }

    const outfits = { base: null, drop001: null };
    let texturesReady = false;

    function loadImage(url) {
      return new Promise((resolve, reject) => {
        const img = new Image();
        img.crossOrigin = "anonymous";
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error("Failed to load " + url));
        img.src = url;
      });
    }

    const PACK_VER = "20261227j";
    async function loadOutfitPack(outfitName) {
      const dir = `${assetRoot}/${outfitName}`;
      const names = [...EXPRESSIONS, ...EXPRESSIONS.map((e) => `${e}-hair`), "clean"];
      const entries = await Promise.all(
        names.map(async (name) => [name, await loadImage(`${dir}/${name}.png?v=${PACK_VER}`)])
      );
      const map = Object.fromEntries(entries);
      const textures = {};
      for (const [k, img] of Object.entries(map)) {
        textures[k] = createTextureFromImage(img);
      }
      return {
        textures,
        alphaMask: extractChannel(map.smile, 3),
        hairMask: extractChannel(map["smile-hair"], 0),
        smileSrc: map.smile.src,
      };
    }

    // Initial drop-in wobble on head nodes
    function applyDropWobble(amt = 0.9) {
      for (let k = 0; k < NODE_COUNT; k++) {
        velY[k] += amt * headW[k];
      }
    }

    async function bootstrap() {
      try {
        const zRes = await fetch(`${assetRoot}/zones.json?v=${PACK_VER}`);
        if (zRes.ok) {
          const zJson = await zRes.json();
          zones = { ...DEFAULT_ZONES, ...zJson };
        }
      } catch {}

      try {
        const pack = await loadOutfitPack(currentOutfit);
        if (destroyed) return;
        outfits[currentOutfit] = pack;
        alphaHit = pack.alphaMask;
        hairHit = pack.hairMask;
        texturesReady = true;
        canvas.dataset.ready = "1";
        canvas.classList.add("is-ready");
        if (fallbackImg) fallbackImg.classList.add("is-hidden");
        applyDropWobble(0.9);

        // Background preload secondary outfit for zero-latency switching
        const other = currentOutfit === "base" ? "drop001" : "base";
        loadOutfitPack(other).then((p) => {
          if (!destroyed) outfits[other] = p;
        }).catch(() => {});
      } catch (err) {
        console.error("Hei Squish texture load failed:", err);
      }
    }

    // Layout box calculation
    let vw = 1440, vh = 856;
    let boxX = 0, boxY = 0, boxS = 700, bottomFade = 0;

    function layoutBox() {
      const rect = container.getBoundingClientRect();
      vw = Math.max(1, rect.width);
      vh = Math.max(1, rect.height);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(vw * dpr);
      canvas.height = Math.round(vh * dpr);
      gl.viewport(0, 0, canvas.width, canvas.height);

      if (vw <= 760) {
        boxS = Math.min(vw * 1.55, vh * 0.8);
        boxX = vw * 0.5 - boxS * 0.513;
        let wmBottom = 56 + vw * 0.14;
        if (wordmarkEl) {
          const wr = wordmarkEl.getBoundingClientRect();
          wmBottom = wr.bottom - rect.top;
        }
        boxY = Math.min(vh - boxS, wmBottom - boxS * 0.07);
      } else {
        boxS = Math.min(vh * 0.917, vw * 0.68);
        boxX = vw * 0.5 - boxS * 0.5 + vw * 0.0108;
        boxY = vh - boxS;
      }

      bottomFade = (boxY + boxS < vh - 2) ? 1.0 : 0.0;

      if (fallbackImg) {
        fallbackImg.style.left = `${boxX}px`;
        fallbackImg.style.top = `${boxY}px`;
        fallbackImg.style.width = `${boxS}px`;
        fallbackImg.style.height = `${boxS}px`;
      }
      if (hintEl) {
        hintEl.style.left = `${boxX + boxS * 0.78}px`;
        hintEl.style.top = `${boxY + boxS * 0.48}px`;
      }
    }

    const ro = new ResizeObserver(layoutBox);
    ro.observe(container);
    layoutBox();

    // Neck springs
    let neckLean = 0, neckLeanV = 0;
    let neckShiftX = 0, neckShiftY = 0, neckShiftVX = 0, neckShiftVY = 0;

    function clientToRawUV(clientX, clientY) {
      const r = container.getBoundingClientRect();
      const px = clientX - r.left;
      const py = clientY - r.top;
      return [(px - boxX) / boxS, (py - boxY) / boxS];
    }

    function inverseNeckUV(u, v) {
      // Inverse approximation around neckPivot
      const hw = 1 - smoothstep(0.66, 0.78, v);
      const px = zones.neckPivot[0];
      const py = zones.neckPivot[1];
      let iu = u - neckShiftX * hw;
      let iv = v - neckShiftY * hw;
      const dx = iu - px, dy = iv - py;
      const ca = Math.cos(-neckLean * hw), sa = Math.sin(-neckLean * hw);
      iu = px + dx * ca - dy * sa;
      iv = py + dx * sa + dy * ca;
      return [iu, iv];
    }

    function hitTest(u, v) {
      if (!alphaHit || !hairHit) return null;
      if (u < 0 || u >= 1 || v < 0 || v >= 1) return null;
      const ix = clamp((u * HIT_SIZE) | 0, 0, HIT_SIZE - 1);
      const iy = clamp((v * HIT_SIZE) | 0, 0, HIT_SIZE - 1);
      const a = alphaHit[iy * HIT_SIZE + ix] / 255;
      if (a < 0.5) return null;

      const inEll = (z) => {
        const dx = (u - z[0]) / z[2];
        const dy = (v - z[1]) / z[3];
        return dx * dx + dy * dy <= 1.0;
      };
      if (inEll(zones.mouth)) return "mouth";
      if (inEll(zones.eyeL) || inEll(zones.eyeR)) return "eye";
      if (inEll(zones.nose)) return "nose";
      if (inEll(zones.earL) || inEll(zones.earR)) return "ear";
      const hVal = hairHit[iy * HIT_SIZE + ix] / 255;
      if (hVal > 0.35) return "hair";
      return v < zones.faceBottomV ? "face" : "body";
    }

    // Floating hearts & ACRETA stars (DOM SVGs)
    function spawnParticle(kind, uvX, uvY) {
      const el = document.createElement("div");
      el.className = `squish-float squish-float--${kind}`;
      const size = Math.max(18, boxS * (kind === "heart" ? 0.038 : (0.026 + Math.random() * 0.008)));
      const left = boxX + uvX * boxS + (Math.random() - 0.5) * 24;
      const top = boxY + uvY * boxS + (Math.random() - 0.5) * 14;
      const drift = (Math.random() - 0.5) * 60;
      const rot = (Math.random() - 0.5) * 40;
      el.style.width = `${size}px`;
      el.style.height = `${size}px`;
      el.style.left = `${left - size * 0.5}px`;
      el.style.top = `${top - size * 0.5}px`;
      el.style.setProperty("--dx", `${drift.toFixed(1)}px`);
      el.style.setProperty("--rot", `${rot.toFixed(1)}deg`);

      if (kind === "heart") {
        el.innerHTML = `<svg viewBox="0 0 24 24" fill="#ff2e4c"><path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/></svg>`;
      } else {
        const col = Math.random() < 0.55 ? "#d7ff3b" : "#ffd23f";
        el.innerHTML = `<svg viewBox="0 0 32 32" fill="${col}"><path d="M16 0 Q18 14 32 16 Q18 18 16 32 Q14 18 0 16 Q14 14 16 0 Z"/></svg>`;
      }
      container.appendChild(el);
      setTimeout(() => el.remove(), 1450);
    }

    // Expression & crossfade state
    let texA = "smile", texB = "smile";
    let mixT = 1, mixDur = 110;
    let timedMood = null; // { expr, until }
    let kissUntil = 0;
    let squintAmt = 0;
    let hoverZone = null;
    let hoverSince = 0;
    const grabTimestamps = [];
    let nextHeartAt = 0;

    // Hair dye state
    let dyeIndex = 0;
    let dyeFrom = [0.42, 0.24, 0.16];
    let dyeTo = [0.42, 0.24, 0.16];
    let dyeAmtFrom = 0, dyeAmtTo = 0, dyeT = 1;

    // Pointer interaction state
    let activePointerId = null;
    let pointerType = "mouse";
    let grabZone = null;
    let grabStartRawU = 0, grabStartRawV = 0;
    let grabStartTime = 0;
    let grabCurRawU = 0, grabCurRawV = 0;
    let peakPull = 0;
    let hasGrabbedOnce = false;
    let grabWeights = null;
    let grabOffX = null, grabOffY = null;

    let cursorU = 0.5, cursorV = 0.5;
    let lastCursorMove = 0;
    let lastCursorVelAt = 0;
    let cursorVelX = 0, cursorVelY = 0;
    let prevCurU = 0.5, prevCurV = 0.5, prevCurTime = 0;

    // Eyes, blinks, idle routines
    let kissSmooth = 0;
    let blushSmooth = 0;
    let gazeX = 0, gazeY = 0;
    let nextBlinkAt = performance.now() + 2000;
    let blinkState = null; // { start, doubleDone }
    let winkLeft = 0, winkRight = 0;
    let idleState = null; // { kind, start, dur }
    let lastIdleKind = "";
    let nextIdleAt = performance.now() + 4500;
    let dozeJoltNeeded = false;

    function setExpression(targetExpr) {
      if (targetExpr === texB) return;
      texA = mixT > 0.5 ? texB : texA;
      texB = targetExpr;
      mixT = 0;
      mixDur = (targetExpr === "dazed" || targetExpr === "fedUp") ? 160 : 110;
    }

    function computeWantedExpr(now) {
      if (activePointerId !== null) {
        const dx = grabCurRawU - grabStartRawU;
        const dy = grabCurRawV - grabStartRawV;
        return Math.hypot(dx, dy) > 0.045 ? "pulled" : "held";
      }
      if (timedMood && now < timedMood.until) {
        return timedMood.expr;
      }
      timedMood = null;
      if (pointerType !== "touch" && hoverZone && now - hoverSince > 120) {
        if (hoverZone === "mouth") return "smile"; // kiss activates via kissUntil below
        if (hoverZone === "ear") return "held";
        if (hoverZone !== "hair") return "hovered";
      }
      return "smile";
    }

    function pokeRadial(cu, cv, strength, radius) {
      const r2 = radius * radius;
      for (let k = 0; k < NODE_COUNT; k++) {
        const dx = restX[k] - cu;
        const dy = restY[k] - cv;
        const d2 = dx * dx + dy * dy;
        if (d2 > r2 * 4 || d2 < 1e-8) continue;
        const w = Math.exp(-d2 / (r2 * 0.45));
        const len = Math.sqrt(d2);
        velX[k] += (dx / len) * strength * w;
        velY[k] += (dy / len) * strength * w;
      }
    }

    function cycleHairDye() {
      const curColor = HAIR_DYES[dyeIndex].rgb || [0.42, 0.24, 0.16];
      const curAmt = dyeAmtTo;
      dyeIndex = (dyeIndex + 1) % HAIR_DYES.length;
      const next = HAIR_DYES[dyeIndex];
      dyeFrom = curColor;
      dyeAmtFrom = curAmt;
      dyeTo = next.rgb || [0.42, 0.24, 0.16];
      dyeAmtTo = next.rgb ? 1.0 : 0.0;
      dyeT = 0;
    }

    function cancelIdle(wakeShock) {
      if (idleState && idleState.kind === "doze" && wakeShock) {
        timedMood = { expr: "held", until: performance.now() + 450 };
        for (let k = 0; k < NODE_COUNT; k++) velY[k] -= 0.25 * headW[k];
      }
      idleState = null;
      winkLeft = 0;
      winkRight = 0;
      nextIdleAt = performance.now() + 4500;
    }

    container.addEventListener("pointerdown", (e) => {
      if (e.target.closest("a, button, input, select")) return;
      if (!texturesReady) return;
      pointerType = e.pointerType || "mouse";
      const [ru, rv] = clientToRawUV(e.clientX, e.clientY);
      const [iu, iv] = inverseNeckUV(ru, rv);
      const z = hitTest(iu, iv);
      if (!z) return;

      if (multiSection && e.pointerType === "touch") {
        // Touching directly on Hei captures the drag so page won't scroll accidentally
        e.preventDefault();
      }
      try { container.setPointerCapture(e.pointerId); } catch {}
      cancelIdle(false);

      if (!hasGrabbedOnce) {
        hasGrabbedOnce = true;
        if (hintEl) hintEl.classList.add("is-dismissed");
      }

      activePointerId = e.pointerId;
      grabZone = z;
      grabStartRawU = ru;
      grabStartRawV = rv;
      grabCurRawU = ru;
      grabCurRawV = rv;
      grabStartTime = performance.now();
      peakPull = 0;
      lastCursorMove = grabStartTime;

      const R = z === "body" ? 0.12 : 0.10;
      const r2 = R * R;
      if (!grabWeights) {
        grabWeights = new Float32Array(NODE_COUNT);
        grabOffX = new Float32Array(NODE_COUNT);
        grabOffY = new Float32Array(NODE_COUNT);
      }
      for (let k = 0; k < NODE_COUNT; k++) {
        const px = restX[k] + dispX[k];
        const py = restY[k] + dispY[k];
        const dx = px - ru;
        const dy = py - rv;
        const d2 = dx * dx + dy * dy;
        if (d2 > 4 * r2) {
          grabWeights[k] = 0;
        } else {
          grabWeights[k] = Math.exp(-d2 / (r2 * 0.45));
          grabOffX[k] = dx;
          grabOffY[k] = dy;
        }
      }
      container.style.cursor = "grabbing";
    });

    container.addEventListener("pointermove", (e) => {
      if (!texturesReady) return;
      pointerType = e.pointerType || "mouse";
      const now = performance.now();
      const [ru, rv] = clientToRawUV(e.clientX, e.clientY);

      if (activePointerId === e.pointerId) {
        grabCurRawU = ru;
        grabCurRawV = rv;
        const pLen = Math.hypot(ru - grabStartRawU, rv - grabStartRawV);
        if (pLen > peakPull) peakPull = pLen;
        lastCursorMove = now;
        return;
      }

      if (pointerType !== "touch") {
        const dt = Math.max(0.004, (now - prevCurTime) / 1000);
        const vx = clamp((ru - prevCurU) / dt, -5, 5);
        const vy = clamp((rv - prevCurV) / dt, -5, 5);
        cursorVelX = cursorVelX * 0.5 + vx * 0.5;
        cursorVelY = cursorVelY * 0.5 + vy * 0.5;
        prevCurU = ru;
        prevCurV = rv;
        prevCurTime = now;
        cursorU = ru;
        cursorV = rv;
        lastCursorMove = now;
        lastCursorVelAt = now;
        cancelIdle(true);

        const [iu, iv] = inverseNeckUV(ru, rv);
        const z = hitTest(iu, iv);
        if (z !== hoverZone) {
          hoverZone = z;
          hoverSince = now;
        }
        container.style.cursor = z === "hair" ? "pointer" : z ? "grab" : "";
      }
    });

    function releasePointer(e) {
      if (activePointerId !== e.pointerId) return;
      const now = performance.now();
      const elapsed = now - grabStartTime;
      const movePx = Math.hypot((grabCurRawU - grabStartRawU) * boxS, (grabCurRawV - grabStartRawV) * boxS);
      const isTap = peakPull < 0.03 || (elapsed < 320 && movePx < 7);

      if (isTap) {
        const [iu, iv] = inverseNeckUV(grabStartRawU, grabStartRawV);
        if (grabZone === "hair") {
          cycleHairDye();
          timedMood = { expr: "held", until: now + 450 };
          for (let k = 0; k < NODE_COUNT; k++) velY[k] -= 0.35 * headW[k];
          for (let s = 0; s < 4; s++) {
            setTimeout(() => !destroyed && spawnParticle("star", 0.50 + (Math.random() - 0.5) * 0.25, 0.08), s * 70);
          }
        } else if (grabZone === "mouth") {
          kissUntil = now + 1300;
          nextHeartAt = now;
        } else if (grabZone === "nose" || grabZone === "eye") {
          pokeRadial(iu, iv, -0.8, 0.06);
          timedMood = { expr: "pulled", until: now + 520 };
        } else {
          const dir = grabZone === "ear" ? 0.7 : -0.7;
          pokeRadial(iu, iv, dir, 0.07);
          timedMood = { expr: "held", until: now + 380 };
        }
      } else {
        // Real stretch release
        while (grabTimestamps.length && now - grabTimestamps[0] > 15000) grabTimestamps.shift();
        grabTimestamps.push(now);
        if (grabTimestamps.length >= 4) {
          grabTimestamps.length = 0;
          timedMood = { expr: "fedUp", until: now + 2600 };
        } else {
          const ratio = Math.min(1, peakPull / 0.3);
          const dur = 600 + 2000 * ratio;
          timedMood = { expr: "dazed", until: now + dur };
          if (ratio > 0.35) {
            for (let s = 0; s < 3; s++) {
              setTimeout(() => !destroyed && spawnParticle("star", 0.48 + (Math.random() - 0.5) * 0.28, 0.09), s * 120);
            }
          }
        }
      }

      activePointerId = null;
      grabZone = null;
      container.style.cursor = hoverZone === "hair" ? "pointer" : hoverZone ? "grab" : "";
    }

    container.addEventListener("pointerup", releasePointer);
    container.addEventListener("pointercancel", releasePointer);
    container.addEventListener("pointerleave", () => {
      hoverZone = null;
      container.style.cursor = "";
    });

    // Main loop
    let lastTime = performance.now();
    let accum = 0;
    let rafId = 0;

    function tick(now) {
      if (destroyed) return;
      rafId = requestAnimationFrame(tick);
      if (paused || !texturesReady) return;

      const frameDt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      // Velocity decay when cursor stops
      if (now - lastCursorVelAt > 60) {
        cursorVelX *= 0.8;
        cursorVelY *= 0.8;
      }

      // Compute soft-limited rubber-band pull target
      let pullX = 0, pullY = 0;
      let grabStartAboveBody = false;
      if (activePointerId !== null) {
        const dx = grabCurRawU - grabStartRawU;
        const dy = grabCurRawV - grabStartRawV;
        const len = Math.hypot(dx, dy);
        if (len > 1e-6) {
          const lim = 0.3 * Math.tanh(len / 0.3);
          pullX = (dx / len) * lim;
          pullY = (dy / len) * lim;
        }
        grabStartAboveBody = grabStartRawV < 0.78;
      }

      // Neck target
      let leanTarget = 0, shiftTX = 0, shiftTY = 0;
      if (activePointerId !== null && grabStartAboveBody) {
        leanTarget = clamp(pullX * 0.8, -0.22, 0.22);
        shiftTX = pullX * 0.1;
        shiftTY = pullY * 0.08;
      } else {
        leanTarget = clamp((cursorU - 0.5) * 0.05, -0.04, 0.04);
      }

      // Idle routines (when resting and motion allowed)
      const isResting = activePointerId === null && (!timedMood || now >= timedMood.until) && now >= kissUntil && (!hoverZone || hoverZone === "hair");
      if (!reducedMotion && isResting && !idleState && now > nextIdleAt && now - lastCursorMove > 4500) {
        const kinds = ["shifty", "roll", "wink", "kiss", "doze"].filter((k) => k !== lastIdleKind);
        const pick = kinds[(Math.random() * kinds.length) | 0];
        lastIdleKind = pick;
        const durMap = { shifty: 2400, roll: 1600, wink: 650, kiss: 1300, doze: 5800 };
        idleState = { kind: pick, start: now, dur: durMap[pick] };
        dozeJoltNeeded = (pick === "doze");
        if (pick === "kiss") {
          kissUntil = now + 1300;
          nextHeartAt = now;
        }
      }

      // Evaluate current idle routine offsets
      let idleGazeX = 0, idleGazeY = 0, idleHasGaze = false;
      let dozeHeavy = 0;
      winkLeft = 0;
      winkRight = 0;
      if (idleState) {
        const p = (now - idleState.start) / idleState.dur;
        if (p >= 1) {
          if (dozeJoltNeeded) {
            timedMood = { expr: "held", until: now + 450 };
            for (let k = 0; k < NODE_COUNT; k++) velY[k] -= 0.25 * headW[k];
          }
          idleState = null;
          nextIdleAt = now + 3000 + Math.random() * 2500;
        } else {
          if (idleState.kind === "shifty") {
            idleHasGaze = true;
            idleGazeX = p < 0.35 ? -0.9 : p < 0.72 ? 0.9 : 0;
            idleGazeY = 0.08;
            squintAmt = Math.max(squintAmt, 0.25);
          } else if (idleState.kind === "roll") {
            idleHasGaze = true;
            const ang = Math.PI + p * Math.PI;
            idleGazeX = Math.cos(ang) * 0.85;
            idleGazeY = -Math.abs(Math.sin(ang)) * 0.95;
          } else if (idleState.kind === "wink") {
            winkRight = Math.sin(p * Math.PI);
          } else if (idleState.kind === "doze") {
            dozeHeavy = smoothstep(0.05, 0.7, p) * 0.78;
            leanTarget += Math.sin(p * Math.PI * 0.5) * 0.12;
          }
        }
      }

      // Determine active kiss & blush
      const hoverKiss = pointerType !== "touch" && hoverZone === "mouth" && now - hoverSince > 120 && activePointerId === null;
      const kissActive = hoverKiss || now < kissUntil;
      const wantedExpr = computeWantedExpr(now);
      setExpression(wantedExpr);

      // Update crossfade in real ms
      if (mixT < 1) {
        mixT = clamp(mixT + (frameDt * 1000) / mixDur, 0, 1);
      }
      if (dyeT < 1) {
        dyeT = clamp(dyeT + frameDt / 0.3, 0, 1);
      }

      // Kiss hearts & dazed stars
      if (kissActive && now >= nextHeartAt) {
        spawnParticle("heart", zones.mouth[0], zones.mouth[1] - 0.04);
        nextHeartAt = now + 420;
      }
      if (wantedExpr === "dazed" && Math.random() < 0.05) {
        spawnParticle("star", 0.5 + (Math.random() - 0.5) * 0.32, 0.09);
      }

      // Physics substeps (1/240s, max 12 steps)
      accum += frameDt;
      let steps = 0;
      while (accum >= FIXED_DT && steps < 12) {
        accum -= FIXED_DT;
        steps++;

        // Neck springs
        neckLeanV += (70 * (leanTarget - neckLean) - 7 * neckLeanV) * FIXED_DT;
        neckLean += neckLeanV * FIXED_DT;
        neckShiftVX += (60 * (shiftTX - neckShiftX) - 9 * neckShiftVX) * FIXED_DT;
        neckShiftVY += (60 * (shiftTY - neckShiftY) - 9 * neckShiftVY) * FIXED_DT;
        neckShiftX += neckShiftVX * FIXED_DT;
        neckShiftY += neckShiftVY * FIXED_DT;

        // Wave PDE over grid
        const invH2 = 1 / (H_STEP * H_STEP);
        for (let j = 0; j < S; j++) {
          const jU = j > 0 ? j - 1 : 0;
          const jD = j < GRID_N ? j + 1 : GRID_N;
          for (let i = 0; i < S; i++) {
            const k = j * S + i;
            const iL = i > 0 ? i - 1 : 0;
            const iR = i < GRID_N ? i + 1 : GRID_N;
            const kL = j * S + iL, kR = j * S + iR;
            const kU = jU * S + i, kD = jD * S + i;

            const dxC = dispX[k], dyC = dispY[k];
            const vxC = velX[k], vyC = velY[k];

            const lapDx = (dispX[kL] + dispX[kR] + dispX[kU] + dispX[kD] - 4 * dxC) * invH2;
            const lapDy = (dispY[kL] + dispY[kR] + dispY[kU] + dispY[kD] - 4 * dyC) * invH2;
            const lapVx = (velX[kL] + velX[kR] + velX[kU] + velX[kD] - 4 * vxC) * invH2;
            const lapVy = (velY[kL] + velY[kR] + velY[kU] + velY[kD] - 4 * vyC) * invH2;

            const w2 = omega2[k];
            let ax = C2 * lapDx - w2 * dxC - GAMMA * vxC + NU * lapVx;
            let ay = C2 * lapDy - w2 * dyC - GAMMA * vyC + NU * lapVy;

            // Active spring pull
            if (activePointerId !== null && grabWeights[k] > 0.001) {
              const gw = grabWeights[k];
              const tx = grabStartRawU + pullX + grabOffX[k] * (1 - 0.25 * gw);
              const ty = grabStartRawV + pullY + grabOffY[k] * (1 - 0.25 * gw);
              const curPx = restX[k] + dxC;
              const curPy = restY[k] + dyC;
              ax += gw * (4200 * (tx - curPx) - 90 * vxC);
              ay += gw * (4200 * (ty - curPy) - 90 * vyC);
            } else if (pointerType !== "touch" && hoverZone && now - lastCursorMove < 4000) {
              // Hover rub nudge
              const dx = restX[k] + dxC - cursorU;
              const dy = restY[k] + dyC - cursorV;
              const d2 = dx * dx + dy * dy;
              if (d2 < 0.0144) {
                const rubW = Math.exp(-d2 / (0.06 * 0.06));
                ax += 26 * rubW * (cursorVelX * 0.22 - vxC);
                ay += 26 * rubW * (cursorVelY * 0.22 - vyC);
              }
            }

            accX[k] = ax;
            accY[k] = ay;
          }
        }

        for (let k = 0; k < NODE_COUNT; k++) {
          let vx = clamp(velX[k] + accX[k] * FIXED_DT, -8, 8);
          let vy = clamp(velY[k] + accY[k] * FIXED_DT, -8, 8);
          let dx = dispX[k] + vx * FIXED_DT;
          let dy = dispY[k] + vy * FIXED_DT;
          if (Math.hypot(dx, dy) > 0.7) {
            dx = 0; dy = 0; vx = 0; vy = 0;
          }
          velX[k] = vx;
          velY[k] = vy;
          dispX[k] = dx;
          dispY[k] = dy;
        }
      }

      // Smooth kiss & blush slew (~140ms)
      const targetKiss = kissActive ? 1 : 0;
      const kissRate = 1 - Math.exp(-16 * frameDt);
      kissSmooth += (targetKiss - kissSmooth) * kissRate;
      const targetBlush = wantedExpr === "pulled" ? 1.45 : (kissActive ? 1.0 : 0.0);
      blushSmooth += (targetBlush - blushSmooth) * kissRate;

      // Blink timer (only while smile fully shown)
      const smileFull = texA === "smile" && texB === "smile";
      let blinkAmt = 0;
      if (smileFull && !blinkState && now >= nextBlinkAt && !idleState) {
        blinkState = { start: now, doubleDone: false };
      }
      if (blinkState) {
        const el = now - blinkState.start;
        if (el < 75) blinkAmt = el / 75;
        else if (el < 140) blinkAmt = 1;
        else if (el < 250) blinkAmt = 1 - (el - 140) / 110;
        else {
          if (!blinkState.doubleDone && Math.random() < 0.18) {
            nextBlinkAt = now + 260;
          } else {
            nextBlinkAt = now + 1800 + Math.random() * 3800;
          }
          blinkState = null;
        }
      }

      const blinkL = clamp(Math.max(blinkAmt, dozeHeavy, kissSmooth * 0.42, winkLeft), 0, 1);
      const blinkR = clamp(Math.max(blinkAmt, dozeHeavy, kissSmooth * 0.42, winkRight), 0, 1);
      const squashL = Math.pow(blinkL, 1.6) * 0.008;
      const squashR = Math.pow(blinkR, 1.6) * 0.008;

      // Gaze calculation anchored at exact eye center (0.535, 0.389)
      let wantGX = 0, wantGY = 0;
      if (idleHasGaze) {
        wantGX = idleGazeX;
        wantGY = idleGazeY;
      } else if (now - lastCursorMove < 5000) {
        const eyeMidX = (zones.eyeL[0] + zones.eyeR[0]) * 0.5;
        const eyeMidY = (zones.eyeL[1] + zones.eyeR[1]) * 0.5;
        const dx = cursorU - eyeMidX;
        const dy = (cursorV - eyeMidY) * 1.25;
        const d = Math.hypot(dx, dy);
        const sTravel = d > 1e-5 ? d / (d + 0.11) : 0;
        wantGX = d > 1e-5 ? (dx / d) * sTravel : 0;
        wantGY = d > 1e-5 ? (dy / d) * sTravel : 0;
      }
      const gazeRate = 1 - Math.exp(-22 * frameDt);
      gazeX += (wantGX - gazeX) * gazeRate;
      gazeY += (wantGY - gazeY) * gazeRate;

      const rL = zones.irisRadiusL || zones.irisRadius;
      const rR = zones.irisRadiusR || zones.irisRadius;
      const maxTravelL_X = Math.max(0.006, zones.eyeL[2] - rL * 0.56);
      const maxTravelL_Y = Math.max(0.003, zones.eyeL[3] * 0.32);
      const maxTravelR_X = Math.max(0.006, zones.eyeR[2] - rR * 0.56);
      const maxTravelR_Y = Math.max(0.003, zones.eyeR[3] * 0.32);

      // Update output vertex positions (wave + neck + breathing + kiss gather + blink squash + shading)
      const breathY = Math.sin(now / 900) * 0.002;
      const pxNeck = zones.neckPivot[0];
      const pyNeck = zones.neckPivot[1];
      const kmAnchor = zones.kissMouth || zones.mouth;
      const kmX = kmAnchor[0], kmY = kmAnchor[1];
      const kissPull = kissSmooth;

      for (let j = 0; j < S; j++) {
        const jU = j > 0 ? j - 1 : 0;
        const jD = j < GRID_N ? j + 1 : GRID_N;
        for (let i = 0; i < S; i++) {
          const k = j * S + i;
          const iL = i > 0 ? i - 1 : 0;
          const iR = i < GRID_N ? i + 1 : GRID_N;

          const dx = dispX[k], dy = dispY[k];
          // Shading: div(d) and partial |d|
          const divD = ((dispX[j * S + iR] - dispX[j * S + iL]) + (dispY[jD * S + i] - dispY[jU * S + i])) / (2 * H_STEP);
          const magL = Math.hypot(dispX[j * S + iL], dispY[j * S + iL]);
          const magR = Math.hypot(dispX[j * S + iR], dispY[j * S + iR]);
          const magU = Math.hypot(dispX[jU * S + i], dispY[jU * S + i]);
          const magD = Math.hypot(dispX[jD * S + i], dispY[jD * S + i]);
          const dMagX = (magR - magL) / (2 * H_STEP);
          const dMagY = (magD - magU) / (2 * H_STEP);
          shadeOut[k] = clamp(1 + divD * 0.35 - dMagX * 0.25 - dMagY * 0.35, 0.7, 1.18);

          let x = restX[k] + dx;
          let y = restY[k] + dy;

          // Kiss mesh pucker
          if (kissPull > 0.01 && smileFull) {
            const mx = restX[k] - kmX;
            const my = restY[k] - kmY;
            const mw = Math.exp(-(mx * mx + my * my) / (0.068 * 0.068));
            x -= mx * 0.24 * mw * kissPull;
            y = y - my * 0.38 * mw * kissPull + 0.004 * mw * kissPull;
          }

          // Blink / wink skin squash toward lower lash line
          if (squashL > 0.0005 && smileFull) {
            const ex = restX[k] - zones.eyeL[0];
            const ey = restY[k] - zones.eyeL[1];
            const ew = Math.exp(-(ex * ex + ey * ey) / (0.055 * 0.055));
            y += Math.sign(zones.eyeL[1] + zones.eyeL[3] - restY[k]) * squashL * ew;
          }
          if (squashR > 0.0005 && smileFull) {
            const ex = restX[k] - zones.eyeR[0];
            const ey = restY[k] - zones.eyeR[1];
            const ew = Math.exp(-(ex * ex + ey * ey) / (0.055 * 0.055));
            y += Math.sign(zones.eyeR[1] + zones.eyeR[3] - restY[k]) * squashR * ew;
          }

          // Floppy neck + breathing
          const hw = headW[k];
          if (hw > 0.001) {
            const ang = neckLean * hw;
            const ca = Math.cos(ang), sa = Math.sin(ang);
            const rx = x - pxNeck, ry = y - pyNeck;
            x = pxNeck + rx * ca - ry * sa + neckShiftX * hw;
            y = pyNeck + rx * sa + ry * ca + neckShiftY * hw + breathY * hw;
          }

          posOut[k * 2] = x;
          posOut[k * 2 + 1] = y;
        }
      }

      // Draw WebGL 1 frame
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);

      const pack = outfits[currentOutfit];
      const texs = pack.textures;

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, texs[texA]);
      gl.uniform1i(loc.uTexA, 0);

      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, texs[texB]);
      gl.uniform1i(loc.uTexB, 1);

      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, texs[`${texA}-hair`]);
      gl.uniform1i(loc.uHairA, 2);

      gl.activeTexture(gl.TEXTURE3);
      gl.bindTexture(gl.TEXTURE_2D, texs[`${texB}-hair`]);
      gl.uniform1i(loc.uHairB, 3);

      gl.activeTexture(gl.TEXTURE4);
      gl.bindTexture(gl.TEXTURE_2D, texs.clean);
      gl.uniform1i(loc.uClean, 4);

      gl.activeTexture(gl.TEXTURE5);
      gl.bindTexture(gl.TEXTURE_2D, texs.smile);
      gl.uniform1i(loc.uSmile, 5);

      gl.uniform4f(loc.uBox, boxX, boxY, boxS, 0);
      gl.uniform2f(loc.uViewport, vw, vh);
      gl.uniform1f(loc.uMix, mixT);
      gl.uniform1f(loc.uIsSmileA, texA === "smile" ? 1 : 0);
      gl.uniform1f(loc.uIsSmileB, texB === "smile" ? 1 : 0);
      gl.uniform1f(loc.uBottomFade, bottomFade);

      gl.uniform4fv(loc.uEyeL, zones.eyeL);
      gl.uniform4fv(loc.uEyeR, zones.eyeR);
      gl.uniform2fv(loc.uIrisL, zones.irisL);
      gl.uniform2fv(loc.uIrisR, zones.irisR);
      gl.uniform1f(loc.uIrisRadL, rL);
      gl.uniform1f(loc.uIrisRadR, rR);
      gl.uniform2f(loc.uGazeL, gazeX * maxTravelL_X, gazeY * maxTravelL_Y);
      gl.uniform2f(loc.uGazeR, gazeX * maxTravelR_X, gazeY * maxTravelR_Y);
      gl.uniform1f(loc.uBlinkL, blinkL);
      gl.uniform1f(loc.uBlinkR, blinkR);

      gl.uniform4fv(loc.uCleanMouth, zones.mouth);
      gl.uniform4fv(loc.uKissMouth, zones.kissMouth || zones.mouth);
      gl.uniform1f(loc.uKissAmt, kissSmooth);
      gl.uniform2fv(loc.uBlushL, zones.blushL);
      gl.uniform2fv(loc.uBlushR, zones.blushR);
      gl.uniform1f(loc.uBlushAmt, blushSmooth);

      const ds = dyeT * dyeT * (3 - 2 * dyeT);
      gl.uniform3f(
        loc.uDyeColor,
        dyeFrom[0] + (dyeTo[0] - dyeFrom[0]) * ds,
        dyeFrom[1] + (dyeTo[1] - dyeFrom[1]) * ds,
        dyeFrom[2] + (dyeTo[2] - dyeFrom[2]) * ds
      );
      gl.uniform1f(loc.uDyeAmt, dyeAmtFrom + (dyeAmtTo - dyeAmtFrom) * ds);

      gl.bindBuffer(gl.ARRAY_BUFFER, bufPos);
      gl.bufferData(gl.ARRAY_BUFFER, posOut, gl.DYNAMIC_DRAW);
      gl.enableVertexAttribArray(loc.aPos);
      gl.vertexAttribPointer(loc.aPos, 2, gl.FLOAT, false, 0, 0);

      gl.bindBuffer(gl.ARRAY_BUFFER, bufUv);
      gl.enableVertexAttribArray(loc.aUv);
      gl.vertexAttribPointer(loc.aUv, 2, gl.FLOAT, false, 0, 0);

      gl.bindBuffer(gl.ARRAY_BUFFER, bufShade);
      gl.bufferData(gl.ARRAY_BUFFER, shadeOut, gl.DYNAMIC_DRAW);
      gl.enableVertexAttribArray(loc.aShade);
      gl.vertexAttribPointer(loc.aShade, 1, gl.FLOAT, false, 0, 0);

      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, bufIdx);
      gl.drawElements(gl.TRIANGLES, indices.length, gl.UNSIGNED_SHORT, 0);
    }

    bootstrap();
    rafId = requestAnimationFrame(tick);

    return {
      async setOutfit(name) {
        const next = name === "drop001" ? "drop001" : "base";
        if (next === currentOutfit) return;
        if (!outfits[next]) {
          outfits[next] = await loadOutfitPack(next);
        }
        currentOutfit = next;
        alphaHit = outfits[next].alphaMask;
        hairHit = outfits[next].hairMask;
        if (fallbackImg) fallbackImg.src = outfits[next].smileSrc;
        applyDropWobble(0.6);
        for (let s = 0; s < 3; s++) {
          setTimeout(() => !destroyed && spawnParticle("star", 0.5 + (Math.random() - 0.5) * 0.25, 0.10), s * 90);
        }
      },
      setBackdrop(mode) {
        currentBackdrop = mode === "crimson" ? "crimson" : "dark";
        container.classList.toggle("is-crimson", currentBackdrop === "crimson");
      },
      getHairDyeName() {
        return HAIR_DYES[dyeIndex].name;
      },
      pause() {
        paused = true;
      },
      resume() {
        if (!paused) return;
        paused = false;
        lastTime = performance.now();
      },
      destroy() {
        destroyed = true;
        cancelAnimationFrame(rafId);
        ro.disconnect();
        const lose = gl.getExtension("WEBGL_lose_context");
        if (lose) lose.loseContext();
      },
    };
  };
})();
