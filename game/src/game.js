// The rules of Skyfall Isles: one seeded sky, one islander, eight sky-crystals and the
// beacon. Walking into a teal rift turns gravity over, so the same islands can be mined
// and built on from beneath. Falling out of the world ends the run.

import {
  AIR,
  BLOCKS,
  CRYSTAL_VEIN,
  DAY_LENGTH,
  FLIP_COOLDOWN,
  GOAL_CRYSTALS,
  HOTBAR,
  MINE_COOLDOWN,
  PLACE_COOLDOWN,
  PLAYER,
  REACH,
  RIFT_REACH,
  SKYCRYSTAL,
  START_INVENTORY,
  VOID_CEILING,
  VOID_FLOOR,
  VOID_WARN_HIGH,
  VOID_WARN_LOW,
} from './config.js';
import { Player } from './player.js';
import { Sky } from './world.js';
import { formatTime } from './hud.js';
import { clamp } from './random.js';

const BEST_KEY = 'skyfall-isles-best';
const MODE_TITLE = 'title';
const MODE_PLAY = 'play';
const MODE_PAUSED = 'paused';
const MODE_WON = 'won';
const MODE_LOST = 'lost';

/** #rrggbb to 0..1 floats, for particle tints. */
function rgbOf(hex) {
  return [parseInt(hex.slice(1, 3), 16) / 255, parseInt(hex.slice(3, 5), 16) / 255, parseInt(hex.slice(5, 7), 16) / 255];
}

export class Game {
  constructor({ world, renderer, audio, hud, input, seed }) {
    this.world = world ?? new Sky(seed);
    this.renderer = renderer;
    this.audio = audio;
    this.hud = hud;
    this.input = input;
    this.mode = MODE_TITLE;
    this.player = new Player(this.world);
    this.particles = [];
    this.crystals = 0;
    this.carried = { ...START_INVENTORY };
    this.slot = 0;
    this.stats = { mined: 0, placed: 0, flips: 0, time: 0 };
    this.dayPhase = 0.405;
    this.time = 0;
    this.target = null;
    this.mineCooldown = 0;
    this.placeCooldown = 0;
    this.flipCooldown = 0;
    this.riftInside = new Map();
    this.beaconLit = false;
    this.winTimer = 0;
    this.best = this.readBest();
    this.voidWarned = false;
    this.staged = null;
    this.stageSpark = 0;
    this.hud.setBest(this.best);
  }

  readBest() {
    try {
      return Number.parseInt(window.localStorage.getItem(BEST_KEY) ?? '0', 10) || 0;
    } catch {
      return 0;
    }
  }

  saveBest(seconds) {
    if (!this.best || seconds < this.best) {
      this.best = Math.floor(seconds);
      try {
        window.localStorage.setItem(BEST_KEY, String(this.best));
      } catch {
        // Private mode: the record just lasts the visit.
      }
      this.hud.setBest(this.best);
    }
  }

  reset() {
    this.world.generate();
    this.player.spawn();
    this.crystals = 0;
    this.carried = { ...START_INVENTORY };
    this.slot = 0;
    this.stats = { mined: 0, placed: 0, flips: 0, time: 0 };
    this.particles = [];
    this.target = null;
    this.beaconLit = false;
    this.winTimer = 0;
    this.dayPhase = 0.405;
    this.time = 0;
    this.voidWarned = false;
    this.flipCooldown = 0;
    this.mineCooldown = 0;
    this.placeCooldown = 0;
    this.riftInside.clear();
    this.hud.hideEnd();
    this.hud.setCrystals(0);
    this.hud.setGravity(false);
    this.hud.setBest(this.best);
    this.renderer.buildAll(this.world);
  }

  startPlay() {
    this.mode = MODE_PLAY;
    this.hud.showTitle(false);
    this.hud.showPause(false);
    this.hud.hideEnd();
    this.hud.show(true);
    this.input.enabled = true;
    this.audio.ensure();
    this.input.requestLock();
  }

  resume() {
    if (this.mode !== MODE_PAUSED) return;
    this.mode = MODE_PLAY;
    this.hud.showPause(false);
    this.input.enabled = true;
    this.audio.resume();
    this.input.requestLock();
  }

  pause() {
    if (this.mode !== MODE_PLAY || this.staged) return;
    this.mode = MODE_PAUSED;
    this.hud.showPause(true);
    this.audio.suspend();
  }

  restart() {
    this.reset();
    this.startPlay();
  }

