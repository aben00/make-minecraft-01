// The sky itself: a chunked voxel volume holding a chain of floating isles. Each isle has a
// sunlit crown and an inverted underside of dusk moss, hanging emberwood and sky-crystal veins.
// Generation is seeded, so seed 20261128 always builds the same sky.
//
// The volume is a flat Uint8Array indexed y-major (y, then z, then x), which keeps column
// scans (surfaceAt / undersideAt) walking contiguous memory.

import {
  AIR,
  CLOUDSTONE,
  CRYSTAL_VEIN,
  DUSKMOSS,
  EMBERLEAVES,
  EMBERWOOD,
  LOAM,
  MISTGLASS,
  SKYCRYSTAL,
  SKYROCK,
  SUNMOSS,
  SUNSTONE,
  WORLD,
} from './config.js';
import { clamp, fbm2, mulberry32, noise2, noise3 } from './random.js';

/** The chain of isles. Overlapping footprints merge into one continuous underside shelf. */
const ISLES = [
  { name: 'Hearth', cx: 68, cz: 78, r: 34, top: 64, bottom: 34, topAmp: 4.2, trees: 11 },
  { name: 'Emberfall', cx: 112, cz: 92, r: 28, top: 96, bottom: 72, topAmp: 5.2, trees: 8 },
  { name: 'Vault', cx: 64, cz: 66, r: 24, top: 134, bottom: 106, topAmp: 4.6, trees: 6 },
  { name: 'Crown', cx: 36, cz: 84, r: 16, top: 128, bottom: 106, topAmp: 3.4, trees: 4 },
  { name: 'Drift', cx: 90, cz: 48, r: 14, top: 140, bottom: 108, topAmp: 3.2, trees: 3 },
  { name: 'Skerry', cx: 136, cz: 100, r: 10, top: 88, bottom: 76, topAmp: 2.4, trees: 2 },
];

const CLOUD_PUFFS = [
  { cx: 20, cy: 156, cz: 22, r: 14 },
  { cx: 142, cy: 168, cz: 40, r: 11 },
  { cx: 136, cy: 44, cz: 118, r: 9 },
  { cx: 26, cy: 44, cz: 132, r: 10 },
];

const WATERFALLS = [
  { x: 68, z: 108, width: 3.2, length: 84 },
  { x: 130, z: 84, width: 2.8, length: 76 },
  { x: 40, z: 66, width: 2.6, length: 96 },
];

/** Vein clusters, one per isle that has an underside worth mining. */
const VEIN_GROUPS = [
  { isle: ISLES[1], count: 6 },
  { isle: ISLES[2], count: 6 },
  { isle: ISLES[3], count: 2 },
  { isle: ISLES[4], count: 2 },
];

export class Sky {
  constructor(seed) {
    this.seed = seed >>> 0;
    this.sx = WORLD.sx;
    this.sy = WORLD.sy;
    this.sz = WORLD.sz;
    this.data = new Uint8Array(this.sx * this.sy * this.sz);
    this.rifts = [];
    this.waterfalls = [];
    this.crystalSites = [];
    this.beacon = { x: 68.5, y: 64, z: 98.5, lit: false, beamY: 70 };
    this.spawn = { x: 68.5, y: 65, z: 106.5 };
    this.isles = ISLES;
    this.time = 0;
  }

  index(x, y, z) {
    return (y * this.sz + z) * this.sx + x;
  }

  inside(x, y, z) {
    return x >= 0 && y >= 0 && z >= 0 && x < this.sx && y < this.sy && z < this.sz;
  }

  get(x, y, z) {
    if (!this.inside(x, y, z)) return AIR;
    return this.data[this.index(x, y, z)];
  }

  set(x, y, z, id) {
    if (this.inside(x, y, z)) this.data[this.index(x, y, z)] = id;
  }

  solidAt(x, y, z) {
    return this.get(x, y, z) !== AIR;
  }

  /** Highest solid voxel in a column, or -1 for open sky. */
  surfaceAt(x, z) {
    const ix = Math.floor(x);
    const iz = Math.floor(z);
    for (let y = this.sy - 1; y >= 0; y -= 1) if (this.get(ix, y, iz) !== AIR) return y;
    return -1;
  }

  /** Lowest solid voxel in a column (the underside of the shelf), or -1 for open sky. */
  undersideAt(x, z) {
    const ix = Math.floor(x);
    const iz = Math.floor(z);
    for (let y = 0; y < this.sy; y += 1) if (this.get(ix, y, iz) !== AIR) return y;
    return -1;
  }

  isleAt(x, z) {
    for (const isle of ISLES) {
      if (Math.hypot(x - isle.cx, z - isle.cz) < isle.r - 1) return isle;
    }
    return null;
  }

