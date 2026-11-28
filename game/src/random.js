// Seeded randomness and smooth noise for the isles. Nothing here reads the clock or
// Math.random, so the same seed always builds the same sky.

/** Mulberry32: a small, fast, seedable generator in 0..1. */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * A small integer hash, stable across runs. x, y and z are weighted with large odd
 * constants so neighbouring voxels do not land in the same bucket, then the result is
 * avalanched with a 32-bit multiply.
 */
export function hash3(x, y, z, seed) {
  let h = (x * 374761393 + y * 668265263 + z * 2147483647 + seed * 144665) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

const fade = (t) => t * t * (3 - 2 * t);

function lerp(a, b, t) {
  return a + (b - a) * t;
}

/** Smooth 2D value noise in 0..1. */
export function noise2(x, z, seed) {
  const xi = Math.floor(x);
  const zi = Math.floor(z);
  const xf = fade(x - xi);
  const zf = fade(z - zi);
  const a = hash3(xi, 0, zi, seed);
  const b = hash3(xi + 1, 0, zi, seed);
  const c = hash3(xi, 0, zi + 1, seed);
  const d = hash3(xi + 1, 0, zi + 1, seed);
  return lerp(lerp(a, b, xf), lerp(c, d, xf), zf);
}

/** Smooth 3D value noise in 0..1. */
export function noise3(x, y, z, seed) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const zi = Math.floor(z);
  const xf = fade(x - xi);
  const yf = fade(y - yi);
  const zf = fade(z - zi);
  const n000 = hash3(xi, yi, zi, seed);
  const n100 = hash3(xi + 1, yi, zi, seed);
  const n010 = hash3(xi, yi + 1, zi, seed);
  const n110 = hash3(xi + 1, yi + 1, zi, seed);
  const n001 = hash3(xi, yi, zi + 1, seed);
  const n101 = hash3(xi + 1, yi, zi + 1, seed);
  const n011 = hash3(xi, yi + 1, zi + 1, seed);
  const n111 = hash3(xi + 1, yi + 1, zi + 1, seed);
  const x00 = lerp(n000, n100, xf);
  const x10 = lerp(n010, n110, xf);
  const x01 = lerp(n001, n101, xf);
  const x11 = lerp(n011, n111, xf);
  return lerp(lerp(x00, x10, yf), lerp(x01, x11, yf), zf);
}

/** Fractal value noise: octaves of noise2 at halving weight, in 0..1. */
export function fbm2(x, z, seed, octaves = 4) {
  let sum = 0;
  let amp = 0.5;
  let total = 0;
  for (let i = 0; i < octaves; i += 1) {
    sum += noise2(x, z, seed + i * 101) * amp;
    total += amp;
    x *= 2.03;
    z *= 2.03;
    amp *= 0.5;
  }
  return sum / total;
}

export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
export const smoothstep = (a, b, t) => {
  const u = clamp((t - a) / (b - a), 0, 1);
  return u * u * (3 - 2 * u);
};

/** A float in [lo, hi) from a seeded generator, so a scene can place sparks repeatably. */
export const randBetween = (rng, lo, hi) => lo + (hi - lo) * rng();