  /** The one loop: look, walk, mine or build, breathe, check the sky. */
  update(dt) {
    this.time += dt;
    this.mineCooldown = Math.max(0, this.mineCooldown - dt);
    this.placeCooldown = Math.max(0, this.placeCooldown - dt);
    this.flipCooldown = Math.max(0, this.flipCooldown - dt);
    this.updateParticles(dt);

    if (this.mode === MODE_TITLE) {
      this.dayPhase = 0.43;
      this.titleCamera();
      return;
    }

    const look = this.input.takeLook();
    if (look.dx || look.dy) {
      const scale = 0.0022;
      this.player.yaw += look.dx * scale;
      this.player.pitch = clamp(this.player.pitch - look.dy * scale, -1.52, 1.52);
    }

    if (this.mode !== MODE_PLAY) return;

    this.stats.time += dt;
    this.dayPhase = (this.dayPhase + dt / DAY_LENGTH) % 1;
    const controls = this.input.movement();
    const slot = this.input.takeSlot();
    if (slot >= 0) this.slot = slot;

    const events = this.player.update(dt, controls);
    if (events.jumped) this.audio.jump();
    if (events.landed) {
      this.audio.land();
      const p = this.player.pos;
      this.burst(p.x + PLAYER.w / 2, p.y + 0.2, p.z + PLAYER.w / 2, 6, [0.85, 0.8, 0.7], false, 0.9);
    }
    if (events.stepped) this.audio.step(this.player.gravUp);

    this.checkRifts();
    this.updateTarget();

    if (this.input.mouseLeft && this.mineCooldown <= 0) {
      this.mine();
      this.mineCooldown = MINE_COOLDOWN;
    }
    if (this.input.mouseRight && this.placeCooldown <= 0) {
      this.build();
      this.placeCooldown = PLACE_COOLDOWN;
    }

    if (this.winTimer > 0) {
      this.winTimer -= dt;
      if (this.winTimer <= 0) this.finishWin();
    }

    const p = this.player.pos;
    this.checkVoid(p.y);

    this.hud.setGravity(this.player.gravUp);
    this.hud.setCoords(p.x, p.y, p.z);
    this.hud.setCrystals(this.crystals);
    this.hud.setHotbar(this.slot, this.carried);
    this.hud.setRift(this.nearestRift(), this.player.yaw);
  }

  /**
   * A staged screenshot has a tripod for a player: the light, the motes and the chips keep
   * moving, but the body and the camera stay exactly where the scene put them.
   */
  tickAmbience(dt) {
    this.time += dt;
    this.updateParticles(dt);
    if (this.staged === 'mine' && this.target) {
      this.stageSpark -= dt;
      if (this.stageSpark <= 0) {
        this.stageSpark = 0.5;
        const t = this.target;
        this.burst(t.x + 0.5, t.y + 0.5, t.z + 0.5, 9, [0.4, 1, 0.94], true, 1.5);
        this.burst(t.x + 0.5, t.y + 0.2, t.z + 0.5, 5, [0.83, 0.75, 0.6], false, 1.1);
        this.audio.dig('Skycrystal Vein');
      }
    }
    this.hud.setRift(this.nearestRift(), this.player.yaw);
  }

  /** The two shoulders of the void: a warning, then the fall that ends the run. */
  checkVoid(y) {
    const fallingUp = this.player.gravUp;
    if (!this.voidWarned && ((fallingUp && y > VOID_WARN_HIGH) || (!fallingUp && y < VOID_WARN_LOW))) {
      this.voidWarned = true;
      this.hud.toast(fallingUp ? 'The sky ceiling thins — turn back' : 'The void yawns below', true);
    }
    if (y < VOID_FLOOR || y > VOID_CEILING) this.lose();
  }

  titleCamera() {
    const p = this.player;
    const base = this.world.spawn;
    p.pos.x = base.x - 0.3;
    p.pos.y = base.y;
    p.pos.z = base.z + 2.2;
    p.gravUp = false;
    p.roll = 0;
    p.yaw = -0.12 + Math.sin(this.time * 0.06) * 0.14;
    p.pitch = 0.06 + Math.sin(this.time * 0.09) * 0.02;
    p.bob = 0;
  }

  nearestRift() {
    let best = null;
    for (const rift of this.world.rifts) {
      const dx = rift.x - this.player.pos.x;
      const dy = rift.y - (this.player.pos.y + 1);
      const dz = rift.z - this.player.pos.z;
      const dist = Math.hypot(dx, dy, dz);
      if (!best || dist < best.dist) best = { ...rift, dx, dz, dist };
    }
    return best;
  }