  generate() {
    this.data.fill(AIR);
    this.rifts.length = 0;
    this.waterfalls.length = 0;
    this.crystalSites.length = 0;
    // A restart rebuilds the sky, so the beacon must go dark with it.
    this.beacon.lit = false;

    for (const isle of ISLES) this.buildIsle(isle);

    for (const fall of WATERFALLS) {
      const y = this.surfaceAt(fall.x, fall.z);
      if (y > 0) this.waterfalls.push({ ...fall, y: y + 0.92 });
    }

    for (const isle of ISLES) {
      this.plantTrees(isle, false);
      this.plantTrees(isle, true);
    }

    this.placeCloudPuffs();
    this.buildBeacon();
    this.seedCrystalVeins();
    this.placeRifts();
    this.pickSpawn();
    this.beacon.beamY = this.surfaceAt(this.beacon.x, this.beacon.z) + 7;
    return this;
  }

  buildIsle(isle) {
    const rng = mulberry32(this.seed ^ (isle.cx * 7919 + isle.cz * 104729));
    for (let dz = -isle.r; dz <= isle.r; dz += 1) {
      for (let dx = -isle.r; dx <= isle.r; dx += 1) {
        const x = isle.cx + dx;
        const z = isle.cz + dz;
        const d = Math.hypot(dx, dz) / isle.r;
        if (d > 1) continue;
        // A wobbling coastline, so no isle is a perfect disc.
        const coast = noise2(x * 0.09, z * 0.09, this.seed + 3) * 0.16 + noise2(x * 0.21, z * 0.21, this.seed + 8) * 0.07;
        if (d > 0.94 - coast) continue;
        const edge = clamp(1 - d, 0, 1);
        const dome = Math.sqrt(edge) * 1.8;
        const hills = (fbm2(x * 0.055, z * 0.055, this.seed + 11, 4) - 0.5) * isle.topAmp * 2.4 * (0.3 + edge * 0.7);
        const top = Math.round(isle.top + dome + hills);
        // The underside is a rougher, broken mirror of the crown.
        const bump = (fbm2(x * 0.07 + 31, z * 0.07 - 17, this.seed + 29, 3) - 0.5) * 3.2 * (0.3 + edge);
        const bottom = Math.min(top - 3, Math.round(isle.bottom + bump + (edge > 0.9 ? -1 : 0)));
        for (let y = bottom; y <= top; y += 1) {
          const depthTop = top - y;
          const depthBottom = y - bottom;
          let block = SKYROCK;
          if (depthTop === 0) block = SUNMOSS;
          else if (depthTop < 3) block = LOAM;
          else if (depthBottom === 0) block = DUSKMOSS;
          else if (depthBottom < 3) block = LOAM;
          else {
            const c = noise3(x * 0.13, y * 0.12, z * 0.13, this.seed + 51);
            if (c > 0.72) block = CLOUDSTONE;
            else if (c < 0.09) block = SKYROCK;
          }
          this.set(x, y, z, block);
        }
      }
    }
    // A faint ridge of glowing crystals around the rim of the underside, for silhouette.
    for (let i = 0; i < 7; i += 1) {
      const a = rng() * Math.PI * 2;
      const rr = isle.r * (0.72 + rng() * 0.2);
      const x = Math.floor(isle.cx + Math.cos(a) * rr);
      const z = Math.floor(isle.cz + Math.sin(a) * rr);
      const y = this.undersideAt(x, z);
      if (y > 0) this.set(x, y + (rng() > 0.5 ? 0 : 1), z, CRYSTAL_VEIN);
    }
  }

