// The game's own art, painted in code: a 256 x 256 pixel-art atlas (8 x 8 tiles of 32 px,
// drawn at a chunky 16 x 16 logical pixels) and one 128 x 128 sheet of glow, water, spark
// and ring sprites. Nothing is loaded from disk or the network.
//
// Tiles are 16 logical pixels and drawn two-for-one, so every edge lands on a hard pixel
// boundary at any distance. Patterns are written to wrap: the crystal seam that leaves the
// right of a tile is the same seam that enters the left of the tile beside it.

import { ATLAS_COLS, TILE_PX } from './config.js';
import { hash3, mulberry32 } from './random.js';

const LOGIC = TILE_PX / 2;
const ATLAS = ATLAS_COLS * TILE_PX;

function rgb(hex) {
  return [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
}

function mix(a, b, t) {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

function shade(c, k) {
  return [Math.min(255, c[0] * k), Math.min(255, c[1] * k), Math.min(255, c[2] * k)];
}

const C = {
  moss: rgb('#6fae3f'),
  mossDark: rgb('#548a30'),
  mossLight: rgb('#95cf58'),
  gold: rgb('#ffd873'),
  dirt: rgb('#83502f'),
  dirtDark: rgb('#6a3d24'),
  dirtLight: rgb('#9b6338'),
  rock: rgb('#6f768b'),
  rockDark: rgb('#575d70'),
  rockLight: rgb('#8d94a8'),
  cloud: rgb('#f2e7d7'),
  cloudDark: rgb('#ddc9b3'),
  cloudLight: rgb('#fff8ee'),
  bark: rgb('#5b3524'),
  barkDark: rgb('#432618'),
  barkLight: rgb('#7c4a2f'),
  ember: rgb('#ff9a3c'),
  emberHot: rgb('#ffd27a'),
  leaf: rgb('#cf6631'),
  leafLight: rgb('#f29a42'),
  leafDark: rgb('#96421f'),
  dusk: rgb('#4b3f70'),
  duskDark: rgb('#352c52'),
  duskLight: rgb('#6b5b96'),
  teal: rgb('#5ef0e2'),
  tealDark: rgb('#1f8f95'),
  tealLight: rgb('#b9fff6'),
  sun: rgb('#d99a45'),
  sunDark: rgb('#a86f2e'),
  sunLight: rgb('#f7c873'),
  glass: rgb('#bfe6dd'),
  glassLight: rgb('#eafaf5'),
  glassDark: rgb('#8fbfb6'),
};

/** Paint one 16 x 16 logical tile, two pixels per logical pixel. */
function paintTile(data, index, fn) {
  const ox = (index % ATLAS_COLS) * TILE_PX;
  const oy = Math.floor(index / ATLAS_COLS) * TILE_PX;
  for (let ly = 0; ly < LOGIC; ly += 1) {
    for (let lx = 0; lx < LOGIC; lx += 1) {
      const c = fn(lx, ly);
      if (!c) continue;
      const r = Math.max(0, Math.min(255, Math.round(c[0])));
      const g = Math.max(0, Math.min(255, Math.round(c[1])));
      const b = Math.max(0, Math.min(255, Math.round(c[2])));
      for (let dy = 0; dy < 2; dy += 1) {
        for (let dx = 0; dx < 2; dx += 1) {
          const i = ((oy + ly * 2 + dy) * ATLAS + ox + lx * 2 + dx) * 4;
          data[i] = r;
          data[i + 1] = g;
          data[i + 2] = b;
          data[i + 3] = 255;
        }
      }
    }
  }
}

/** Loam, shared by the dirt face and the sides of the moss blocks so the edges agree. */
function dirtPixel(x, y) {
  const h = hash3(x, y, 3, 77);
  let c = mix(C.dirt, C.dirtDark, h * 0.5);
  if (h > 0.86) c = C.dirtLight;
  if (h < 0.08) c = C.dirtDark;
  // A few pebbles, two logical pixels each.
  if (hash3(Math.floor(x / 2), Math.floor(y / 2), 7, 5) > 0.93) c = mix(c, C.rockLight, 0.55);
  return c;
}

/** The crystal seam, measured in tile space so it wraps across tile edges. */
function veinPixel(x, y) {
  // Two diagonal seams with a gap, plus sparks where they cross the tile.
  const seamA = (x * 2 + y * 3) % 23;
  const seamB = (x * 3 - y + 40) % 31;
  if (seamA < 3) return seamA === 0 ? C.tealLight : C.teal;
  if (seamB < 2) return C.tealDark;
  const h = hash3(x, y, 12, 31);
  const block = hash3(Math.floor(x / 4), Math.floor(y / 4), 8, 41);
  let c = mix(C.rock, C.rockDark, block * 0.45 + h * 0.25);
  if (hash3(x, y, 2, 7) > 0.93) c = C.rockLight;
  if (seamA < 4) c = mix(c, C.teal, 0.45);
  return c;
}

export function buildAtlas() {
  const canvas = document.createElement('canvas');
  canvas.width = ATLAS;
  canvas.height = ATLAS;
  const ctx = canvas.getContext('2d');
  const image = ctx.createImageData(ATLAS, ATLAS);
  const data = image.data;

  // 0: sunmoss crown, 1: sunmoss side, 2: loam
  paintTile(data, 0, (x, y) => {
    const h = hash3(x, y, 9, 11);
    let c = mix(C.moss, C.mossDark, h * 0.55);
    // Tufts: short bright blades that do not tile, so the crown looks grown, not printed.
    if (hash3(x, y, 6, 21) > 0.9) c = C.mossLight;
    if (h > 0.965) c = C.gold;
    if (hash3(x, y, 6, 31) > 0.988) c = rgb('#fff3b0');
    return c;
  });
  paintTile(data, 1, (x, y) => {
    const fringe = 3 + (hash3(x, 0, 2, 19) > 0.55 ? 1 : 0) + (hash3(x, 0, 3, 23) > 0.8 ? 1 : 0);
    if (y < fringe) return mix(C.mossDark, C.mossLight, hash3(x, y, 5, 12) * 0.6);
    if (y === fringe && hash3(x, 1, 4, 44) > 0.6) return C.mossDark;
    return dirtPixel(x, y);
  });
  paintTile(data, 2, dirtPixel);

  // 3: skyrock, with strata bands and a crack that runs off the tile
  paintTile(data, 3, (x, y) => {
    const h = hash3(x, y, 12, 31);
    const cell = hash3(Math.floor(x / 4), Math.floor(y / 4), 8, 41);
    let c = mix(C.rock, C.rockDark, cell * 0.45 + h * 0.25);
    const band = (y + Math.floor(hash3(x, y, 9, 15) * 2)) % 7;
    if (band === 0) c = mix(c, C.rockLight, 0.3);
    if (band === 3) c = shade(c, 0.86);
    if (hash3(x, y, 2, 7) > 0.93) c = C.rockLight;
    return c;
  });

  // 4: cloudstone, a soft puff with a lit crown
  paintTile(data, 4, (x, y) => {
    const dx = (x - 7.5) / 8;
    const dy = (y - 8.5) / 8;
    const r = Math.sqrt(dx * dx + dy * dy);
    const h = hash3(x, y, 17, 3);
    let c = mix(C.cloud, C.cloudDark, Math.max(0, r - 0.25) * 0.9 + h * 0.12);
    if (hash3(Math.floor(x / 3), Math.floor(y / 3), 1, 5) > 0.62) c = mix(c, C.cloudLight, 0.7);
    if (r < 0.35) c = mix(c, C.cloudLight, 0.55);
    return c;
  });

  // 5: emberwood bark, 6: cut rings
  paintTile(data, 5, (x, y) => {
    const stripe = hash3(x, 0, 3, 61);
    let c = mix(C.bark, C.barkDark, stripe * 0.8);
    if (stripe > 0.72) c = C.barkLight;
    // Embers in the grain: the wood itself glows.
    if (hash3(x, y, 9, 4) > 0.955) c = C.ember;
    if (hash3(x, y, 11, 78) > 0.988) c = C.emberHot;
    if ((x === 3 || x === 12) && y % 7 === 0) c = shade(c, 0.65);
    return c;
  });
  paintTile(data, 6, (x, y) => {
    const d = Math.hypot(x - 7.5, y - 7.5);
    let c = Math.sin(d * 2.4) > 0 ? C.bark : C.barkDark;
    if (d < 2.2) c = C.ember;
    if (d < 1) c = C.emberHot;
    if (d > 6.8) c = C.barkDark;
    return c;
  });

  // 7: emberleaves, clumped with hot tips
  paintTile(data, 7, (x, y) => {
    const h = hash3(x, y, 23, 9);
    const clump = hash3(Math.floor(x / 2), Math.floor(y / 2), 4, 14);
    let c = mix(C.leaf, C.leafDark, h * 0.7);
    if (clump > 0.6) c = mix(C.leaf, C.leafLight, 0.8);
    if (clump > 0.86) c = mix(c, C.leafLight, 0.5);
    if (h > 0.96) c = C.emberHot;
    return c;
  });

  // 8: skycrystal vein
  paintTile(data, 8, veinPixel);

  // 9: dusk moss crown (seen from inside the underside), 10: dusk skin
  paintTile(data, 9, (x, y) => {
    const h = hash3(x, y, 31, 13);
    let c = mix(C.dusk, C.duskDark, h * 0.6);
    if (hash3(x, y, 2, 43) > 0.94) c = C.teal;
    if (hash3(x, y, 5, 63) > 0.985) c = C.tealLight;
    return c;
  });
  paintTile(data, 10, (x, y) => {
    // Moss on the top edge, a teal-lit fringe hanging off the bottom, dusk in between.
    if (y < 2) return mix(C.duskLight, C.dusk, hash3(x, y, 8, 29) * 0.5);
    const fringe = 13 - (hash3(x, 0, 7, 22) > 0.5 ? 2 : 0);
    if (y > fringe) return mix(C.dusk, C.tealDark, hash3(x, y, 6, 8) * 0.45);
    const c = mix(C.dusk, C.duskLight, hash3(x, y, 8, 29) * 0.45);
    return hash3(x, y, 4, 3) > 0.95 ? C.teal : c;
  });

  // 11: crystal block
  paintTile(data, 11, (x, y) => {
    const d = Math.abs(x - 7.5) + Math.abs(y - 7.5);
    let c = mix(C.teal, C.tealLight, Math.max(0, 1 - d / 9));
    if ((x + y) % 7 === 0) c = C.tealLight;
    if (d > 9) c = C.tealDark;
    if (hash3(x, y, 1, 99) > 0.9) c = C.tealLight;
    // A facet line, so the block reads as cut rather than flat.
    if (d < 5 && Math.abs(x - y) === 2) c = mix(c, C.tealLight, 0.6);
    return c;
  });

  // 12: sunstone bricks
  paintTile(data, 12, (x, y) => {
    const row = Math.floor(y / 4);
    const mortar = y % 4 === 0 || (x + (row % 2) * 4) % 8 === 0;
    if (mortar) return C.sunDark;
    const h = hash3(x, y, 14, 17);
    let c = mix(C.sun, C.sunLight, h * 0.55);
    if (h > 0.9) c = C.sunLight;
    if (y % 4 === 1) c = mix(c, C.sunLight, 0.25);
    return c;
  });

  // 13: mistglass
  paintTile(data, 13, (x, y) => {
    const sheen = (x * 2 + y * 3) % 17 < 3;
    let c = mix(C.glass, C.glassDark, hash3(x, y, 3, 71) * 0.5);
    if (sheen) c = C.glassLight;
    if (x % 8 === 0) c = mix(c, C.glassLight, 0.4);
    return c;
  });

  ctx.putImageData(image, 0, 0);
  return canvas;
}

/** One 128 x 128 sheet: glow, falling water, spark and ring, in a 2 x 2 grid. */
export function buildFxSheet() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  const rng = mulberry32(4242);

  // 0 (0,0): soft round glow
  let g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.35, 'rgba(255,255,255,0.55)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);

  // 1 (64,0): falling water, vertical streaks that wrap vertically
  ctx.save();
  ctx.beginPath();
  ctx.rect(64, 0, 64, 64);
  ctx.clip();
  ctx.fillStyle = 'rgba(190,240,240,0.10)';
  ctx.fillRect(64, 0, 64, 64);
  for (let i = 0; i < 70; i += 1) {
    const x = 64 + rng() * 64;
    const y = rng() * 64;
    const len = 6 + rng() * 26;
    const a = 0.12 + rng() * 0.5;
    const w = rng() > 0.7 ? 2 : 1;
    ctx.fillStyle = `rgba(${210 + Math.floor(rng() * 40)},255,255,${a})`;
    ctx.fillRect(x, y, w, len);
    if (y + len > 64) ctx.fillRect(x, 0, w, y + len - 64);
  }
  ctx.restore();

  // 2 (0,64): sparkle
  ctx.save();
  ctx.translate(32, 96);
  g = ctx.createRadialGradient(0, 0, 0, 0, 0, 30);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.2, 'rgba(255,255,255,0.6)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, 30, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.95)';
  ctx.beginPath();
  ctx.moveTo(0, -30);
  ctx.lineTo(4, -4);
  ctx.lineTo(30, 0);
  ctx.lineTo(4, 4);
  ctx.lineTo(0, 30);
  ctx.lineTo(-4, 4);
  ctx.lineTo(-30, 0);
  ctx.lineTo(-4, -4);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // 3 (64,64): soft ring
  ctx.save();
  ctx.translate(96, 96);
  ctx.strokeStyle = 'rgba(255,255,255,0.9)';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(0, 0, 24, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.lineWidth = 12;
  ctx.beginPath();
  ctx.arc(0, 0, 24, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  return canvas;
}
