// Procedural canvas textures (generated once, cached). Keeps the game fully
// self-contained: no external texture downloads required.
import * as THREE from 'three';

const cache = new Map();

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')];
}

// deterministic PRNG
export function rng(seed = 1) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) % 100000) / 100000;
  };
}

function finish(c, { repeat = true, srgb = true, aniso = 8 } = {}) {
  const t = new THREE.CanvasTexture(c);
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = aniso;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.needsUpdate = true;
  return t;
}

function speckle(ctx, w, h, n, colors, r, sizeMax = 2) {
  for (let i = 0; i < n; i++) {
    ctx.fillStyle = colors[Math.floor(r() * colors.length)];
    const s = 0.5 + r() * sizeMax;
    ctx.fillRect(r() * w, r() * h, s, s);
  }
}

// Road surface with lane markings. u = across road (0..1), v = along road.
export function roadTextures(lanes, wet) {
  const key = `road-${lanes}-${wet}`;
  if (cache.has(key)) return cache.get(key);
  const W = 512;
  const H = 1024;
  const [c, ctx] = canvas(W, H);
  const r = rng(lanes * 7 + 3);
  ctx.fillStyle = wet ? '#232427' : '#3b3c3f';
  ctx.fillRect(0, 0, W, H);
  // aggregate noise
  speckle(ctx, W, H, 60000, wet ? ['#1c1d20', '#2a2b2f', '#303136'] : ['#2f3033', '#46474b', '#525357', '#38393c'], r, 1.6);
  // tyre-worn racing line darkening (two bands per lane)
  const g = ctx.createLinearGradient(0, 0, W, 0);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  for (let l = 0; l < lanes; l++) {
    const a = (l + 0.3) / lanes;
    const b = (l + 0.7) / lanes;
    g.addColorStop(a, 'rgba(0,0,0,0.10)');
    g.addColorStop((a + b) / 2, 'rgba(0,0,0,0.02)');
    g.addColorStop(b, 'rgba(0,0,0,0.10)');
  }
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  // cracks / patches
  ctx.strokeStyle = 'rgba(20,20,22,0.55)';
  for (let i = 0; i < 18; i++) {
    ctx.lineWidth = 0.6 + r();
    ctx.beginPath();
    let x = r() * W;
    let y = r() * H;
    ctx.moveTo(x, y);
    for (let k = 0; k < 6; k++) {
      x += (r() - 0.5) * 30;
      y += (r() - 0.5) * 30;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  // edge lines (solid white)
  const edge = 0.035 * W;
  ctx.fillStyle = '#e8e8e2';
  ctx.fillRect(edge, 0, 7, H);
  ctx.fillRect(W - edge - 7, 0, 7, H);
  // lane dividers (dashed)
  for (let l = 1; l < lanes; l++) {
    const x = (l / lanes) * W - 3;
    for (let y = 0; y < H; y += 256) ctx.fillRect(x, y + 40, 6, 128);
  }
  // wear on paint
  speckle(ctx, W, H, 6000, ['rgba(60,60,60,0.5)'], r, 1.5);
  const map = finish(c);

  // roughness map (wet = shiny puddles)
  const [rc, rctx] = canvas(256, 512);
  rctx.fillStyle = wet ? '#505050' : '#d8d8d8';
  rctx.fillRect(0, 0, 256, 512);
  speckle(rctx, 256, 512, 9000, wet ? ['#303030', '#404040', '#6a6a6a'] : ['#c0c0c0', '#eeeeee', '#b0b0b0'], r, 2);
  if (wet) {
    for (let i = 0; i < 30; i++) {
      rctx.fillStyle = 'rgba(10,10,10,0.6)';
      rctx.beginPath();
      rctx.ellipse(r() * 256, r() * 512, 8 + r() * 30, 15 + r() * 50, 0, 0, Math.PI * 2);
      rctx.fill();
    }
  }
  const roughness = finish(rc, { srgb: false });
  // bump/normal-ish height map from noise
  const [bc, bctx] = canvas(256, 512);
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, 256, 512);
  speckle(bctx, 256, 512, 20000, ['#606060', '#a0a0a0', '#707070', '#909090'], r, 1.5);
  const bump = finish(bc, { srgb: false });
  const res = { map, roughness, bump };
  cache.set(key, res);
  return res;
}

export function curbTexture() {
  if (cache.has('curb')) return cache.get('curb');
  const [c, ctx] = canvas(64, 256);
  for (let i = 0; i < 4; i++) {
    ctx.fillStyle = i % 2 ? '#f2f2f2' : '#d0161b';
    ctx.fillRect(0, i * 64, 64, 64);
  }
  const t = finish(c);
  cache.set('curb', t);
  return t;
}

export function groundTexture(kind) {
  const key = `ground-${kind}`;
  if (cache.has(key)) return cache.get(key);
  const [c, ctx] = canvas(512, 512);
  const r = rng(kind.length * 13);
  const palettes = {
    grass: ['#3d5a26', '#4a6b2c', '#36511f', '#557a33', '#2f4719'],
    dry: ['#7d7a4a', '#8a8553', '#6c6a3f', '#958f5c', '#5e5c38'],
    alpine: ['#4c5e36', '#5a6c40', '#44542f', '#6d7a52', '#808080'],
    sand: ['#d8c39a', '#cfb98d', '#e2cfa7', '#c6ae80', '#bfa676'],
    urban: ['#4a4b46', '#55564f', '#3f403c', '#5e5f58', '#484843'],
    night: ['#1d2420', '#222a24', '#18201b', '#2a322b', '#151b17'],
  };
  const pal = palettes[kind] || palettes.grass;
  ctx.fillStyle = pal[0];
  ctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 400; i++) {
    ctx.fillStyle = pal[Math.floor(r() * pal.length)];
    ctx.globalAlpha = 0.25;
    ctx.beginPath();
    ctx.arc(r() * 512, r() * 512, 10 + r() * 60, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  speckle(ctx, 512, 512, 40000, pal, r, 1.8);
  const t = finish(c);
  cache.set(key, t);
  return t;
}

// Building facade with window grid; emissive variant lights random windows.
export function facadeTextures(seed = 1, style = 'glass') {
  const key = `facade-${seed}-${style}`;
  if (cache.has(key)) return cache.get(key);
  const W = 256;
  const H = 512;
  const [c, ctx] = canvas(W, H);
  const [e, ectx] = canvas(W, H);
  const r = rng(seed * 31 + 7);
  const base = style === 'glass' ? ['#2c3e50', '#34495e', '#1f2d3a', '#3d566e'] : ['#8d8273', '#a39887', '#7a6f61', '#6d6a64'];
  ctx.fillStyle = base[seed % base.length];
  ctx.fillRect(0, 0, W, H);
  ectx.fillStyle = '#000';
  ectx.fillRect(0, 0, W, H);
  const cols = 8;
  const rows = 16;
  const cw = W / cols;
  const rh = H / rows;
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const lit = r() < 0.35;
      ctx.fillStyle = style === 'glass' ? (r() < 0.5 ? '#5d7f9e' : '#46657f') : '#2b3440';
      ctx.fillRect(x * cw + 3, y * rh + 4, cw - 6, rh - 8);
      // reflection gradient
      ctx.fillStyle = 'rgba(255,255,255,0.08)';
      ctx.fillRect(x * cw + 3, y * rh + 4, (cw - 6) / 2, rh - 8);
      if (lit) {
        const warm = r() < 0.7;
        ectx.fillStyle = warm ? `rgba(255,${200 + Math.floor(r() * 40)},${120 + Math.floor(r() * 60)},1)` : 'rgba(170,210,255,1)';
        ectx.fillRect(x * cw + 3, y * rh + 4, cw - 6, rh - 8);
      }
    }
  }
  const res = { map: finish(c), emissive: finish(e) };
  cache.set(key, res);
  return res;
}