  /**
   * Hanging emberwood on the crown (trunk up) or on the underside (trunk down), with a
   * clustered leaf canopy and a glowing berry cluster at the tip.
   */
  plantTrees(isle, underside) {
    const rng = mulberry32(this.seed ^ (isle.cx * 31 + isle.cz * 17 + 9001 + (underside ? 500 : 0)));
    const count = underside ? Math.max(2, Math.round(isle.trees * 0.75)) : isle.trees;
    const skin = underside ? DUSKMOSS : SUNMOSS;
    const dir = underside ? -1 : 1;
    for (let i = 0; i < count; i += 1) {
      const a = rng() * Math.PI * 2;
      const rr = Math.sqrt(rng()) * isle.r * 0.78;
      const x = Math.round(isle.cx + Math.cos(a) * rr);
      const z = Math.round(isle.cz + Math.sin(a) * rr);
      if (Math.hypot(x - this.beacon.x, z - this.beacon.z) < 8) continue;
      const surf = underside ? this.undersideAt(x, z) : this.surfaceAt(x, z);
      if (surf < 0 || this.get(x, surf, z) !== skin) continue;

      const height = 3 + Math.floor(rng() * 3);
      for (let h = 1; h <= height; h += 1) {
        const yy = surf + dir * h;
        if (this.get(x, yy, z) === AIR) this.set(x, yy, z, EMBERWOOD);
      }
      const topY = surf + dir * height;
      const radius = height > 4 ? 3 : 2;
      for (let dy = -1; dy <= 2; dy += 1) {
        for (let dx = -radius; dx <= radius; dx += 1) {
          for (let dz = -radius; dz <= radius; dz += 1) {
            if (dx * dx + dz * dz + dy * dy > radius * radius + 2) continue;
            if (dx === 0 && dz === 0 && dy < 2) continue;
            const px = x + dx;
            const py = topY + dir * dy;
            const pz = z + dz;
            if (!this.inside(px, py, pz) || this.get(px, py, pz) !== AIR) continue;
            this.set(px, py, pz, EMBERLEAVES);
          }
        }
      }
      // A cluster of glowing berries at the tip, brighter at dusk.
      const tipY = topY + dir * 2;
      if (this.get(x, tipY, z) === AIR) this.set(x, tipY, z, CRYSTAL_VEIN);
    }
  }

  placeCloudPuffs() {
    const rng = mulberry32(this.seed ^ 0x5eed);
    for (const puff of CLOUD_PUFFS) {
      for (let dy = -puff.r; dy <= puff.r; dy += 1) {
        for (let dz = -puff.r; dz <= puff.r; dz += 1) {
          for (let dx = -puff.r; dx <= puff.r; dx += 1) {
            const d = Math.hypot(dx, dz) / puff.r;
            const dyN = dy / (puff.r * 0.5);
            const wobble = noise3(dx * 0.2, dy * 0.3, dz * 0.2, this.seed + 71) * 0.32;
            if (d > 0.75 + wobble || Math.abs(dyN) > 0.9 + wobble * 0.4) continue;
            if (d > 0.55 && dyN < -0.2 && rng() > 0.5) continue;
            this.set(puff.cx + dx, puff.cy + dy, puff.cz + dz, CLOUDSTONE);
          }
        }
      }
    }
  }

  buildBeacon() {
    const bx = Math.floor(this.beacon.x);
    const bz = Math.floor(this.beacon.z);
    const ground = this.surfaceAt(bx, bz);
    if (ground < 0) return;

    // Level a sunstone plaza so the beacon has a stage: clear the air above, then cap the
    // column at the plaza height (one step down outside the inner ring).
    for (let dz = -7; dz <= 7; dz += 1) {
      for (let dx = -7; dx <= 7; dx += 1) {
        const d = Math.hypot(dx, dz);
        if (d > 7) continue;
        const x = bx + dx;
        const z = bz + dz;
        const top = this.surfaceAt(x, z);
        if (top < 0) continue;
        const plat = ground - (d > 4.4 ? 1 : 0);
        for (let y = top + 1; y <= ground + 6; y += 1) this.set(x, y, z, AIR);
        for (let y = Math.min(top, plat); y <= plat; y += 1) this.set(x, y, z, SKYROCK);
        this.set(x, plat, z, SUNSTONE);
        if (d >= 5.6 && d < 6.4) this.set(x, plat, z, MISTGLASS);
        else if (d >= 6.8 && (dx + dz) % 3 === 0) this.set(x, plat, z, SKYCRYSTAL);
      }
    }

    // Four pillars, each capped with a crystal, around an open socket.
    for (const [dx, dz] of [[-3, -3], [3, -3], [-3, 3], [3, 3]]) {
      for (let h = 1; h <= 5; h += 1) this.set(bx + dx, ground + h, bz + dz, h === 3 ? MISTGLASS : SUNSTONE);
      this.set(bx + dx, ground + 6, bz + dz, SKYCRYSTAL);
    }
    // The socket itself: three blocks wide, mistglass waist, crystal crown.
    for (let h = 1; h <= 5; h += 1) {
      this.set(bx - 1, ground + h, bz, SUNSTONE);
      this.set(bx, ground + h, bz, h === 3 ? MISTGLASS : SUNSTONE);
      this.set(bx + 1, ground + h, bz, SUNSTONE);
    }
    this.set(bx, ground + 6, bz, SKYCRYSTAL);
    this.set(bx, ground + 7, bz, SKYCRYSTAL);
    this.beacon = { ...this.beacon, x: bx + 0.5, y: ground, z: bz + 0.5, beamY: ground + 8 };
  }

