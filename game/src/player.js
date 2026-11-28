// The islander: a body that walks, jumps and falls through the voxel isles, and the camera
// that rides it. The one unusual thing is `gravUp`: the same body is pulled toward the sky
// after a rift, walks on a ceiling, and a full barrel roll sells the change when it happens.

import { FLIP_TIME, GRAVITY, JUMP_SPEED, MAX_FALL, PLAYER, SPRINT_SPEED, WALK_SPEED } from './config.js';
import { clamp } from './random.js';

// The face of a block the body is currently touching, in world units.
const SKIN = 0.002;

export class Player {
  constructor(world) {
    this.world = world;
    this.pos = { x: 0, y: 0, z: 0 };
    this.vel = { x: 0, y: 0, z: 0 };
    this.yaw = 0;
    this.pitch = 0;
    this.roll = 0;
    this.gravUp = false;
    this.onGround = false;
    this.sprinting = false;
    this.stepDist = 0;
    this.bob = 0;
    this.flipAnim = 0;
    this.airTime = 0;
    this.spawn();
  }

  /** Put the body back on the Hearth spawn, upright and still. */
  spawn() {
    const s = this.world.spawn;
    this.pos = { x: s.x - PLAYER.w / 2, y: s.y, z: s.z - PLAYER.w / 2 };
    this.vel = { x: 0, y: 0, z: 0 };
    this.yaw = 0;
    this.pitch = 0.02;
    this.roll = 0;
    this.gravUp = false;
    this.onGround = true;
    this.flipAnim = 0;
    this.airTime = 0;
    this.stepDist = 0;
  }

  /** Drop the body at a world position (feet first) and let gravity find the floor. */
  teleport(x, y, z) {
    this.pos.x = x - PLAYER.w / 2;
    this.pos.y = y;
    this.pos.z = z - PLAYER.w / 2;
    this.vel.x = 0;
    this.vel.y = 0;
    this.vel.z = 0;
    this.onGround = false;
  }

  /** Feet, centre and head in world space: what placement, collisions and staging all use. */
  head() {
    return this.pos.y + PLAYER.h;
  }

  eye() {
    const bob = this.onGround ? Math.sin(this.bob) * 0.045 : 0;
    return {
      x: this.pos.x + PLAYER.w / 2,
      y: (this.gravUp ? this.pos.y + PLAYER.h - PLAYER.eyeUp : this.pos.y + PLAYER.eyeDown) + bob,
      z: this.pos.z + PLAYER.w / 2,
    };
  }

  /**
   * Camera basis: forward, right and up. `up` is the true cross product of the other two —
   * it has to be orthogonal, or the projection shears and the horizon tilts — and the flip
   * roll is applied around the forward axis.
   */
  basis() {
    const cp = Math.cos(this.pitch);
    const sp = Math.sin(this.pitch);
    const sy = Math.sin(this.yaw);
    const cy = Math.cos(this.yaw);

    const fx = sy * cp;
    const fy = sp;
    const fz = -cy * cp;
    const rx = cy;
    const rz = sy;
    // right x forward
    const ux = -sy * sp;
    const uy = cp;
    const uz = cy * sp;

    const cr = Math.cos(this.roll);
    const sr = Math.sin(this.roll);
    return {
      forward: { x: fx, y: fy, z: fz },
      right: { x: rx * cr - ux * sr, y: -uy * sr, z: rz * cr - uz * sr },
      up: { x: ux * cr + rx * sr, y: uy * cr, z: uz * cr + rz * sr },
    };
  }

  collides(x, y, z) {
    const w = this.world;
    const x0 = Math.floor(x + SKIN);
    const x1 = Math.floor(x + PLAYER.w - SKIN);
    const y0 = Math.floor(y + SKIN);
    const y1 = Math.floor(y + PLAYER.h - SKIN);
    const z0 = Math.floor(z + SKIN);
    const z1 = Math.floor(z + PLAYER.w - SKIN);
    for (let yy = y0; yy <= y1; yy += 1) {
      for (let zz = z0; zz <= z1; zz += 1) {
        for (let xx = x0; xx <= x1; xx += 1) {
          if (w.solidAt(xx, yy, zz)) return true;
        }
      }
    }
    return false;
  }

  overlapsCell(x, y, z) {
    return (
      this.pos.x < x + 1 &&
      this.pos.x + PLAYER.w > x &&
      this.pos.y < y + 1 &&
      this.pos.y + PLAYER.h > y &&
      this.pos.z < z + 1 &&
      this.pos.z + PLAYER.w > z
    );
  }