export function checkerTexture() {
  if (cache.has('checker')) return cache.get('checker');
  const [c, ctx] = canvas(256, 64);
  for (let y = 0; y < 2; y++)
    for (let x = 0; x < 8; x++) {
      ctx.fillStyle = (x + y) % 2 ? '#111' : '#f5f5f5';
      ctx.fillRect(x * 32, y * 32, 32, 32);
    }
  const t = finish(c);
  cache.set('checker', t);
  return t;
}

export function barrierTexture(kind) {
  const key = `barrier-${kind}`;
  if (cache.has(key)) return cache.get(key);
  const [c, ctx] = canvas(256, 64);
  const r = rng(5);
  if (kind === 'concrete') {
    ctx.fillStyle = '#b9b6ae';
    ctx.fillRect(0, 0, 256, 64);
    speckle(ctx, 256, 64, 3000, ['#a8a59d', '#c6c3bb', '#9d9a92'], r, 1.5);
    ctx.fillStyle = '#8d8a83';
    ctx.fillRect(0, 0, 2, 64);
    ctx.fillRect(128, 0, 2, 64);
  } else if (kind === 'tecpro') {
    for (let i = 0; i < 4; i++) {
      ctx.fillStyle = i % 2 ? '#e8e8e8' : '#c8102e';
      ctx.fillRect(i * 64, 0, 64, 64);
    }
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.fillRect(0, 58, 256, 6);
  } else if (kind === 'neon') {
    ctx.fillStyle = '#16161c';
    ctx.fillRect(0, 0, 256, 64);
    ctx.fillStyle = '#2a2a33';
    ctx.fillRect(0, 0, 256, 6);
  } else {
    // steel guardrail
    const g = ctx.createLinearGradient(0, 0, 0, 64);
    g.addColorStop(0, '#d9dde0');
    g.addColorStop(0.3, '#9aa1a6');
    g.addColorStop(0.5, '#e8ecef');
    g.addColorStop(0.75, '#8d9499');
    g.addColorStop(1, '#c8ccd0');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 64);
  }
  const t = finish(c);
  cache.set(key, t);
  return t;
}