  /** Crossing into a rift's reach flips gravity once, then again only after leaving it. */
  checkRifts() {
    const p = this.player;
    for (let i = 0; i < this.world.rifts.length; i += 1) {
      const rift = this.world.rifts[i];
      const dx = rift.x - (p.pos.x + PLAYER.w / 2);
      const dy = rift.y - (p.pos.y + PLAYER.h / 2);
      const dz = rift.z - (p.pos.z + PLAYER.w / 2);
      const inside = Math.hypot(dx, dy, dz) < RIFT_REACH;
      if (!inside) {
        this.riftInside.set(i, false);
        continue;
      }
      if (this.riftInside.get(i) || this.flipCooldown > 0) continue;
      this.riftInside.set(i, true);
      this.flip();
    }
  }

  flip() {
    this.player.flip();
    this.flipCooldown = FLIP_COOLDOWN;
    this.stats.flips += 1;
    this.audio.flip();
    this.hud.flipFlash();
    this.hud.toast(this.player.gravUp ? 'Gravity turns over — fall upward' : 'Gravity rights itself — fall home', true);
    this.voidWarned = false;
    const p = this.player.pos;
    for (let i = 0; i < 26; i += 1) {
      const a = Math.random() * Math.PI * 2;
      const s = Math.random() * 2.4;
      this.particles.push({
        x: p.x + 0.3 + Math.cos(a) * s,
        y: p.y + 0.9 + (Math.random() - 0.5) * 1.4,
        z: p.z + 0.3 + Math.sin(a) * s,
        vx: Math.cos(a) * (0.4 + Math.random()),
        vy: (Math.random() - 0.5) * 1.4,
        vz: Math.sin(a) * (0.4 + Math.random()),
        life: 0.7 + Math.random() * 0.9,
        maxLife: 1.6,
        size: 0.06 + Math.random() * 0.1,
        color: [0.5, 1.0, 0.92],
        spark: true,
        gravity: 0,
      });
    }
    this.trimParticles();
  }

  updateTarget() {
    const eye = this.player.eye();
    const fwd = this.player.basis().forward;
    const hit = this.raycast(eye, fwd, REACH);
    this.target = hit ? { ...hit } : null;
  }

  /**
   * Amanatides–Woo voxel walk: step to the nearest cell boundary on each axis until a solid
   * voxel is hit or the hand runs out of reach. The returned normal is the face we entered.
   */
  raycast(origin, dir, maxDist) {
    let x = Math.floor(origin.x);
    let y = Math.floor(origin.y);
    let z = Math.floor(origin.z);
    const stepX = Math.sign(dir.x);
    const stepY = Math.sign(dir.y);
    const stepZ = Math.sign(dir.z);
    const invX = dir.x !== 0 ? Math.abs(1 / dir.x) : Infinity;
    const invY = dir.y !== 0 ? Math.abs(1 / dir.y) : Infinity;
    const invZ = dir.z !== 0 ? Math.abs(1 / dir.z) : Infinity;
    let tMaxX = dir.x > 0 ? (x + 1 - origin.x) * invX : dir.x < 0 ? (origin.x - x) * invX : Infinity;
    let tMaxY = dir.y > 0 ? (y + 1 - origin.y) * invY : dir.y < 0 ? (origin.y - y) * invY : Infinity;
    let tMaxZ = dir.z > 0 ? (z + 1 - origin.z) * invZ : dir.z < 0 ? (origin.z - z) * invZ : Infinity;
    let nx = 0;
    let ny = 0;
    let nz = 0;
    for (let guard = 0; guard < 128; guard += 1) {
      if (this.world.solidAt(x, y, z)) return { x, y, z, nx, ny, nz };
      if (tMaxX < tMaxY && tMaxX < tMaxZ) {
        if (tMaxX > maxDist) break;
        x += stepX;
        nx = -stepX;
        ny = 0;
        nz = 0;
        tMaxX += invX;
      } else if (tMaxY < tMaxZ) {
        if (tMaxY > maxDist) break;
        y += stepY;
        nx = 0;
        ny = -stepY;
        nz = 0;
        tMaxY += invY;
      } else {
        if (tMaxZ > maxDist) break;
        z += stepZ;
        nx = 0;
        ny = 0;
        nz = -stepZ;
        tMaxZ += invZ;
      }
    }
    return null;
  }