  seedCrystalVeins() {
    const rng = mulberry32(this.seed ^ 0xc0ffee);
    for (const group of VEIN_GROUPS) {
      const { isle } = group;
      let placed = 0;
      let guard = 0;
      while (placed < group.count && guard < 400) {
        guard += 1;
        const a = rng() * Math.PI * 2;
        const rr = Math.sqrt(rng()) * isle.r * 0.8;
        const x = Math.round(isle.cx + Math.cos(a) * rr);
        const z = Math.round(isle.cz + Math.sin(a) * rr);
        const bottom = this.undersideAt(x, z);
        if (bottom < 0) continue;
        // Two thirds sit proud on the skin where they can be seen and reached; the rest are
        // a seam just inside, so mining one opens the next.
        const exposed = rng() > 0.42;
        const y = exposed ? bottom : bottom + 1 + Math.floor(rng() * 3);
        const here = this.get(x, y, z);
        if (here !== DUSKMOSS && here !== SKYROCK && here !== LOAM) continue;
        this.set(x, y, z, CRYSTAL_VEIN);
        this.crystalSites.push({ x: x + 0.5, y: y + 0.5, z: z + 0.5 });
        if (rng() > 0.62) {
          const nx = x + (rng() > 0.5 ? 1 : -1);
          if (this.get(nx, y, z) === SKYROCK || this.get(nx, y, z) === DUSKMOSS) {
            this.set(nx, y, z, CRYSTAL_VEIN);
            this.crystalSites.push({ x: nx + 0.5, y: y + 0.5, z: z + 0.5 });
          }
        }
        placed += 1;
      }
    }
  }

  /**
   * Standing rifts on the crowns and return rifts hanging under the shelves. A rift floats a
   * little clear of the surface it belongs to, and its cell is swept of any block that grew
   * there, so walking through it never means mining through it.
   */
  placeRifts() {
    const add = (x, z, up, label) => {
      const skin = up ? this.surfaceAt(x, z) : this.undersideAt(x, z);
      if (skin < 0) return;
      const y = up ? skin + 2.7 : skin - 2.7;
      const cy = Math.round(y);
      if (cy <= 1 || cy >= this.sy - 2) return;
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dz = -1; dz <= 1; dz += 1) {
          for (let dx = -1; dx <= 1; dx += 1) {
            const id = this.get(x + dx, cy + dy, z + dz);
            if (id === EMBERLEAVES || id === EMBERWOOD) this.set(x + dx, cy + dy, z + dz, AIR);
          }
        }
      }
      this.rifts.push({ x: x + 0.5, y, z: z + 0.5, label, phase: this.rifts.length * 1.7 });
    };
    // Standing rifts on the sunlit crowns.
    add(104, 90, true, 'Low Rift');
    add(56, 74, true, 'High Rift');
    add(112, 92, true, 'Ember Rift');
    add(90, 48, true, 'Drift Rift');
    add(36, 84, true, 'Crown Rift');
    // Return rifts hanging below the inverted shelves.
    add(96, 100, false, 'Under Rift');
    add(48, 88, false, 'Vault Rift');
    add(118, 58, false, 'Ember Under-Rift');
    add(90, 48, false, 'Drift Under-Rift');
    add(36, 84, false, 'Crown Under-Rift');
  }

  pickSpawn() {
    const x = Math.floor(this.beacon.x);
    for (let d = 8; d <= 14; d += 1) {
      const z = Math.floor(this.beacon.z) + d;
      const y = this.surfaceAt(x, z);
      if (y > 0 && this.get(x, y, z) === SUNMOSS) {
        this.spawn = { x: x + 0.5, y: y + 1.02, z: z + 0.5 };
        return;
      }
    }
    this.spawn = { x: x + 0.5, y: this.beacon.y + 1.02, z: this.beacon.z + 8.5 };
  }

  /** Break a block; returns the id that was removed (AIR when nothing broke). */
  dig(x, y, z) {
    const id = this.get(x, y, z);
    if (id === AIR) return AIR;
    this.set(x, y, z, AIR);
    return id;
  }

  place(x, y, z, id) {
    if (!this.inside(x, y, z)) return false;
    if (this.get(x, y, z) !== AIR) return false;
    this.set(x, y, z, id);
    return true;
  }

  /** True when a cell is still an unmined crystal vein. */
  hasVein(x, y, z) {
    return this.get(x, y, z) === CRYSTAL_VEIN;
  }

  /** How many vein blocks are still standing; the HUD hint and the tests both read it. */
  veinCount() {
    let count = 0;
    for (const site of this.crystalSites) {
      if (this.hasVein(Math.floor(site.x), Math.floor(site.y), Math.floor(site.z))) count += 1;
    }
    return count;
  }
}

export { ISLES };