export function softSpriteTexture() {
  if (cache.has('soft')) return cache.get('soft');
  const [c, ctx] = canvas(128, 128);
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.4, 'rgba(255,255,255,0.5)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const t = finish(c, { repeat: false });
  cache.set('soft', t);
  return t;
}

export function cloudTexture(seed = 1) {
  const key = `cloud-${seed}`;
  if (cache.has(key)) return cache.get(key);
  const [c, ctx] = canvas(512, 256);
  const r = rng(seed * 17);
  for (let i = 0; i < 45; i++) {
    const x = 90 + r() * 330;
    const y = 90 + r() * 90 - Math.abs(x - 256) * 0.15;
    const rad = 25 + r() * 60;
    const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
    g.addColorStop(0, 'rgba(255,255,255,0.55)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  const t = finish(c, { repeat: false });
  cache.set(key, t);
  return t;
}

export function crowdTexture() {
  if (cache.has('crowd')) return cache.get('crowd');
  const [c, ctx] = canvas(512, 128);
  const r = rng(99);
  ctx.fillStyle = '#2a2a30';
  ctx.fillRect(0, 0, 512, 128);
  const cols = ['#e63946', '#f1faee', '#a8dadc', '#457b9d', '#ffb703', '#fb8500', '#2a9d8f', '#e9c46a'];
  for (let y = 4; y < 128; y += 10)
    for (let x = 2; x < 512; x += 6) {
      if (r() < 0.85) {
        ctx.fillStyle = cols[Math.floor(r() * cols.length)];
        ctx.fillRect(x, y + r() * 2, 4, 6);
        ctx.fillStyle = '#e0b48a';
        ctx.fillRect(x + 1, y - 2, 2, 2);
      }
    }
  const t = finish(c);
  cache.set('crowd', t);
  return t;
}

export function nameTagTexture(text, color = '#ffffff') {
  const [c, ctx] = canvas(512, 128);
  ctx.font = '700 54px "Segoe UI", system-ui, sans-serif';
  const w = Math.min(500, ctx.measureText(text).width + 60);
  ctx.fillStyle = 'rgba(8,10,16,0.72)';
  const x = (512 - w) / 2;
  ctx.beginPath();
  ctx.roundRect(x, 24, w, 80, 18);
  ctx.fill();
  ctx.fillStyle = color;
  ctx.fillRect(x + 14, 44, 6, 40);
  ctx.fillStyle = '#fff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 256 + 6, 66);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