  mine() {
    const t = this.target;
    if (!t) return;
    const id = this.world.get(t.x, t.y, t.z);
    if (id === AIR) return;
    if (!this.world.dig(t.x, t.y, t.z)) return;
    this.renderer.markDirty(this.world, t.x, t.y, t.z);
    this.stats.mined += 1;
    this.audio.dig(BLOCKS[id].name);
    this.burst(t.x + 0.5, t.y + 0.5, t.z + 0.5, 14, rgbOf(BLOCKS[id].color), id === CRYSTAL_VEIN, 1.6);
    if (id === CRYSTAL_VEIN) {
      this.crystals += 1;
      this.carried[SKYCRYSTAL] = (this.carried[SKYCRYSTAL] ?? 0) + 1;
      this.audio.crystal();
      this.hud.setCrystals(this.crystals);
      this.hud.toast(this.crystals >= GOAL_CRYSTALS ? 'The eighth crystal hums — light the beacon!' : `Sky-crystal ${this.crystals} of ${GOAL_CRYSTALS}`, true);
      if (this.crystals >= GOAL_CRYSTALS && !this.beaconLit) this.lightBeacon();
    } else {
      this.carried[id] = (this.carried[id] ?? 0) + 1;
    }
  }

  build() {
    const t = this.target;
    if (!t) return;
    const id = HOTBAR[this.slot];
    if ((this.carried[id] ?? 0) <= 0) {
      this.hud.toast(`No ${BLOCKS[id].name.toLowerCase()} left to place`, false);
      return;
    }
    const x = t.x + t.nx;
    const y = t.y + t.ny;
    const z = t.z + t.nz;
    if (!this.world.inside(x, y, z)) return;
    if (this.player.overlapsCell(x, y, z)) return;
    if (!this.world.place(x, y, z, id)) return;
    this.carried[id] -= 1;
    this.stats.placed += 1;
    this.renderer.markDirty(this.world, x, y, z);
    this.audio.place();
    this.burst(x + 0.5, y + 0.5, z + 0.5, 5, rgbOf(BLOCKS[id].color), false, 0.8);
  }

  burst(x, y, z, count, color, spark, power) {
    for (let i = 0; i < count; i += 1) {
      this.particles.push({
        x: x + (Math.random() - 0.5) * 0.7,
        y: y + (Math.random() - 0.5) * 0.7,
        z: z + (Math.random() - 0.5) * 0.7,
        vx: (Math.random() - 0.5) * power * 2.2,
        vy: (Math.random() - 0.5) * power * 2.2,
        vz: (Math.random() - 0.5) * power * 2.2,
        life: 0.55 + Math.random() * 0.75,
        maxLife: 1.3,
        size: spark ? 0.09 + Math.random() * 0.1 : 0.05 + Math.random() * 0.07,
        color: spark ? [0.55, 1, 0.94] : color,
        spark,
        gravity: spark ? 0 : 8,
      });
    }
    this.trimParticles();
  }

  trimParticles() {
    if (this.particles.length > 420) this.particles.splice(0, this.particles.length - 420);
  }