  /** Advance one step; returns events the game turns into sounds and sparks. */
  update(dt, controls) {
    const events = { stepped: false, landed: false, jumped: false };
    const forward = (controls.forward ? 1 : 0) - (controls.back ? 1 : 0);
    const strafe = (controls.right ? 1 : 0) - (controls.left ? 1 : 0);
    const sy = Math.sin(this.yaw);
    const cy = Math.cos(this.yaw);
    // Camera-relative movement on the horizontal plane.
    let mx = sy * forward + cy * strafe;
    let mz = -cy * forward + sy * strafe;
    const mlen = Math.hypot(mx, mz);
    if (mlen > 0) {
      mx /= mlen;
      mz /= mlen;
    }
    this.sprinting = controls.sprint && forward > 0;
    const speed = this.sprinting ? SPRINT_SPEED : WALK_SPEED;
    const accel = this.onGround ? 16 : 6;
    this.vel.x += (mx * speed - this.vel.x) * Math.min(1, accel * dt);
    this.vel.z += (mz * speed - this.vel.z) * Math.min(1, accel * dt);

    // Jumping is always away from the surface under the feet, whichever way is down.
    if (controls.jump && this.onGround) {
      this.vel.y = (this.gravUp ? -1 : 1) * JUMP_SPEED;
      this.onGround = false;
      events.jumped = true;
    }

    const g = this.gravUp ? GRAVITY : -GRAVITY;
    this.vel.y = clamp(this.vel.y + g * dt, -MAX_FALL, MAX_FALL);

    // Horizontal, one axis at a time, so sliding along a wall keeps its speed.
    const nx = this.pos.x + this.vel.x * dt;
    if (!this.collides(nx, this.pos.y, this.pos.z)) this.pos.x = nx;
    else this.vel.x = 0;
    const nz = this.pos.z + this.vel.z * dt;
    if (!this.collides(this.pos.x, this.pos.y, nz)) this.pos.z = nz;
    else this.vel.z = 0;

    // Vertical: land on the surface the body was moving into, feet or head first.
    const ny = this.pos.y + this.vel.y * dt;
    if (!this.collides(this.pos.x, ny, this.pos.z)) {
      this.pos.y = ny;
      this.onGround = false;
      this.airTime += dt;
    } else {
      const movingDown = this.vel.y < 0;
      const snap = movingDown
        ? Math.floor(ny) + 1
        : Math.floor(ny + PLAYER.h) - PLAYER.h - SKIN;
      if (!this.collides(this.pos.x, snap, this.pos.z)) this.pos.y = snap;
      // Feet rest only on the surface opposite to gravity; the other one is a head bump.
      if (movingDown !== this.gravUp) {
        this.onGround = true;
        if (this.airTime > 0.22) events.landed = true;
        this.airTime = 0;
      }
      this.vel.y = 0;
    }

    // A block was placed inside us: step out of it along whichever way is up.
    if (this.collides(this.pos.x, this.pos.y, this.pos.z)) {
      const out = this.gravUp ? -0.25 : 0.25;
      for (let i = 0; i < 4 && this.collides(this.pos.x, this.pos.y, this.pos.z); i += 1) this.pos.y += out;
    }

    const speed2 = Math.hypot(this.vel.x, this.vel.z);
    if (this.onGround && speed2 > 0.6) {
      this.stepDist += speed2 * dt;
      this.bob += dt * speed2 * 1.7;
      if (this.stepDist > 2.1) {
        this.stepDist = 0;
        events.stepped = true;
      }
    } else if (this.onGround) {
      this.bob += dt * 0.6;
    }

    if (this.flipAnim > 0) {
      this.flipAnim = Math.max(0, this.flipAnim - dt);
      const t = 1 - this.flipAnim / FLIP_TIME;
      const eased = t * t * (3 - 2 * t);
      this.roll = this.flipAnim === 0 ? 0 : eased * Math.PI * 2;
    }
    return events;
  }

  /** Turn gravity over: the body loses its footing and the camera rolls a full turn. */
  flip() {
    this.gravUp = !this.gravUp;
    this.vel.y = 0;
    this.onGround = false;
    this.flipAnim = FLIP_TIME;
    this.airTime = 0;
    this.roll = 0;
  }
}
