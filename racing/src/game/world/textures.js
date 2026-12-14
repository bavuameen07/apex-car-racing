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
    sand: ['#d0af76', '#c7a46a', '#dabc86', '#bd985e', '#b58f56'],
    dirt: ['#a8714a', '#b57d52', '#96623e', '#c08a5c', '#8a5836'],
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
  } else if (kind === 'wood') {
    // beach fence: sun-bleached planks with a painted top rail
    for (let i = 0; i < 8; i++) {
      const tone = 150 + Math.floor(r() * 50);
      ctx.fillStyle = `rgb(${tone + 40},${tone + 14},${tone - 30})`;
      ctx.fillRect(i * 32, 0, 32, 64);
      ctx.fillStyle = 'rgba(60,40,20,0.45)';
      ctx.fillRect(i * 32, 0, 2, 64);
    }
    speckle(ctx, 256, 64, 1500, ['rgba(90,60,30,0.35)', 'rgba(255,240,200,0.25)'], r, 2);
    ctx.fillStyle = '#19b5c9';
    ctx.fillRect(0, 0, 256, 9);
    ctx.fillStyle = '#f3f0e6';
    ctx.fillRect(0, 9, 256, 4);
  } else if (kind === 'rock') {
    // canyon: rough red earth bank
    ctx.fillStyle = '#9a5a36';
    ctx.fillRect(0, 0, 256, 64);
    for (let i = 0; i < 90; i++) {
      ctx.fillStyle = ['#7f4528', '#b06c44', '#8c4f2e', '#c27d52', '#6e3a21'][Math.floor(r() * 5)];
      ctx.beginPath();
      ctx.ellipse(r() * 256, r() * 64, 6 + r() * 16, 4 + r() * 9, r() * 3, 0, Math.PI * 2);
      ctx.fill();
    }
    speckle(ctx, 256, 64, 2500, ['#6e3a21', '#c98a5e', '#8a4b2c'], r, 2);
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

// Loose road surfaces: dirt, sand, mud. u = across the road, v = along it.
// Two darker wheel ruts run along the road; no painted lines.
export function looseRoadTexture(kind) {
  const key = `loose-${kind}`;
  if (cache.has(key)) return cache.get(key);
  const W = 512;
  const H = 1024;
  const [c, ctx] = canvas(W, H);
  const r = rng(kind.length * 17 + 5);
  const pal = {
    dirt: { base: '#a97650', tones: ['#9a6844', '#b88560', '#8c5c3a', '#c39068', '#a2714c'], rut: 'rgba(70,40,20,0.30)', stone: ['#d2b497', '#7d5233'] },
    sand: { base: '#c9a56a', tones: ['#c09b60', '#d3b178', '#b58f56', '#d9b980', '#c7a268'], rut: 'rgba(110,80,40,0.3)', stone: ['#ead9b0', '#a3824e'] },
    mud: { base: '#5c4631', tones: ['#4f3b29', '#69523a', '#443223', '#735b41', '#59432e'], rut: 'rgba(20,12,6,0.42)', stone: ['#8a7355', '#3a2a1c'] },
  }[kind] || null;
  const p = pal || { base: '#a97650', tones: ['#9a6844'], rut: 'rgba(0,0,0,0.3)', stone: ['#fff'] };
  ctx.fillStyle = p.base;
  ctx.fillRect(0, 0, W, H);
  for (let i = 0; i < 260; i++) {
    ctx.fillStyle = p.tones[Math.floor(r() * p.tones.length)];
    ctx.globalAlpha = 0.35;
    ctx.beginPath();
    ctx.ellipse(r() * W, r() * H, 12 + r() * 50, 20 + r() * 90, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  speckle(ctx, W, H, 50000, p.tones, r, 2);
  // wheel ruts
  for (const cx of [0.3, 0.7]) {
    const g = ctx.createLinearGradient((cx - 0.09) * W, 0, (cx + 0.09) * W, 0);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(0.5, p.rut);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect((cx - 0.09) * W, 0, 0.18 * W, H);
  }
  // pebbles
  for (let i = 0; i < 500; i++) {
    ctx.fillStyle = p.stone[Math.floor(r() * p.stone.length)];
    ctx.beginPath();
    ctx.arc(r() * W, r() * H, 0.8 + r() * 2.4, 0, Math.PI * 2);
    ctx.fill();
  }
  if (kind === 'mud') {
    // wet patches catch the light
    for (let i = 0; i < 40; i++) {
      ctx.fillStyle = 'rgba(150,130,105,0.22)';
      ctx.beginPath();
      ctx.ellipse(r() * W, r() * H, 10 + r() * 40, 16 + r() * 60, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  // soft edges where the road meets the land
  const e = ctx.createLinearGradient(0, 0, W, 0);
  e.addColorStop(0, 'rgba(0,0,0,0.22)');
  e.addColorStop(0.06, 'rgba(0,0,0,0)');
  e.addColorStop(0.94, 'rgba(0,0,0,0)');
  e.addColorStop(1, 'rgba(0,0,0,0.22)');
  ctx.fillStyle = e;
  ctx.fillRect(0, 0, W, H);
  const map = finish(c);
  const [bc, bctx] = canvas(256, 512);
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, 256, 512);
  speckle(bctx, 256, 512, 26000, ['#505050', '#b0b0b0', '#686868', '#989898'], r, 2.4);
  const bump = finish(bc, { srgb: false });
  const res = { map, bump };
  cache.set(key, res);
  return res;
}

// Ramp deck: timber planks with warning chevrons pointing up the ramp.
export function rampTexture() {
  if (cache.has('ramp')) return cache.get('ramp');
  const [c, ctx] = canvas(512, 256);
  const r = rng(77);
  for (let i = 0; i < 16; i++) {
    const tone = 120 + Math.floor(r() * 50);
    ctx.fillStyle = `rgb(${tone + 50},${tone + 12},${tone - 40})`;
    ctx.fillRect(i * 32, 0, 32, 256);
    ctx.fillStyle = 'rgba(40,24,10,0.5)';
    ctx.fillRect(i * 32, 0, 2, 256);
  }
  speckle(ctx, 512, 256, 5000, ['rgba(60,36,14,0.35)', 'rgba(255,230,180,0.2)'], r, 2);
  // chevrons (v runs up the ramp)
  ctx.fillStyle = '#ffd23f';
  for (let k = 0; k < 2; k++) {
    const y = 60 + k * 110;
    ctx.beginPath();
    ctx.moveTo(40, y + 50);
    ctx.lineTo(256, y);
    ctx.lineTo(472, y + 50);
    ctx.lineTo(472, y + 80);
    ctx.lineTo(256, y + 30);
    ctx.lineTo(40, y + 80);
    ctx.closePath();
    ctx.fill();
  }
  const t = finish(c);
  cache.set('ramp', t);
  return t;
}

// Item box faces: bright panel with a question mark.
export function itemBoxTexture() {
  if (cache.has('itembox')) return cache.get('itembox');
  const [c, ctx] = canvas(256, 256);
  const g = ctx.createLinearGradient(0, 0, 256, 256);
  g.addColorStop(0, '#ffcf3a');
  g.addColorStop(0.5, '#ff8a1f');
  g.addColorStop(1, '#ff3d6e');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  ctx.lineWidth = 16;
  ctx.strokeStyle = '#ffffff';
  ctx.strokeRect(14, 14, 228, 228);
  ctx.fillStyle = 'rgba(255,255,255,0.18)';
  ctx.fillRect(22, 22, 212, 90);
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 170px "Segoe UI", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = 'rgba(120,30,0,0.6)';
  ctx.shadowBlur = 12;
  ctx.fillText('?', 128, 140);
  const t = finish(c, { repeat: false });
  cache.set('itembox', t);
  return t;
}

// Oil slick: dark blob with a faint rainbow sheen and a soft edge.
export function oilTexture() {
  if (cache.has('oil')) return cache.get('oil');
  const [c, ctx] = canvas(256, 256);
  const r = rng(31);
  ctx.clearRect(0, 0, 256, 256);
  const blob = (x, y, rad, col) => {
    const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
    g.addColorStop(0, col);
    g.addColorStop(0.75, col);
    g.addColorStop(1, 'rgba(8,8,14,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, rad, 0, Math.PI * 2);
    ctx.fill();
  };
  blob(128, 128, 96, 'rgba(8,8,14,0.96)');
  for (let i = 0; i < 9; i++) {
    const a = r() * Math.PI * 2;
    blob(128 + Math.cos(a) * 70, 128 + Math.sin(a) * 70, 26 + r() * 22, 'rgba(8,8,14,0.96)');
  }
  // sheen
  ctx.globalCompositeOperation = 'source-atop';
  const sh = ctx.createLinearGradient(40, 40, 216, 216);
  sh.addColorStop(0, 'rgba(120,80,255,0.0)');
  sh.addColorStop(0.35, 'rgba(120,80,255,0.35)');
  sh.addColorStop(0.5, 'rgba(60,220,220,0.3)');
  sh.addColorStop(0.65, 'rgba(255,170,80,0.25)');
  sh.addColorStop(1, 'rgba(255,170,80,0)');
  ctx.fillStyle = sh;
  ctx.fillRect(0, 0, 256, 256);
  ctx.globalCompositeOperation = 'source-over';
  const t = finish(c, { repeat: false });
  cache.set('oil', t);
  return t;
}

// Sticky slime: bright green goo with bubbles and a soft edge.
export function slimeTexture() {
  if (cache.has('slime')) return cache.get('slime');
  const [c, ctx] = canvas(256, 256);
  const r = rng(57);
  const blob = (x, y, rad, col) => {
    const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
    g.addColorStop(0, col);
    g.addColorStop(0.8, col);
    g.addColorStop(1, 'rgba(70,160,30,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, rad, 0, Math.PI * 2);
    ctx.fill();
  };
  blob(128, 128, 92, 'rgba(96,196,44,0.95)');
  for (let i = 0; i < 10; i++) {
    const a = r() * Math.PI * 2;
    blob(128 + Math.cos(a) * 72, 128 + Math.sin(a) * 72, 20 + r() * 24, 'rgba(96,196,44,0.95)');
  }
  ctx.globalCompositeOperation = 'source-atop';
  blob(110, 104, 60, 'rgba(160,236,90,0.55)');
  for (let i = 0; i < 16; i++) {
    const x = 60 + r() * 136;
    const y = 60 + r() * 136;
    const rad = 4 + r() * 10;
    ctx.fillStyle = 'rgba(40,110,20,0.35)';
    ctx.beginPath();
    ctx.arc(x, y, rad, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(235,255,210,0.75)';
    ctx.beginPath();
    ctx.arc(x - rad * 0.3, y - rad * 0.3, rad * 0.32, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalCompositeOperation = 'source-over';
  const t = finish(c, { repeat: false });
  cache.set('slime', t);
  return t;
}
