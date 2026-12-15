// The Observatory's night sky (same file as artemis-observatory/public/sky.js), for the Original theme only.
// Drawn once (and again on resize or theme change). No animation, so it costs nothing while the page is open.
(() => {
  const canvas = document.querySelector(".sky");
  const ctx = canvas && canvas.getContext("2d");
  if (!ctx) return;
  const root = document.documentElement;
  // Same seed every visit, so it is always the same sky.
  const rng = seed => () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const gauss = r => { let u = 0, v = 0; while (!u) u = r(); while (!v) v = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
  const STARS = ["#fdf9ff", "#e8c7ff", "#ffc4ea", "#ffe1ad", "#e2bbff"];

  function draw() {
    if ((root.dataset.theme || "original") !== "original") { canvas.hidden = true; return; }
    canvas.hidden = false;
    const W = innerWidth, H = Math.max(innerHeight, screen.height || 0), dpr = Math.min(devicePixelRatio || 1, 1.5);
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    canvas.style.width = W + "px"; canvas.style.height = H + "px";
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const rand = rng(20261119);
    const portrait = H > W * 1.15;
    const band = { cx: W * (portrait ? .56 : .6), cy: H * (portrait ? .4 : .44), a: portrait ? -1.05 : -.42, len: Math.hypot(W, H) * 1.35, s: Math.max(46, Math.min(W, H) * (portrait ? .15 : .12)) };
    const cos = Math.cos(band.a), sin = Math.sin(band.a);

    // Base: the website's sky colours, top to bottom.
    const base = ctx.createLinearGradient(0, 0, 0, H);
    base.addColorStop(0, "#170b26"); base.addColorStop(1, "#201034");
    ctx.fillStyle = base; ctx.fillRect(0, 0, W, H);

    // Soft glow along the band, gentler than the website.
    ctx.globalCompositeOperation = "lighter";
    for (const [t, rgb, alpha, size] of [[-.18, "165,139,255", .22, 1.5], [.08, "255,214,170", .14, 1.1], [.26, "255,150,220", .09, 1.2], [-.38, "165,139,255", .12, 1.3]]) {
      const x = band.cx + cos * band.len * t, y = band.cy + sin * band.len * t, r = band.s * 4 * size;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, `rgba(${rgb},${alpha})`); g.addColorStop(1, `rgba(${rgb},0)`);
      ctx.fillStyle = g; ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }

    // Stars: most of them in the band, a few scattered. About a third as many as the website.
    const area = W * H;
    const inBand = Math.round(Math.min(1500, Math.max(320, area / 1200)));
    const scattered = Math.round(Math.min(260, Math.max(60, area / 9000)));
    const star = (x, y, r, a) => { ctx.globalAlpha = a; ctx.fillStyle = STARS[Math.floor(rand() * STARS.length)]; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); };
    for (let i = 0; i < inBand; i++) {
      const u = Math.max(-.5, Math.min(.5, gauss(rand) * .24)) * band.len;
      const v = gauss(rand) * band.s * (.75 + Math.exp(-((u / (band.len * .13)) ** 2)) * .55);
      star(band.cx + cos * u - sin * v, band.cy + sin * u + cos * v, .25 + rand() ** 3 * 1.1, .18 + rand() * .5);
    }
    for (let i = 0; i < scattered; i++) star(rand() * W, rand() * H, .3 + rand() ** 4 * 1.2, .15 + rand() * .45);
    // A handful of brighter stars with a small halo.
    for (let i = 0; i < 9; i++) {
      const x = rand() * W, y = rand() * H, r = 1 + rand() * .8;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r * 7);
      g.addColorStop(0, "rgba(255,240,255,.45)"); g.addColorStop(1, "rgba(255,240,255,0)");
      ctx.globalAlpha = 1; ctx.fillStyle = g; ctx.fillRect(x - r * 7, y - r * 7, r * 14, r * 14);
      star(x, y, r, .9);
    }
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = "source-over";
  }

  let timer = 0;
  addEventListener("resize", () => { clearTimeout(timer); timer = setTimeout(draw, 150); });
  new MutationObserver(draw).observe(root, { attributes: true, attributeFilter: ["data-theme"] });
  draw();
})();
