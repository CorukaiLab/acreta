/* =========================================================
   ACRETA — ATELIER CIRCULAR 1 DE 1
   1) Ignición de Nova → Logo ACRETA en puntillismo
   2) Drop 001 + Bolsa + Ruta de Novas + Modales y Cookies
   ========================================================= */
(() => {
  "use strict";

  const $ = (s, c = document) => c.querySelector(s);
  const $$ = (s, c = document) => [...c.querySelectorAll(s)];
  const lerp = (a, b, t) => a + (b - a) * t;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const isTouch = window.matchMedia("(hover: none), (pointer: coarse)").matches;
  const DPR = Math.min(window.devicePixelRatio || 1, 2);

  const mouse = { x: innerWidth / 2, y: innerHeight / 2, sx: innerWidth / 2, sy: innerHeight / 2 };
  addEventListener("pointermove", (e) => { mouse.x = e.clientX; mouse.y = e.clientY; }, { passive: true });

  /* ---------------- Smooth scroll (Lenis) + GSAP ScrollTrigger + Skew ---------------- */
  const prefersReduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  let lenis = null;
  let scrollVel = 0;
  if (!prefersReduced && typeof window.Lenis !== "undefined") {
    lenis = new window.Lenis({ duration: 1.15, smoothWheel: true });
    lenis.on("scroll", ({ velocity }) => {
      scrollVel = velocity;
      if (window.ScrollTrigger) window.ScrollTrigger.update();
    });
    const raf = (t) => {
      if (!document.hidden) lenis.raf(t);
      requestAnimationFrame(raf);
    };
    requestAnimationFrame(raf);
  }
  if (!prefersReduced && typeof window.gsap !== "undefined" && typeof window.ScrollTrigger !== "undefined") {
    window.gsap.registerPlugin(window.ScrollTrigger);
    const wm = $("#heiWordmark");
    if (wm && $("#heiHero")) {
      window.gsap.to(wm, {
        yPercent: 26,
        opacity: 0.45,
        ease: "none",
        scrollTrigger: {
          trigger: "#heiHero",
          start: "top top",
          end: "bottom top",
          scrub: true,
        },
      });
    }
  }
  $$('a[href^="#"]').forEach((a) => {
    a.addEventListener("click", (e) => {
      const id = a.getAttribute("href");
      if (id.length < 2) return;
      const el = $(id);
      if (!el) return;
      e.preventDefault();
      lenis ? lenis.scrollTo(el, { duration: 1.3 }) : el.scrollIntoView({ behavior: "smooth" });
    });
  });

  /* ---------------- Cursor ácido ---------------- */
  const cursor = $("#cursor"), cursorLabel = $("#cursorLabel");
  if (!isTouch && !prefersReduced && cursor) {
    const ring = $(".cursor__ring", cursor);
    let rx = mouse.x, ry = mouse.y, ready = false;
    addEventListener("pointermove", () => {
      if (!ready) { ready = true; cursor.classList.add("is-ready"); }
    }, { once: true, passive: true });
    const loopCursor = () => {
      if (!document.hidden) {
        rx = lerp(rx, mouse.x, 0.22); ry = lerp(ry, mouse.y, 0.22);
        ring.style.left = rx + "px"; ring.style.top = ry + "px";
        cursorLabel.style.left = rx + "px"; cursorLabel.style.top = ry + "px";
      }
      requestAnimationFrame(loopCursor);
    };
    loopCursor();
    document.addEventListener("pointerover", (e) => {
      const t = e.target.closest("[data-cursor]");
      if (t) { cursorLabel.textContent = t.dataset.cursor; cursor.classList.add("is-hover"); }
    });
    document.addEventListener("pointerout", (e) => {
      const t = e.target.closest("[data-cursor]");
      if (t && !t.contains(e.relatedTarget)) cursor.classList.remove("is-hover");
    });
  }

  /* ---------------- Menú móvil ---------------- */
  const navToggle = $("#navToggle");
  const mobileNav = $("#mobileNav");
  if (navToggle && mobileNav) {
    const setNavOpen = (open) => {
      mobileNav.classList.toggle("is-open", open);
      mobileNav.setAttribute("aria-hidden", String(!open));
      navToggle.setAttribute("aria-expanded", String(open));
      navToggle.textContent = open ? "✕" : "Menú";
    };
    navToggle.addEventListener("click", () => setNavOpen(!mobileNav.classList.contains("is-open")));
    $$("a", mobileNav).forEach((a) => a.addEventListener("click", () => setNavOpen(false)));
    addEventListener("keydown", (e) => { if (e.key === "Escape") setNavOpen(false); });
  }

  /* ---------------- Scramble de texto en enlaces ---------------- */
  const GLYPHS = "✶✦✧⋆01ACRETA星屑";
  $$(".scramble").forEach((el) => {
    const orig = el.textContent;
    let iv;
    el.addEventListener("pointerenter", () => {
      let i = 0;
      clearInterval(iv);
      iv = setInterval(() => {
        el.textContent = [...orig].map((ch, idx) => (idx < i ? ch : GLYPHS[(Math.random() * GLYPHS.length) | 0])).join("");
        i += 0.5;
        if (i > orig.length) { clearInterval(iv); el.textContent = orig; }
      }, 28);
    });
  });

  /* =========================================================
     PORTADA A PANTALLA COMPLETA: EXPLOSIÓN VISIBLE → LOGO OFICIAL v3
     ========================================================= */
  const canvas = $("#bang");
  const ctx = canvas.getContext("2d");
  const flashEl = $("#flash");
  const introT = $("#introT");
  const introBar = $("#introBar");
  const heroCountEl = $("#heroCount");
  const heroStatusEl = $("#heroStatus");
  const boomBtn = $("#boomBtn");
  const modeBtn = $("#modeBtn");

  let W = 0, H = 0;
  // Región a pantalla completa donde se mapea la figura de puntillismo
  let figRect = { x: 0, y: 0, w: 0, h: 0 };
  let dots = [];
  let bgStars = [];
  let shockwaves = [];
  let fireballs = [];
  let cosmosOnly = false; // false = lienzo hueso a pantalla completa tras la explosión; true = estrellas sobre cosmos oscuro
  let phase = "implode";  // "implode" -> "explode" -> "form"
  let phaseTime = performance.now();
  let irisRadius = 0;     // Radio del lienzo hueso que se abre a pantalla completa al formar la figura
  const heroMouse = { x: -9999, y: -9999, active: false };

  function computeLayout() {
    W = canvas.width = canvas.clientWidth * DPR;
    H = canvas.height = canvas.clientHeight * DPR;
    const isPortrait = W < H * 0.85;
    // Proporción exacta del lockup oficial horizontal (490 × 136)
    const logoW = Math.min(W * (isPortrait ? 0.94 : 0.88), H * 2.55);
    const logoH = logoW / (490 / 136);
    figRect.w = logoW;
    figRect.h = logoH;
    figRect.x = (W - logoW) * 0.5;
    figRect.y = (H - logoH) * (isPortrait ? 0.36 : 0.43);

    bgStars = Array.from({ length: isTouch ? 140 : 280 }, () => ({
      x: Math.random() * W,
      y: Math.random() * H,
      s: (0.6 + Math.random() * 1.6) * DPR,
      p: Math.random() * Math.PI * 2,
      sp: 0.015 + Math.random() * 0.03,
    }));
  }

  // Genera un lienzo offscreen con el Logo Oficial v3 (Isotipo Estrella-H + Wordmark Doble «A») en curvas Bézier puras
  function sampleLogoToDots() {
    const sw = 1120, sh = 310;
    const c = document.createElement("canvas");
    c.width = sw; c.height = sh;
    const x = c.getContext("2d");

    x.fillStyle = "#ffffff";
    x.fillRect(0, 0, sw, sh);

    const scale = 2.12;
    const ox = (sw - 490 * scale) * 0.5;
    const oy = (sh - 136 * scale) * 0.5;

    x.save();
    x.translate(ox, oy);
    x.scale(scale, scale);

    // 1) Isotipo «Estrella-H» (canal rojo puro #ff0000 para distinguir sus partículas)
    x.save();
    x.translate(68, 68);
    x.scale(0.95, 0.95);
    x.save();
    x.rotate((-36 * Math.PI) / 180);
    x.fillStyle = "#ff0000";
    x.beginPath();
    x.ellipse(0, 0, 50, 34, 0, 0, Math.PI * 2);
    x.fill();
    x.restore();

    x.save();
    x.rotate((-24 * Math.PI) / 180);
    x.fillStyle = "#ffffff";
    x.fill(new Path2D("M -14.5,-56 Q -6.5,-12.6 0,-9.3 Q 6.5,-12.6 14.5,-56 C 18.1,-13.5 27.3,-4.2 58,0 C 27.3,4.2 18.1,13.5 14.5,56 Q 6.5,12.6 0,9.3 Q -6.5,12.6 -14.5,56 C -18.1,13.5 -27.3,4.2 -58,0 C -27.3,-4.2 -18.1,-13.5 -14.5,-56 Z"));
    x.restore();
    x.restore();

    // 2) Wordmark Oficial «ACRETA» con Doble «A» estelar
    const pathA = new Path2D("M 18.5,0 L 35.5,0 L 54,58 L 36.5,58 L 31,42.5 C 32.5,37.5 34.5,35.2 39.2,33.5 C 32.8,31.5 29.2,26.8 27,13.5 C 24.8,26.8 21.2,31.5 14.8,33.5 C 19.5,35.2 21.5,37.5 23,42.5 L 17.5,58 L 0,58 Z");
    const pathC = new Path2D("M 47,20 L 34.2,20 C 32.6,12.8 28.8,9.8 23.8,9.8 C 16,9.8 12.2,16.2 12.2,29 C 12.2,41.8 16,48.2 23.8,48.2 C 28.8,48.2 32.6,45.2 34.2,38 L 47,38 C 44.8,51.5 36.4,59 23.6,59 C 9.1,59 0,47.8 0,29 C 0,10.2 9.1,-1 23.6,-1 C 36.4,-1 44.8,6.5 47,20 Z");
    const pathR = new Path2D("M 0,0 L 25.5,0 C 38,0 45.2,6.8 45.2,17.6 C 45.2,25.8 40.8,31.8 33.2,34.2 L 47.2,58 L 33.4,58 L 21,35.4 L 12.2,35.4 L 12.2,58 L 0,58 Z M 12.2,10.4 L 12.2,25.2 L 24.2,25.2 C 30,25.2 33,22.4 33,17.8 C 33,13.2 30,10.4 24.2,10.4 Z");
    const pathE = new Path2D("M 0,0 L 40.5,0 L 40.5,10.6 L 12.2,10.6 L 12.2,23.6 L 35.5,23.6 L 35.5,34 L 12.2,34 L 12.2,47.4 L 41,47.4 L 41,58 L 0,58 Z");
    const pathT = new Path2D("M 0,0 L 44,0 L 44,10.8 L 28.2,10.8 L 28.2,58 L 15.8,58 L 15.8,10.8 L 0,10.8 Z");

    x.save();
    x.translate(142, 39);
    x.scale(0.98, 0.98);
    // Ambas «A» en canal azul (#0000ff) para destacar en ácido/carmesí
    x.fillStyle = "#0000ff";
    x.fill(pathA);
    x.fillStyle = "#000000";
    x.save(); x.translate(60, 0); x.fill(pathC); x.restore();
    x.save(); x.translate(118, 0); x.fill(pathR, "evenodd"); x.restore();
    x.save(); x.translate(176, 0); x.fill(pathE); x.restore();
    x.save(); x.translate(225, 0); x.fill(pathT); x.restore();
    x.save(); x.translate(271, 0); x.fillStyle = "#0000ff"; x.fill(pathA); x.restore();
    x.restore();
    x.restore();

    const data = x.getImageData(0, 0, sw, sh).data;
    const list = [];
    const maxDots = isTouch ? 5200 : 8800;
    const step = 2;

    const isInk = (px, py) => {
      if (px < 0 || py < 0 || px >= sw || py >= sh) return false;
      const idx = (py * sw + px) * 4;
      return !(data[idx] > 230 && data[idx + 1] > 230 && data[idx + 2] > 230);
    };

    for (let py = 0; py < sh; py += step) {
      for (let px = 0; px < sw; px += step) {
        if (!isInk(px, py)) continue;
        const idx = (py * sw + px) * 4;
        const isStar = data[idx] > 180 && data[idx + 1] < 80;
        const isAccentA = data[idx + 2] > 180 && data[idx] < 80;
        const isEdge = !isInk(px - 3, py) || !isInk(px + 3, py) || !isInk(px, py - 3) || !isInk(px, py + 3);
        const prob = isEdge ? 0.96 : 0.64;
        if (Math.random() < prob) {
          list.push({
            u: (px + (Math.random() - 0.5) * 1.2) / sw,
            v: (py + (Math.random() - 0.5) * 1.2) / sh,
            s: isEdge ? 0.95 + Math.random() * 0.5 : 0.68 + Math.random() * 0.78,
            starGlyph: isStar,
            accentA: isAccentA,
            edge: isEdge,
          });
        }
      }
    }
    while (list.length > maxDots) list.splice((Math.random() * list.length) | 0, 1);
    return list;
  }

  function buildParticles(rawDots) {
    const cx = W * 0.5, cy = H * 0.5;
    // 1) Puntos que forman el Logo Oficial ACRETA en el centro
    const figureParticles = rawDots.map((d, idx) => {
      const ang = Math.random() * Math.PI * 2;
      const rad = Math.pow(Math.random(), 1.8) * 36 * DPR;
      const x = cx + Math.cos(ang) * rad;
      const y = cy + Math.sin(ang) * rad;
      return {
        u: d.u,
        v: d.v,
        ambient: false,
        starGlyph: !!d.starGlyph,
        accentA: !!d.accentA,
        edge: !!d.edge,
        s: d.s,
        x, y,
        px: x, py: y,
        vx: 0, vy: 0,
        orbitSpeed: (Math.random() - 0.5) * 0.025,
        acid: (d.starGlyph || d.accentA) ? idx % 3 !== 0 : idx % 16 === 0,
        crimson: d.starGlyph ? idx % 3 === 0 : idx % 44 === 0,
      };
    });

    // 2) Puntos de polvo estelar / puntillismo repartidos por el resto de la pantalla para que no quede vacía
    const ambientCount = isTouch ? 1300 : 2600;
    const ambientParticles = [];
    for (let i = 0; i < ambientCount; i++) {
      const au = Math.random();
      let av = Math.random();
      const sx = au * W, sy = av * H;
      const inLogoX = sx > figRect.x - 16 * DPR && sx < figRect.x + figRect.w + 16 * DPR;
      const inLogoY = sy > figRect.y - 16 * DPR && sy < figRect.y + figRect.h + 16 * DPR;
      if (inLogoX && inLogoY && Math.random() < 0.78) {
        av = Math.random() < 0.5 ? Math.random() * 0.25 : 0.72 + Math.random() * 0.28;
      }
      const ang = Math.random() * Math.PI * 2;
      const rad = Math.pow(Math.random(), 1.8) * 36 * DPR;
      const x = cx + Math.cos(ang) * rad;
      const y = cy + Math.sin(ang) * rad;
      ambientParticles.push({
        u: au,
        v: av,
        ambient: true,
        starGlyph: false,
        accentA: false,
        phase: Math.random() * Math.PI * 2,
        s: 0.45 + Math.pow(Math.random(), 1.6) * 1.15,
        x, y,
        px: x, py: y,
        vx: 0, vy: 0,
        orbitSpeed: (Math.random() - 0.5) * 0.025,
        acid: i % 11 === 0,
        crimson: i % 29 === 0,
      });
    }

    dots = figureParticles.concat(ambientParticles);
    if (heroCountEl) heroCountEl.textContent = `${dots.length.toLocaleString("es-ES")} estrellas`;
  }

  // Detona una explosión visible y pausada desde (ox, oy)
  function triggerExplosion(ox = W * 0.5, oy = H * 0.5, initial = false) {
    phase = "explode";
    phaseTime = performance.now();
    irisRadius = 0;
    if (heroStatusEl) heroStatusEl.textContent = "Fase: Explosión de Nova en curso…";

    // Destello de supernova (respetando prefers-reduced-motion) + ondas expansivas escalonadas
    if (!prefersReduced && flashEl) {
      flashEl.classList.add("is-bang");
      setTimeout(() => flashEl.classList.remove("is-bang"), 180);
    }

    const maxD = Math.hypot(W, H) * 0.95;
    shockwaves.push({ x: ox, y: oy, r: 6 * DPR, maxR: maxD, speed: 0.045, alpha: 1, color: "#d7ff3b", w: 3.5 });
    shockwaves.push({ x: ox, y: oy, r: 2 * DPR, maxR: maxD * 0.78, speed: 0.032, alpha: 0.9, color: "#ff2e4c", w: 2.5 });
    shockwaves.push({ x: ox, y: oy, r: 1 * DPR, maxR: maxD * 0.58, speed: 0.024, alpha: 0.75, color: "#ece8e0", w: 1.5 });
    fireballs.push({ x: ox, y: oy, r: 20 * DPR, maxR: Math.min(W, H) * 0.55, alpha: 0.95 });

    // Impulso radial 360° calibrado para que la explosión viaje de forma visible durante ~2.1s
    for (let i = 0; i < dots.length; i++) {
      const p = dots[i];
      if (initial) {
        const a0 = Math.random() * Math.PI * 2;
        const r0 = Math.random() * 14 * DPR;
        p.x = ox + Math.cos(a0) * r0;
        p.y = oy + Math.sin(a0) * r0;
        p.px = p.x; p.py = p.y;
      }
      const dx = p.x - ox, dy = p.y - oy;
      const a = initial ? Math.random() * Math.PI * 2 : Math.atan2(dy, dx) + (Math.random() - 0.5) * 0.55;
      // Velocidades variadas en capas (núcleo lento, manto medio, eyección rápida) para ver toda la nebulosa explotar
      const layer = Math.random();
      const power = (layer < 0.25 ? 3 + Math.random() * 8 : layer < 0.75 ? 9 + Math.random() * 16 : 22 + Math.random() * 24) * DPR;
      p.vx = Math.cos(a) * power;
      p.vy = Math.sin(a) * power;
    }
  }

  let seqTimers = [];
  function startSequence(fromZero = true) {
    seqTimers.forEach(clearTimeout);
    seqTimers = [];
    heroWasStarted = true;
    heroEl.classList.add("is-intro");
    phase = "implode";
    phaseTime = performance.now();
    irisRadius = 0;

    if (introT) introT.textContent = "CONCENTRANDO MATERIA…";
    if (introBar) introBar.style.width = "18%";

    const tImplode = fromZero ? 1100 : 450;
    seqTimers.push(setTimeout(() => {
      if (introBar) introBar.style.width = "55%";
      if (introT) introT.textContent = "✶ EXPLOSIÓN DE NOVA ✶";
      triggerExplosion(W * 0.5, H * 0.5, true);
    }, tImplode));

    seqTimers.push(setTimeout(() => {
      if (introBar) introBar.style.width = "85%";
      if (introT) introT.textContent = "ACRETANDO ACRETA…";
    }, tImplode + 1950));

    seqTimers.push(setTimeout(() => {
      if (introBar) introBar.style.width = "100%";
      heroEl.classList.remove("is-intro");
      if (heroStatusEl) heroStatusEl.textContent = "Fase: Acreción completada";
    }, tImplode + 3100));
  }

  function initHeroDots() {
    computeLayout();
    const build = () => {
      buildParticles(sampleLogoToDots());
      // Lanza la primera explosión cuando la sección #ignicion entra en pantalla
      if ("IntersectionObserver" in window) {
        const io = new IntersectionObserver((entries) => {
          if (entries[0].isIntersecting && !heroWasStarted) {
            startSequence(true);
            io.disconnect();
          }
        }, { threshold: 0.22 });
        io.observe(heroEl);
      } else {
        startSequence(true);
      }
    };
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(build).catch(build);
    } else {
      build();
    }
  }

  const heroEl = $("#ignicion") || $("#hero");
  let heroWasStarted = false;
  heroEl.addEventListener("pointermove", (e) => {
    const r = canvas.getBoundingClientRect();
    heroMouse.x = (e.clientX - r.left) * DPR;
    heroMouse.y = (e.clientY - r.top) * DPR;
    heroMouse.active = true;
  });
  heroEl.addEventListener("touchmove", (e) => {
    const t = e.touches[0];
    if (!t) return;
    const r = canvas.getBoundingClientRect();
    heroMouse.x = (t.clientX - r.left) * DPR;
    heroMouse.y = (t.clientY - r.top) * DPR;
    heroMouse.active = true;
  }, { passive: true });
  heroEl.addEventListener("touchend", () => { heroMouse.active = false; heroMouse.x = heroMouse.y = -9999; }, { passive: true });
  heroEl.addEventListener("pointerleave", () => { heroMouse.active = false; heroMouse.x = heroMouse.y = -9999; });
  heroEl.addEventListener("pointerdown", (e) => {
    if (e.target.closest("a, button")) return;
    const r = canvas.getBoundingClientRect();
    if (e.pointerType === "touch") {
      heroMouse.x = (e.clientX - r.left) * DPR;
      heroMouse.y = (e.clientY - r.top) * DPR;
      heroMouse.active = true;
      return;
    }
    triggerExplosion((e.clientX - r.left) * DPR, (e.clientY - r.top) * DPR, false);
  });

  boomBtn?.addEventListener("click", () => startSequence(false));
  modeBtn?.addEventListener("click", () => {
    cosmosOnly = !cosmosOnly;
    modeBtn.classList.toggle("is-on", cosmosOnly);
    modeBtn.textContent = cosmosOnly ? "Fondo: Cosmos oscuro" : "Fondo: Lienzo claro";
  });

  function drawHero(now) {
    const rect = heroEl.getBoundingClientRect();
    if (rect.bottom < 0 || rect.top > innerHeight) return;

    // Fondo base espacial oscuro
    ctx.fillStyle = "#070709";
    ctx.fillRect(0, 0, W, H);

    // 1. Estrellas lejanas del cosmos
    for (let i = 0; i < bgStars.length; i++) {
      const st = bgStars[i];
      st.p += st.sp;
      ctx.globalAlpha = 0.25 + (Math.sin(st.p) * 0.5 + 0.5) * 0.55;
      ctx.fillStyle = "#ece8e0";
      ctx.fillRect(st.x, st.y, st.s, st.s);
    }
    ctx.globalAlpha = 1;

    const dt = (now - phaseTime) / 1000;
    const cx = W * 0.5, cy = H * 0.5;

    // 2. Fase 1: Ignición / Implosión en el centro (0 -> 1.1s)
    if (phase === "implode") {
      const p = clamp(dt / 1.1, 0, 1);
      const pulse = 1 - p;

      // Halo incandescente previo al estallido
      const g = ctx.createRadialGradient(cx, cy, 4 * DPR, cx, cy, (140 + Math.sin(dt * 24) * 25) * DPR);
      g.addColorStop(0, "#ffffff");
      g.addColorStop(0.25, "rgba(215, 255, 59, .95)");
      g.addColorStop(0.55, "rgba(255, 46, 76, .45)");
      g.addColorStop(1, "rgba(7, 7, 9, 0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(cx, cy, 200 * DPR, 0, Math.PI * 2);
      ctx.fill();

      // Anillos gravitatorios colapsando hacia la estrella
      for (let rIdx = 1; rIdx <= 3; rIdx++) {
        const ringR = ((pulse * 220 * rIdx * 0.45) + 18) * DPR;
        ctx.strokeStyle = rIdx === 1 ? "#d7ff3b" : rIdx === 2 ? "#ff2e4c" : "rgba(236,232,224,.5)";
        ctx.lineWidth = (2.5 - rIdx * 0.5) * DPR;
        ctx.beginPath();
        ctx.arc(cx, cy, ringR, dt * (rIdx * 2), dt * (rIdx * 2) + Math.PI * 1.4);
        ctx.stroke();
      }

      // Espiral de partículas absorbiéndose hacia el núcleo
      for (let i = 0; i < dots.length; i += 2) {
        const pt = dots[i];
        const a = (i * 0.17) + dt * (4 + (i % 7));
        const dist = (8 + (i % 160) * (0.25 + pulse * 1.45)) * DPR;
        pt.x = cx + Math.cos(a) * dist;
        pt.y = cy + Math.sin(a) * dist;
        ctx.fillStyle = pt.crimson ? "#ff2e4c" : pt.acid ? "#d7ff3b" : "#ece8e0";
        ctx.fillRect(pt.x, pt.y, 2.2 * DPR, 2.2 * DPR);
      }
      return;
    }

    // Transición de "explode" (2.1 segundos de explosión visible a toda pantalla) a "form"
    if (phase === "explode" && dt > 2.1) {
      phase = "form";
      phaseTime = now;
      if (heroStatusEl) heroStatusEl.textContent = "Fase: Acretando figura…";
    }

    // 3. Iris a pantalla completa del lienzo hueso cuando las estrellas se unen en la figura
    const maxScreenR = Math.hypot(W, H);
    if (phase === "form" && !cosmosOnly) {
      irisRadius = lerp(irisRadius, maxScreenR * 1.05, 0.042);
    } else if (cosmosOnly) {
      irisRadius = lerp(irisRadius, 0, 0.12);
    }

    if (irisRadius > 2) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, irisRadius, 0, Math.PI * 2);
      ctx.fillStyle = "#ece8e0";
      ctx.fill();
      if (irisRadius < maxScreenR * 0.95) {
        ctx.strokeStyle = "#d7ff3b";
        ctx.lineWidth = 4 * DPR;
        ctx.stroke();
      }
      ctx.restore();
    }

    // Bola de fuego de la supernova en el centro durante la explosión
    for (let i = fireballs.length - 1; i >= 0; i--) {
      const fb = fireballs[i];
      fb.r += (fb.maxR - fb.r) * 0.055;
      fb.alpha *= 0.955;
      const fg = ctx.createRadialGradient(fb.x, fb.y, 2 * DPR, fb.x, fb.y, fb.r);
      fg.addColorStop(0, `rgba(255,255,255,${fb.alpha})`);
      fg.addColorStop(0.3, `rgba(215,255,59,${fb.alpha * 0.75})`);
      fg.addColorStop(0.65, `rgba(255,46,76,${fb.alpha * 0.38})`);
      fg.addColorStop(1, "rgba(7,7,9,0)");
      ctx.fillStyle = fg;
      ctx.beginPath();
      ctx.arc(fb.x, fb.y, fb.r, 0, Math.PI * 2);
      ctx.fill();
      if (fb.alpha < 0.02) fireballs.splice(i, 1);
    }

    // 4. Física de las ~9.800 partículas: explosión lenta -> convergencia en la figura a pantalla completa
    const formElapsed = phase === "form" ? (now - phaseTime) / 1000 : 0;
    // En "explode" casi no hay atracción al destino y la fricción es suave (0.968) para que la explosión dure y llene toda la pantalla
    const spring = phase === "explode"
      ? (dt < 1.2 ? 0 : 0.0025)
      : clamp(0.014 + formElapsed * 0.028, 0.014, 0.08);
    const damp = phase === "explode" ? 0.968 : 0.84;
    const repelR = Math.min(W, H) * 0.15;

    for (let i = 0; i < dots.length; i++) {
      const p = dots[i];
      p.px = p.x;
      p.py = p.y;

      // Si es punto del diseño va a figRect; si es punto ambiental cubre el resto de la pantalla completa (W × H)
      const tx = p.ambient
        ? p.u * W + Math.sin(now * 0.0008 + p.phase) * 4 * DPR
        : figRect.x + p.u * figRect.w;
      const ty = p.ambient
        ? p.v * H + Math.cos(now * 0.0008 + p.phase) * 4 * DPR
        : figRect.y + p.v * figRect.h;

      if (phase === "explode") {
        // Ligero remolino cósmico mientras se expanden tras la explosión
        const dxC = p.x - cx, dyC = p.y - cy;
        p.vx += -dyC * p.orbitSpeed * 0.06;
        p.vy += dxC * p.orbitSpeed * 0.06;
      }

      p.vx += (tx - p.x) * spring;
      p.vy += (ty - p.y) * spring;

      // Interacción con el cursor en toda la portada
      let nearCursor = false;
      if (heroMouse.active) {
        const dx = p.x - heroMouse.x;
        const dy = p.y - heroMouse.y;
        const dist = Math.hypot(dx, dy);
        if (dist < repelR) {
          nearCursor = true;
          const f = (1 - dist / repelR) * 3.8 * DPR;
          p.vx += (dx / (dist || 1)) * f;
          p.vy += (dy / (dist || 1)) * f;
        }
      }

      p.vx *= damp;
      p.vy *= damp;
      p.x += p.vx;
      p.y += p.vy;

      const speed = Math.hypot(p.vx, p.vy);
      const distFromCenter = Math.hypot(p.x - cx, p.y - cy);
      const onBone = !cosmosOnly && distFromCenter < irisRadius;
      const sz = Math.max(1.35 * DPR, p.s * (figRect.w / 620) * 0.78);

      if (onBone && speed < 6.5 * DPR && !nearCursor) {
        // Sobre el lienzo hueso: isotipo y palabra ACRETA en tinta negra con acento carmesí sutil en puntas estelares
        ctx.fillStyle = p.starGlyph ? (p.crimson ? "#ff2e4c" : "#070709") : "#070709";
        ctx.fillRect(p.x, p.y, sz, sz);
      } else {
        // Modo Cosmos o explosión: isotipo y Doble «A» en ácido (#d7ff3b), C·R·E·T en hueso (#ece8e0)
        const col = !p.ambient && (p.starGlyph || p.accentA) && !nearCursor
          ? "#d7ff3b"
          : p.starGlyph
            ? (p.acid ? "#d7ff3b" : "#ff2e4c")
            : p.crimson
              ? "#ff2e4c"
              : p.acid
                ? (onBone ? "#070709" : "#d7ff3b")
                : (onBone ? "#ff2e4c" : "#ece8e0");

        if (speed > 2.2 * DPR) {
          ctx.strokeStyle = col;
          ctx.lineWidth = Math.max(1.2 * DPR, sz * 0.95);
          ctx.beginPath();
          // Estela alargada para que la explosión sea súper visible
          ctx.moveTo(p.x - p.vx * 2.2, p.y - p.vy * 2.2);
          ctx.lineTo(p.x, p.y);
          ctx.stroke();
        } else {
          ctx.fillStyle = col;
          ctx.fillRect(p.x, p.y, sz * 1.2, sz * 1.2);
        }
      }
    }

    // 5. Ondas expansivas de la explosión
    for (let i = shockwaves.length - 1; i >= 0; i--) {
      const sw = shockwaves[i];
      sw.r += (sw.maxR - sw.r) * sw.speed;
      sw.alpha *= 0.965;
      ctx.save();
      ctx.globalAlpha = sw.alpha;
      ctx.strokeStyle = sw.color;
      ctx.lineWidth = sw.w * DPR;
      ctx.beginPath();
      ctx.arc(sw.x, sw.y, sw.r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
      if (sw.alpha < 0.02) shockwaves.splice(i, 1);
    }
  }

  /* ---------------- Coordenadas astronómicas vivas ---------------- */
  const coordRA = $("#coordRA"), coordDEC = $("#coordDEC");
  function updateCoords() {
    if (!coordRA || !coordDEC) return;
    const ra = (mouse.sx / innerWidth) * 24;
    const h = Math.floor(ra), m = Math.floor((ra - h) * 60);
    const dec = Math.round((0.5 - mouse.sy / innerHeight) * 180);
    coordRA.textContent = `${String(h).padStart(2, "0")}h ${String(m).padStart(2, "0")}m`;
    coordDEC.textContent = `${dec >= 0 ? "+" : ""}${dec}°`;
  }

  /* ---------------- Skew elástico al hacer scroll ---------------- */
  const skewEls = $$(".skew");
  let curSkew = 0;
  function updateSkew() {
    if (prefersReduced) return;
    const target = clamp(scrollVel * 0.18, -5.5, 5.5);
    curSkew = lerp(curSkew, target, 0.12);
    scrollVel *= 0.9;
    skewEls.forEach((el) => { el.style.transform = `skewY(${curSkew.toFixed(2)}deg)`; });
  }

  /* ---------------- Galería de Drop 001 + Bolsa ---------------- */
  const glitchBox = $("#glitch");
  const glitchImgs = $$("img", glitchBox);
  $$("#thumbs button").forEach((b) => {
    b.addEventListener("click", () => {
      $$("#thumbs button").forEach((x) => x.classList.remove("is-active"));
      b.classList.add("is-active");
      const thumbImg = $("img", b);
      glitchImgs.forEach((im, idx) => {
        im.src = b.dataset.src;
        if (idx === 0 && thumbImg?.alt) im.alt = thumbImg.alt;
      });
    });
  });

  const bag = $("#bag"), bagBody = $("#bagBody"), bagCount = $("#bagCount"), bagTotal = $("#bagTotal");
  const claimBtn = $("#claimBtn"), toast = $("#toast"), checkoutBtn = $("#checkoutBtn");
  const bagShipBox = $("#bagShipBox"), bagCheckoutMsg = $("#bagCheckoutMsg");
  const cart = [];
  let shippingCost = 3.90;
  let shippingLabel = "Punto de recogida InPost (3–5 días)";

  const formatEur = (v) => v.toFixed(2).replace(".", ",") + " €";
  const showToast = (msg) => {
    toast.textContent = msg; toast.classList.add("is-visible");
    clearTimeout(showToast.t); showToast.t = setTimeout(() => toast.classList.remove("is-visible"), 2600);
  };
  const openBag = () => { bag.classList.add("is-open"); bag.setAttribute("aria-hidden", "false"); };
  const closeBag = () => { bag.classList.remove("is-open"); bag.setAttribute("aria-hidden", "true"); };

  function renderBag() {
    bagCount.textContent = cart.length;
    const subtotal = cart.reduce((a, c) => a + c.price, 0);
    const effectiveShip = subtotal >= 250 ? 0 : shippingCost;
    const total = cart.length ? subtotal + effectiveShip : 0;
    bagTotal.textContent = cart.length ? formatEur(total) : "0 €";
    if (bagShipBox) bagShipBox.hidden = !cart.length;
    if (checkoutBtn) checkoutBtn.disabled = !cart.length;
    if (!cart.length && bagCheckoutMsg) bagCheckoutMsg.hidden = true;
    if (!cart.length) {
      bagBody.innerHTML = `<p class="mono">Tu bolsa está vacía como el espacio profundo.</p>`;
      $("span", claimBtn).textContent = "Reclamar pieza · 135 €";
      return;
    }
    bagBody.innerHTML = cart.map((c, i) => `
      <div class="bag__item">
        <img src="${c.img}" alt="${c.name}" />
        <div><span class="mono">${c.ref}</span><h3>${c.name}</h3><span class="mono">Talla ${c.size} · ${c.price} € (IVA inc.)</span></div>
        <button type="button" class="mono" data-rm="${i}" data-cursor="Quitar" aria-label="Quitar ${c.name} de la bolsa">✕</button>
      </div>`).join("");
  }
  renderBag();

  $$('input[name="bagShip"]').forEach((r) => {
    r.addEventListener("change", () => {
      shippingCost = parseFloat(r.value) || 0;
      shippingLabel = r.dataset.label || shippingLabel;
      renderBag();
    });
  });

  claimBtn.addEventListener("click", () => {
    if (!cart.length) {
      cart.push({ ref: "NOVA 001 · 1/1", name: "Enana Blanca", size: "S (50×69 cm)", price: 135, img: "assets/img/look-02.jpg" });
      $("span", claimBtn).textContent = "En tu bolsa · 135 €";
      renderBag();
      showToast("✶ Nova 001 atrapada en tu órbita");
    }
    setTimeout(openBag, 350);
  });
  bagBody.addEventListener("click", (e) => {
    const rm = e.target.closest("[data-rm]");
    if (!rm) return;
    cart.splice(+rm.dataset.rm, 1);
    renderBag();
  });
  $("#bagBtn").addEventListener("click", openBag);
  $("#bagClose").addEventListener("click", closeBag);
  bag.addEventListener("click", (e) => { if (e.target === bag) closeBag(); });
  addEventListener("keydown", (e) => { if (e.key === "Escape" && bag.classList.contains("is-open")) closeBag(); });

  if (checkoutBtn && bagCheckoutMsg) {
    checkoutBtn.addEventListener("click", () => {
      if (!cart.length) return;
      const subtotal = cart.reduce((a, c) => a + c.price, 0);
      const effectiveShip = subtotal >= 250 ? 0 : shippingCost;
      const shipTxt = effectiveShip === 0 && subtotal >= 250 ? "Envío gratuito (≥ 250 €)" : `${shippingLabel} (${formatEur(effectiveShip)})`;
      const totalStr = formatEur(subtotal + effectiveShip);
      const summary = `Hola ACRETA ✶ Quiero reclamar la ${cart[0].ref} (${cart[0].name}, Talla ${cart[0].size}) por ${cart[0].price} € + ${shipTxt}. Total: ${totalStr}.`;
      bagCheckoutMsg.hidden = false;
      bagCheckoutMsg.innerHTML = `
        <p class="mono"><strong>RESERVA DIRECTA DE ATELIER (FASE 1 · BIZUM / 0% COMISIÓN)</strong></p>
        <p class="bag__note">Heidy confirmará contigo las medidas en cm por DM o correo antes de formalizar el pago por Bizum e incluir tu Ticket Astronómico #001 firmado.</p>
        <div class="bag__actions">
          <button type="button" class="btn-acid bag__copy" id="copyOrderBtn"><span>Copiar mensaje pedido</span></button>
          <a class="chip" href="mailto:hola@acreta.com?subject=${encodeURIComponent("Reserva NOVA 001 — Enana Blanca")}&body=${encodeURIComponent(summary)}">Enviar a hola@acreta.com →</a>
        </div>`;
      $("#copyOrderBtn")?.addEventListener("click", () => {
        navigator.clipboard?.writeText(summary).catch(() => {});
        showToast("✶ Mensaje copiado para Instagram DM / WhatsApp");
      });
    });
  }

  /* ---------------- Rastro de imágenes en Avistamientos ---------------- */
  const sightings = $("#avistamientos"), trail = $("#trail");
  const trailSources = [
    "assets/img/look-01.jpg",
    "assets/img/detalle.jpg",
    "assets/img/look-02.jpg",
    "assets/img/look-03.jpg",
    "assets/img/look-04.jpg",
  ];
  let lastTrailX = 0, lastTrailY = 0, trailIdx = 0;
  sightings.addEventListener("pointermove", (e) => {
    const r = sightings.getBoundingClientRect();
    const x = e.clientX - r.left, y = e.clientY - r.top;
    if (Math.hypot(x - lastTrailX, y - lastTrailY) < 75) return;
    lastTrailX = x; lastTrailY = y;
    const im = document.createElement("img");
    im.className = "trail-img";
    im.src = trailSources[trailIdx++ % trailSources.length];
    const rot = (Math.random() - 0.5) * 22;
    im.style.left = x + "px";
    im.style.top = y + "px";
    im.style.transform = `translate(-50%, -50%) rotate(${rot}deg) scale(0.5)`;
    im.style.opacity = "0";
    trail.appendChild(im);
    requestAnimationFrame(() => {
      im.style.transition = "transform .45s cubic-bezier(.19,1,.22,1), opacity .45s";
      im.style.transform = `translate(-50%, -50%) rotate(${rot}deg) scale(1)`;
      im.style.opacity = "1";
    });
    setTimeout(() => {
      im.style.opacity = "0";
      im.style.transform = `translate(-50%, -35%) rotate(${rot * 1.4}deg) scale(0.75)`;
      setTimeout(() => im.remove(), 450);
    }, 650);
  });

  /* =========================================================
     CONSTELACIONES + RUTA DE NOVAS (CADA DROP = EXPLOSIÓN DE NOVA)
     ========================================================= */
  const pieces = [
    { n: "NOVA 001", name: "Enana Blanca", price: "135 € · Disponible", tech: "Puntillismo a mano · ~40.000 puntos", desc: "Camisa de algodón recuperada e intervenida punto a punto. Talla S (50×69 cm). Primera ignición de la ruta ACRETA.", p: 100, x: 14, y: 32, born: true },
    { n: "NOVA 002", name: "Nebulosa Índigo", price: "250–320 € aprox.", tech: "Combinación textil · Sashiko + Denim", desc: "Chaqueta vaquera reconstruida con paneles de kimono antiguo y costuras vistas en hilo neón y crudo.", p: 78, x: 29, y: 66 },
    { n: "NOVA 003", name: "Cinturón de Orión", price: "180–220 € aprox.", tech: "Bordado astronómico + Ilustración", desc: "Vaquero recuperado o blusa con trazos celestes intervenidos a mano. La prenda encontrada dicta el formato.", p: 52, x: 45, y: 26 },
    { n: "NOVA 004", name: "Marea Lunar", price: "180–220 € aprox.", tech: "Upcycling de satén + Encaje", desc: "Prenda asimétrica que fusiona dos textiles olvidados con líneas orbitales en la espalda.", p: 35, x: 58, y: 58 },
    { n: "NOVA 005", name: "Horizonte de Sucesos", price: "125–145 € aprox.", tech: "Puntillismo inverso · Tinta blanca", desc: "Prenda oscura recuperada e intervenida con miles de puntos blancos. El negativo estelar de la Nova 001.", p: 64, x: 72, y: 24 },
    { n: "NOVA 006", name: "Polvo Cósmico", price: "55–75 € · Cero Residuo", tech: "Corbatas y retales de taller", desc: "Línea Cero Residuo: corbatas vintage, pañuelos y bolsos tote creados con sobrantes de kimono y denim.", p: 22, x: 82, y: 74 },
    { n: "NOVA 007", name: "Trae tu Prenda", price: "Desde 145 € · Próximamente", tech: "Custom Atelier · Tu propia talla", desc: "Envíanos una camisa o chaqueta tuya y la transformamos a mano en tu propia Nova numerada 1 de 1.", p: 88, x: 91, y: 40 },
  ];

  // Ruta secuencial principal (0->1->2->3->4->5->6) + líneas secundarias de constelación
  const routeLinks = [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6]];
  const auxLinks = [[0, 2], [1, 3], [2, 4], [3, 5], [4, 6]];

  const map = $("#chartMap");
  const linesSvg = $("#chartLines");
  const card = $("#chartCard");
  const routeStepsEl = $("#routeSteps");
  const chartCanvas = $("#chartCanvas");
  const cctx = chartCanvas.getContext("2d");

  let CW = 0, CH = 0;
  let activeNovaIdx = 0;
  const novaBursts = []; // Partículas de explosiones de Nova dentro del mapa
  const novaRings = [];  // Ondas expansivas de Nova dentro del mapa
  let routeTraveler = { from: 0, to: 1, t: 0 };

  function resizeChartCanvas() {
    CW = chartCanvas.width = map.clientWidth * DPR;
    CH = chartCanvas.height = map.clientHeight * DPR;
  }
  resizeChartCanvas();

  // Dibujar líneas SVG de constelación y ruta principal
  linesSvg.innerHTML =
    auxLinks.map(([a, b]) => `<line class="constellation-aux" x1="${pieces[a].x * 10}" y1="${pieces[a].y * 5.6}" x2="${pieces[b].x * 10}" y2="${pieces[b].y * 5.6}"/>`).join("") +
    routeLinks.map(([a, b]) => `<line class="route-line" x1="${pieces[a].x * 10}" y1="${pieces[a].y * 5.6}" x2="${pieces[b].x * 10}" y2="${pieces[b].y * 5.6}"/>`).join("");

  // Crear barra superior de pasos de la ruta
  routeStepsEl.innerHTML = pieces.map((pc, i) => `
    <button type="button" class="route-step ${pc.born ? "is-born" : ""} ${i === 0 ? "is-active" : ""}" data-step="${i}" data-cursor="Detonar">
      <i></i><span>${pc.n} · ${pc.name}</span>
    </button>
    ${i < pieces.length - 1 ? `<span class="route-arrow">→</span>` : ""}
  `).join("");

  // Detona una explosión de Nova en la estrella `idx` del mapa de constelación
  function detonateChartNova(idx) {
    const pc = pieces[idx];
    const x = (pc.x / 100) * CW;
    const y = (pc.y / 100) * CH;

    novaRings.push({ x, y, r: 4 * DPR, maxR: 130 * DPR, alpha: 1, color: pc.born ? "#d7ff3b" : "#ff2e4c" });
    novaRings.push({ x, y, r: 2 * DPR, maxR: 85 * DPR, alpha: 0.85, color: "#ece8e0" });

    for (let i = 0; i < 110; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = (1.5 + Math.pow(Math.random(), 0.7) * 9.5) * DPR;
      novaBursts.push({
        x, y,
        px: x, py: y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        alpha: 1,
        decay: 0.014 + Math.random() * 0.015,
        size: (1.2 + Math.random() * 2.2) * DPR,
        color: i % 3 === 0 ? "#d7ff3b" : i % 5 === 0 ? "#ff2e4c" : "#ece8e0",
      });
    }
  }

  const starBtns = [];
  function selectNova(idx, triggerBurst = true) {
    const prevIdx = activeNovaIdx;
    activeNovaIdx = (idx + pieces.length) % pieces.length;
    const pc = pieces[activeNovaIdx];
    const star = starBtns[activeNovaIdx];

    if (prevIdx !== activeNovaIdx) {
      routeTraveler = { from: prevIdx, to: activeNovaIdx, t: 0 };
    }
    if (triggerBurst) detonateChartNova(activeNovaIdx);

    starBtns.forEach((b, i) => b.classList.toggle("is-active", i === activeNovaIdx));
    $$(".route-step", routeStepsEl).forEach((b, i) => b.classList.toggle("is-active", i === activeNovaIdx));

    $("#cardN").textContent = `${pc.n} · ${pc.price || "1/1"}`;
    $("#cardBadge").textContent = pc.born ? "NOVA ACTIVA · 1/1" : `ACRECIÓN ${pc.p}%`;
    $("#cardBadge").style.background = pc.born ? "var(--acid)" : "var(--crimson)";
    $("#cardBadge").style.color = pc.born ? "var(--ink)" : "var(--bone)";
    $("#cardName").textContent = pc.name;
    $("#cardTech").textContent = pc.tech;
    $("#cardDesc").textContent = pc.desc;
    $("#cardState").textContent = pc.born ? "Disponible en Drop 001" : `Fase de ignición: ${pc.p}%`;
    $("#cardBar").style.width = pc.p + "%";

    const mr = map.getBoundingClientRect(), sr = star.getBoundingClientRect();
    const cw = card.offsetWidth || 300;
    let left = sr.left - mr.left + 34, top = sr.top - mr.top - 30;
    if (left + cw + 14 > mr.width) left = sr.left - mr.left - cw - 16;
    left = clamp(left, 10, Math.max(10, mr.width - cw - 10));
    top = clamp(top, 14, Math.max(14, mr.height - 255));
    card.style.left = left + "px";
    card.style.top = top + "px";
    card.classList.add("is-visible");
  }

  pieces.forEach((pc, idx) => {
    const s = document.createElement("button");
    s.className = "star" + (pc.born ? " star--born" : "");
    s.style.left = pc.x + "%"; s.style.top = pc.y + "%";
    s.dataset.cursor = "💥 Nova";
    s.innerHTML = `<span class="star__core"></span><span class="star__label">${pc.n}</span>`;
    s.addEventListener("pointerenter", () => selectNova(idx, true));
    s.addEventListener("click", () => selectNova(idx, true));
    map.appendChild(s);
    starBtns.push(s);
  });

  routeStepsEl.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-step]");
    if (!btn) return;
    selectNova(+btn.dataset.step, true);
  });

  $("#nextNovaBtn").addEventListener("click", () => {
    selectNova(activeNovaIdx + 1, true);
  });

  // Cuando la sección de constelaciones entra por primera vez en pantalla, detonamos la Nova activa
  const chartIO = new IntersectionObserver((entries) => {
    if (entries[0].isIntersecting) {
      selectNova(activeNovaIdx, true);
      chartIO.disconnect();
    }
  }, { threshold: 0.35 });
  chartIO.observe(map);

  function drawChartCanvas(now) {
    const r = map.getBoundingClientRect();
    if (r.bottom < 0 || r.top > innerHeight) return;

    cctx.clearRect(0, 0, CW, CH);

    // 1. Pulsos luminosos viajando constantemente a lo largo de la ruta de Novas
    for (let i = 0; i < routeLinks.length; i++) {
      const [aIdx, bIdx] = routeLinks[i];
      const A = pieces[aIdx], B = pieces[bIdx];
      const ax = (A.x / 100) * CW, ay = (A.y / 100) * CH;
      const bx = (B.x / 100) * CW, by = (B.y / 100) * CH;
      const t = ((now * 0.00045) + i * 0.22) % 1;
      const px = lerp(ax, bx, t), py = lerp(ay, by, t);

      cctx.fillStyle = "#d7ff3b";
      cctx.beginPath();
      cctx.arc(px, py, 3 * DPR, 0, Math.PI * 2);
      cctx.fill();
    }

    // 2. Viajero rápido cuando el usuario salta de una Nova a otra
    if (routeTraveler.t < 1) {
      routeTraveler.t = Math.min(1, routeTraveler.t + 0.06);
      const A = pieces[routeTraveler.from], B = pieces[routeTraveler.to];
      const px = lerp((A.x / 100) * CW, (B.x / 100) * CW, routeTraveler.t);
      const py = lerp((A.y / 100) * CH, (B.y / 100) * CH, routeTraveler.t);
      cctx.fillStyle = "#ff2e4c";
      cctx.beginPath();
      cctx.arc(px, py, 6 * DPR, 0, Math.PI * 2);
      cctx.fill();
    }

    // 3. Partículas de explosión de Nova en cada estrella
    for (let i = novaBursts.length - 1; i >= 0; i--) {
      const p = novaBursts[i];
      p.px = p.x; p.py = p.y;
      p.x += p.vx; p.y += p.vy;
      p.vx *= 0.94; p.vy *= 0.94;
      p.alpha -= p.decay;
      if (p.alpha <= 0) { novaBursts.splice(i, 1); continue; }
      cctx.save();
      cctx.globalAlpha = p.alpha;
      cctx.strokeStyle = p.color;
      cctx.lineWidth = p.size;
      cctx.beginPath();
      cctx.moveTo(p.px, p.py);
      cctx.lineTo(p.x, p.y);
      cctx.stroke();
      cctx.restore();
    }

    // 4. Ondas de choque de cada Nova
    for (let i = novaRings.length - 1; i >= 0; i--) {
      const nr = novaRings[i];
      nr.r += (nr.maxR - nr.r) * 0.09;
      nr.alpha *= 0.93;
      cctx.save();
      cctx.globalAlpha = nr.alpha;
      cctx.strokeStyle = nr.color;
      cctx.lineWidth = 2 * DPR;
      cctx.beginPath();
      cctx.arc(nr.x, nr.y, nr.r, 0, Math.PI * 2);
      cctx.stroke();
      cctx.restore();
      if (nr.alpha < 0.02) novaRings.splice(i, 1);
    }
  }

  /* ---------------- Contadores + Cuenta atrás ---------------- */
  const countIO = new IntersectionObserver((entries) => {
    entries.forEach((en) => {
      if (!en.isIntersecting) return;
      const el = en.target; countIO.unobserve(el);
      const target = +el.dataset.count, t0 = performance.now();
      const step = (now) => {
        const p = clamp((now - t0) / 1500, 0, 1);
        el.textContent = Math.round(target * (1 - Math.pow(1 - p, 3))).toLocaleString("es-ES");
        if (p < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    });
  }, { threshold: 0.5 });
  $$("[data-count]").forEach((el) => countIO.observe(el));

  const TARGET_DROP = new Date("2027-01-18T20:00:00+01:00");
  const DROP_DATE = TARGET_DROP > new Date() ? TARGET_DROP : new Date(Date.now() + 14 * 864e5);
  const cdEls = { d: $('[data-cd="d"]'), h: $('[data-cd="h"]'), m: $('[data-cd="m"]'), s: $('[data-cd="s"]') };
  const tickCD = () => {
    if (!cdEls.d) return;
    let diff = Math.max(0, DROP_DATE - new Date());
    const d = Math.floor(diff / 864e5); diff -= d * 864e5;
    const h = Math.floor(diff / 36e5); diff -= h * 36e5;
    const m = Math.floor(diff / 6e4); diff -= m * 6e4;
    const s = Math.floor(diff / 1e3);
    cdEls.d.textContent = String(d).padStart(2, "0");
    cdEls.h.textContent = String(h).padStart(2, "0");
    cdEls.m.textContent = String(m).padStart(2, "0");
    cdEls.s.textContent = String(s).padStart(2, "0");
  };
  tickCD(); setInterval(tickCD, 1000);

  $("#orbitForm")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const rgpd = $("#orbitRgpd");
    const emailInput = $("input[type='email']", e.target);
    const orbitMsg = $("#orbitMsg");
    if (rgpd && !rgpd.checked) {
      if (orbitMsg) orbitMsg.textContent = "✶ Marca la casilla de privacidad para unirte a La Órbita.";
      return;
    }
    const email = emailInput?.value.trim();
    if (!email) return;
    try {
      localStorage.setItem("acreta_orbit_saved", JSON.stringify({ email, ts: Date.now() }));
    } catch {}
    emailInput.value = "";
    if (rgpd) rgpd.checked = false;
    if (orbitMsg) {
      orbitMsg.innerHTML = `✶ Solicitud guardada en este dispositivo. Para confirmar tu alta directa 24 h antes de la próxima Nova, escribe a <a href="mailto:hola@acreta.com?subject=${encodeURIComponent("Alta La Órbita — ACRETA 24h VIP")}&body=${encodeURIComponent("Hola ACRETA ✶ Quiero acceso anticipado 24 h antes a la próxima Nova con este correo: " + email)}" style="text-decoration:underline;">hola@acreta.com</a>.`;
    }
    showToast("✶ Bienvenida a La Órbita (Acceso 24 h VIP)");
  });

  /* ---------------- Encargo Custom «Trae tu prenda a orbitar» ---------------- */
  const customForm = $("#customForm");
  const customResult = $("#customResult");
  if (customForm && customResult && !customForm.classList.contains("custom__form--preview")) {
    customForm.addEventListener("submit", (e) => {
      e.preventDefault();
      const prenda = $("#customGarment").value;
      const tecnica = $("#customTech").value;
      const contacto = $("#customContact").value.trim();
      const nota = $("#customIdea").value.trim();
      const acepta = $("#customLegalCheck").checked;
      if (!contacto || !acepta) return;
      const brief = `Hola ACRETA ✶ Encargo Custom «Trae tu prenda a orbitar» | Prenda: ${prenda} | Técnica: ${tecnica} | Contacto: ${contacto}${nota ? " | Idea: " + nota : ""} (Desde 145 €, 50 % reserva al aprobar boceto).`;
      customResult.hidden = false;
      customResult.innerHTML = `
        <p class="mono"><strong>SOLICITUD DE ÓRBITA CUSTOM GENERADA</strong></p>
        <p>Envía este resumen por Instagram DM o correo para que Heidy revise tu prenda y prepare el boceto (reserva 50 % por Bizum al aprobar):</p>
        <div class="custom__resultActions">
          <button type="button" class="btn-acid" id="customCopyBtn"><span>Copiar solicitud</span></button>
          <a class="chip" href="mailto:hola@acreta.com?subject=${encodeURIComponent("Encargo Custom — Trae tu prenda a orbitar")}&body=${encodeURIComponent(brief)}">Enviar por correo →</a>
        </div>`;
      $("#customCopyBtn")?.addEventListener("click", () => {
        navigator.clipboard?.writeText(brief).catch(() => {});
        showToast("✶ Solicitud Custom copiada para DM / WhatsApp");
      });
    });
  }

  /* ---------------- Modal Legal, Cuidados, Envíos y Cookies ---------------- */
  const legalModal = $("#legalModal");
  if (legalModal) {
    const tabs = $$(".modal__tab", legalModal);
    const panes = $$(".modal__pane", legalModal);
    const switchTab = (tabName) => {
      const valid = tabs.some((t) => t.dataset.tab === tabName) ? tabName : "envios";
      tabs.forEach((t) => t.classList.toggle("is-on", t.dataset.tab === valid));
      panes.forEach((p) => p.classList.toggle("is-on", p.dataset.pane === valid));
    };
    const openModal = (tabName = "envios") => {
      switchTab(tabName);
      legalModal.classList.add("is-open");
      legalModal.setAttribute("aria-hidden", "false");
    };
    const closeModal = () => {
      legalModal.classList.remove("is-open");
      legalModal.setAttribute("aria-hidden", "true");
    };
    $$("[data-open-modal]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.preventDefault();
        openModal(btn.dataset.openModal);
      });
    });
    tabs.forEach((t) => t.addEventListener("click", () => switchTab(t.dataset.tab)));
    $("#modalClose")?.addEventListener("click", closeModal);
    legalModal.addEventListener("click", (e) => { if (e.target === legalModal) closeModal(); });
    addEventListener("keydown", (e) => { if (e.key === "Escape") closeModal(); });

    const hashTabMap = {
      "#aviso-legal": "legal",
      "#privacidad": "legal",
      "#cookies": "cookies",
      "#envios": "envios",
      "#cuidados": "cuidados",
    };
    const openHashModal = () => {
      const targetTab = hashTabMap[location.hash];
      if (targetTab) openModal(targetTab);
    };
    openHashModal();
    addEventListener("hashchange", openHashModal);
  }

  /* ---------------- Aviso de Cookies (LSSI-CE / AEPD) ---------------- */
  const cookieBanner = $("#cookieBanner");
  if (cookieBanner) {
    const KEY = "acreta_cookie_consent";
    let stored = null;
    try { stored = localStorage.getItem(KEY); } catch {}
    const isNarrow = window.innerWidth <= 760;
    if (!stored) {
      if (!isNarrow) {
        cookieBanner.hidden = false;
      } else {
        const revealOnScroll = () => {
          if (window.scrollY > 140 && !stored) {
            cookieBanner.hidden = false;
            removeEventListener("scroll", revealOnScroll);
          }
        };
        addEventListener("scroll", revealOnScroll, { passive: true });
      }
    }
    const saveChoice = (val) => {
      stored = val;
      try { localStorage.setItem(KEY, val); } catch {}
      cookieBanner.hidden = true;
    };
    $("#cookieAcceptBtn")?.addEventListener("click", () => saveChoice("accepted"));
    $("#cookieEssentialBtn")?.addEventListener("click", () => saveChoice("essential"));
    $$("[data-open-cookies]").forEach((btn) => {
      btn.addEventListener("click", () => {
        cookieBanner.hidden = false;
      });
    });
  }

  /* ---------------- Bucle principal ---------------- */
  function loop(now) {
    if (!document.hidden) {
      mouse.sx = lerp(mouse.sx, mouse.x, 0.1);
      mouse.sy = lerp(mouse.sy, mouse.y, 0.1);
      drawHero(now);
      drawChartCanvas(now);
      updateCoords();
      updateSkew();
    }
    requestAnimationFrame(loop);
  }

  let resizeTimer;
  addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      computeLayout();
      resizeChartCanvas();
    }, 180);
  });

  /* ---------------- Spotlight reactivo al puntero (tarjetas Drop / Custom) ---------------- */
  if (!isTouch) {
    document.addEventListener("pointermove", (e) => {
      const card = e.target.closest(".spotlight-card");
      if (!card) return;
      const r = card.getBoundingClientRect();
      card.style.setProperty("--mx", `${((e.clientX - r.left) / Math.max(1, r.width)) * 100}%`);
      card.style.setProperty("--my", `${((e.clientY - r.top) / Math.max(1, r.height)) * 100}%`);
    }, { passive: true });
  }

  initHeroDots();
  requestAnimationFrame(loop);
})();