  updateParticles(dt) {
    const g = this.player.gravUp ? 10 : -10;
    for (let i = this.particles.length - 1; i >= 0; i -= 1) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      p.vy += g * (p.gravity ? 1 : 0.15) * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.vx *= 0.985;
      p.vz *= 0.985;
    }
  }

  lightBeacon() {
    this.beaconLit = true;
    this.world.beacon.lit = true;
    this.winTimer = 3.2;
    this.audio.beacon();
    this.hud.toast('THE SKY BEACON BURNS', true);
    for (let i = 0; i < 60; i += 1) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.random() * 5;
      this.particles.push({
        x: this.world.beacon.x + Math.cos(a) * r,
        y: this.world.beacon.beamY + Math.random() * 8,
        z: this.world.beacon.z + Math.sin(a) * r,
        vx: Math.cos(a) * 0.4,
        vy: 1 + Math.random() * 2.4,
        vz: Math.sin(a) * 0.4,
        life: 1.4 + Math.random() * 1.4,
        maxLife: 2.8,
        size: 0.08 + Math.random() * 0.14,
        color: [1, 0.88, 0.55],
        spark: true,
        gravity: -1.2,
      });
    }
    this.trimParticles();
  }

  finishWin() {
    this.mode = MODE_WON;
    this.hud.show(false);
    this.saveBest(this.stats.time);
    this.hud.showWin(this.statsLine('The beacon throws its light across the isles.'));
    this.input.releaseLock();
  }

  lose() {
    if (this.mode !== MODE_PLAY) return;
    this.mode = MODE_LOST;
    this.hud.show(false);
    this.audio.fail();
    this.hud.showLose(this.statsLine(this.player.gravUp ? 'You fell up and kept going, past the last island.' : 'You slipped off the rim and the void took you.'));
    this.input.releaseLock();
  }

  statsLine(flavour) {
    return `${flavour}<br><br><b>${this.crystals} / ${GOAL_CRYSTALS}</b> sky-crystals &middot; <b>${formatTime(this.stats.time)}</b><br>${this.stats.mined} blocks broken &middot; ${this.stats.placed} placed &middot; ${this.stats.flips} gravity flips`;
  }

  keepExploring() {
    this.mode = MODE_PLAY;
    this.hud.hideEnd();
    this.hud.show(true);
    this.input.requestLock();
  }

  // ---------------------------------------------------------------------------------------
  // Screenshot scenes: real renderer, real world, camera placed like a tripod.
  // ---------------------------------------------------------------------------------------

  stage(name) {
    this.staged = name;
    this.hud.show(true);
    this.hud.showTitle(false);
    this.hud.showPause(false);
    this.hud.hideEnd();
    this.mode = MODE_PLAY;
    this.time = 12.5;
    this.dayPhase = name === 'beacon' ? 0.468 : 0.412;
    this.resetToScene(name);
    this.hud.setGravity(this.player.gravUp);
    this.hud.setCrystals(this.crystals);
    this.hud.setHotbar(this.slot, this.carried);
    this.hud.setCoords(this.player.pos.x, this.player.pos.y, this.player.pos.z);
    this.hud.setRift(this.nearestRift(), this.player.yaw);
  }

  resetToScene(name) {
    const w = this.world;
    const p = this.player;
    if (name === 'title') {
      this.mode = MODE_TITLE;
      this.hud.show(false);
      this.hud.showTitle(true);
      this.titleCamera();
      return;
    }

    if (name === 'underside') {
      // Standing on the Vault's ceiling, looking up at the veins in its underside.
      const site = this.pickVein(100, 112);
      p.teleport(site.x + 3.6, 0, site.z + 3.2);
      p.gravUp = true;
      p.roll = 0;
      p.pos.y = this.restOnCeiling(p.pos.x, p.pos.z);
      p.yaw = Math.atan2(site.x - (p.pos.x + PLAYER.w / 2), -(site.z - (p.pos.z + PLAYER.w / 2)));
      p.pitch = 0.5;
      p.onGround = true;
      this.crystals = 3;
      this.carried[SKYCRYSTAL] = 3;
      this.target = { x: Math.floor(site.x), y: site.y - 1, z: Math.floor(site.z), nx: 0, ny: -1, nz: 0 };
      this.buildLedge(p);
      return;
    }

    if (name === 'mine') {
      const site = this.pickVein(70, 80);
      p.teleport(site.x - 2.4, 0, site.z + 2.8);
      p.gravUp = true;
      p.roll = 0;
      p.pos.y = this.restOnCeiling(p.pos.x, p.pos.z);
      p.onGround = true;
      const eye = p.eye();
      const dx = site.x - eye.x;
      const dy = site.y - eye.y;
      const dz = site.z - eye.z;
      p.yaw = Math.atan2(dx, -dz);
      p.pitch = clamp(Math.atan2(dy, Math.hypot(dx, dz)), -1.35, 1.35);
      this.crystals = 5;
      this.carried[SKYCRYSTAL] = 5;
      this.slot = 5;
      this.buildLedge(p);
      this.target = { x: Math.floor(site.x), y: Math.floor(site.y), z: Math.floor(site.z), nx: 0, ny: -1, nz: 0 };
      this.stageSpark = 0;
      return;
    }

    if (name === 'beacon') {
      const b = w.beacon;
      p.teleport(b.x + 1.5, 0, b.z + 12);
      p.gravUp = false;
      p.roll = 0;
      p.pos.y = this.restOnFloor(p.pos.x, p.pos.z);
      p.yaw = Math.atan2(b.x - (p.pos.x + PLAYER.w / 2), -(b.z - (p.pos.z + PLAYER.w / 2)));
      p.pitch = 0.34;
      p.onGround = true;
      this.crystals = GOAL_CRYSTALS;
      this.carried[SKYCRYSTAL] = 6;
      this.beaconLit = true;
      this.world.beacon.lit = true;
      this.winTimer = 0;
      this.hud.setCrystals(GOAL_CRYSTALS);
      return;
    }

    // Default: the Hearth vista. Stand on the north-east shoulder of the home isle and look
    // south-west, so the beacon sits in the middle of the frame and the sunset burns behind
    // it. (Too far out and the camera ends up on the Drift shelf, above the cloud deck.)
    const b = w.beacon;
    p.teleport(b.x + 24, 0, b.z - 34);
    p.gravUp = false;
    p.roll = 0;
    p.pos.y = this.restOnFloor(p.pos.x, p.pos.z);
    p.onGround = true;
    p.yaw = Math.atan2(b.x - (p.pos.x + PLAYER.w / 2), -(b.z - (p.pos.z + PLAYER.w / 2)));
    p.pitch = 0.05;
  }

  /**
   * Drop the body onto the highest solid voxel under (x, z). If that column is empty the
   * search spirals outward, so a staged camera always has ground under it.
   */
  restOnFloor(x, z) {
    for (let ring = 0; ring < 12; ring += 1) {
      for (let a = 0; a < (ring === 0 ? 1 : 8); a += 1) {
        const ang = (a / 8) * Math.PI * 2;
        const cx = x + Math.cos(ang) * ring;
        const cz = z + Math.sin(ang) * ring;
        const top = this.world.surfaceAt(Math.floor(cx), Math.floor(cz));
        if (top < 0) continue;
        const feet = top + 1.02;
        if (!this.player.collides(cx, feet, cz)) {
          this.player.pos.x = cx;
          this.player.pos.z = cz;
          return feet;
        }
      }
    }
    return this.world.spawn.y;
  }

  /** The same, hanging under the lowest solid voxel: feet just clear of the ceiling. */
  restOnCeiling(x, z) {
    for (let ring = 0; ring < 12; ring += 1) {
      for (let a = 0; a < (ring === 0 ? 1 : 8); a += 1) {
        const ang = (a / 8) * Math.PI * 2;
        const cx = x + Math.cos(ang) * ring;
        const cz = z + Math.sin(ang) * ring;
        const bottom = this.world.undersideAt(Math.floor(cx), Math.floor(cz));
        if (bottom < 0) continue;
        const feet = bottom - PLAYER.h - 0.02;
        if (!this.player.collides(cx, feet, cz)) {
          this.player.pos.x = cx;
          this.player.pos.z = cz;
          return feet;
        }
      }
    }
    return this.world.spawn.y;
  }

  pickVein(lowY, highY) {
    const w = this.world;
    const all = w.crystalSites.filter((s) => s.y > lowY && s.y < highY);
    const exposed = all.filter((s) => Math.abs(w.undersideAt(Math.floor(s.x), Math.floor(s.z)) - Math.floor(s.y)) < 0.6);
    const sites = exposed.length ? exposed : all;
    if (!sites.length) return { x: 64, y: (lowY + highY) / 2, z: 76 };
    const home = w.spawn;
    sites.sort((a, b) => Math.hypot(a.x - home.x, a.z - home.z) - Math.hypot(b.x - home.x, b.z - home.z));
    return sites[0];
  }

  /** A short sky-bridge the staged player built under the ceiling, for the photographs. */
  buildLedge(player) {
    const w = this.world;
    const x0 = Math.floor(player.pos.x + PLAYER.w / 2);
    const z0 = Math.floor(player.pos.z + PLAYER.w / 2);
    const y = this.world.undersideAt(x0, z0) - 3;
    for (let i = 0; i < 6; i += 1) {
      for (let j = 0; j < 2; j += 1) {
        const x = x0 + 2 + i;
        const z = z0 + 1 + j;
        if (w.get(x, y, z) === AIR) {
          w.set(x, y, z, i === 5 ? 4 : 8);
          this.renderer.markDirty(w, x, y, z);
        }
        if (i === 5 && j === 0) {
          w.set(x, y - 1, z, 9);
          this.renderer.markDirty(w, x, y - 1, z);
        }
      }
    }
    this.stats.placed = 12;
    this.stats.mined = 9;
  }
}

export { MODE_LOST, MODE_PAUSED, MODE_PLAY, MODE_TITLE, MODE_WON, BEST_KEY };
