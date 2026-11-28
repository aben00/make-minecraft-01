// Turns voxels into triangles: one mesh per 16 x 16 x 16 chunk, faces that touch sky only,
// with baked corner occlusion and a per-face shade so the isles read in three dimensions.
//
// A vertex is ten floats: position.xyz, uv.xy, light, glow, normal.xyz. Light is the baked
// ambient-occlusion shade; glow is the block's own emission, which the terrain shader adds
// on top so crystal veins burn at dusk and the sunset does not flatten them.

import { AIR, ATLAS_COLS, BLOCKS, CHUNK, TILE_PX } from './config.js';

const ATLAS_SIZE = ATLAS_COLS * TILE_PX;
// Half a pixel of inset, so neighbouring tiles never bleed into a mip level.
const INSET = 0.5 / ATLAS_SIZE;

const FACES = [
  { n: [1, 0, 0], u: [0, 0, -1], v: [0, 1, 0], tile: 1, shade: 0.84 },
  { n: [-1, 0, 0], u: [0, 0, 1], v: [0, 1, 0], tile: 1, shade: 0.84 },
  { n: [0, 1, 0], u: [1, 0, 0], v: [0, 0, -1], tile: 0, shade: 1.0 },
  { n: [0, -1, 0], u: [1, 0, 0], v: [0, 0, 1], tile: 2, shade: 0.58 },
  { n: [0, 0, 1], u: [1, 0, 0], v: [0, 1, 0], tile: 1, shade: 0.72 },
  { n: [0, 0, -1], u: [-1, 0, 0], v: [0, 1, 0], tile: 1, shade: 0.72 },
];

const CORNERS = [
  [-1, -1],
  [1, -1],
  [1, 1],
  [-1, 1],
];

export function chunkKey(cx, cy, cz) {
  return `${cx},${cy},${cz}`;
}

/**
 * Mesh one chunk. Returns null when the chunk holds no exposed face, else typed arrays for
 * a packed vertex buffer.
 */
export function meshChunk(world, cx, cy, cz) {
  const verts = [];
  const idx = [];
  let faceCount = 0;
  const x0 = cx * CHUNK;
  const y0 = cy * CHUNK;
  const z0 = cz * CHUNK;
  const x1 = Math.min(x0 + CHUNK, world.sx);
  const y1 = Math.min(y0 + CHUNK, world.sy);
  const z1 = Math.min(z0 + CHUNK, world.sz);
  if (x1 <= 0 || y1 <= 0 || z1 <= 0) return null;

  for (let y = y0; y < y1; y += 1) {
    for (let z = z0; z < z1; z += 1) {
      for (let x = x0; x < x1; x += 1) {
        const id = world.get(x, y, z);
        if (id === AIR) continue;
        const def = BLOCKS[id];
        if (!def || !def.solid) continue;

        for (let f = 0; f < FACES.length; f += 1) {
          const face = FACES[f];
          const nx = x + face.n[0];
          const ny = y + face.n[1];
          const nz = z + face.n[2];
          // Only faces that touch open sky are drawn: the isles are hollow shells.
          if (world.get(nx, ny, nz) !== AIR) continue;

          const tile = def.tiles[face.tile];
          const col = tile % ATLAS_COLS;
          const row = Math.floor(tile / ATLAS_COLS);
          const u0 = (col * TILE_PX) / ATLAS_SIZE + INSET;
          const v0 = (row * TILE_PX) / ATLAS_SIZE + INSET;
          const u1 = ((col + 1) * TILE_PX) / ATLAS_SIZE - INSET;
          const v1 = ((row + 1) * TILE_PX) / ATLAS_SIZE - INSET;
          // Side faces run v upward in the world, but the atlas is painted top-down, so the
          // texture is sampled flipped. Without this the moss fringe hangs off the bottom of
          // every sunlit block instead of its crown.
          const isSide = face.n[1] === 0;
          const base = verts.length / 10;

          for (let c = 0; c < 4; c += 1) {
            const [su, sv] = CORNERS[c];
            const px = x + 0.5 + face.n[0] * 0.5 + face.u[0] * su * 0.5 + face.v[0] * sv * 0.5;
            const py = y + 0.5 + face.n[1] * 0.5 + face.u[1] * su * 0.5 + face.v[1] * sv * 0.5;
            const pz = z + 0.5 + face.n[2] * 0.5 + face.u[2] * su * 0.5 + face.v[2] * sv * 0.5;

            // Corner occlusion from the three blocks hugging this corner of the open cell.
            const ax = nx + face.u[0] * su;
            const ay = ny + face.u[1] * su;
            const az = nz + face.u[2] * su;
            const bx = nx + face.v[0] * sv;
            const by = ny + face.v[1] * sv;
            const bz = nz + face.v[2] * sv;
            const side1 = world.get(ax, ay, az) !== AIR ? 1 : 0;
            const side2 = world.get(bx, by, bz) !== AIR ? 1 : 0;
            const corner = world.get(ax + bx - nx, ay + by - ny, az + bz - nz) !== AIR ? 1 : 0;
            const ao = side1 && side2 ? 0 : 3 - side1 - side2 - corner;
            const light = face.shade * (0.62 + ao * 0.126);

            const uvx = (su + 1) * 0.5;
            const uvy = isSide ? 1 - (sv + 1) * 0.5 : (sv + 1) * 0.5;

            verts.push(
              px, py, pz,
              u0 + (u1 - u0) * uvx,
              v0 + (v1 - v0) * uvy,
              light,
              def.glow,
              face.n[0], face.n[1], face.n[2],
            );
          }
          idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
          faceCount += 1;
        }
      }
    }
  }

  if (faceCount === 0) return null;
  return { vertices: new Float32Array(verts), indices: new Uint32Array(idx), faceCount };
}

/** Every chunk coordinate that holds terrain, found by scanning the volume once. */
export function listChunks(world) {
  const found = [];
  const cxCount = Math.ceil(world.sx / CHUNK);
  const cyCount = Math.ceil(world.sy / CHUNK);
  const czCount = Math.ceil(world.sz / CHUNK);
  for (let cy = 0; cy < cyCount; cy += 1) {
    const y1 = Math.min(cy * CHUNK + CHUNK, world.sy);
    for (let cz = 0; cz < czCount; cz += 1) {
      const z1 = Math.min(cz * CHUNK + CHUNK, world.sz);
      for (let cx = 0; cx < cxCount; cx += 1) {
        const x1 = Math.min(cx * CHUNK + CHUNK, world.sx);
        let solid = false;
        for (let y = cy * CHUNK; y < y1 && !solid; y += 1) {
          for (let z = cz * CHUNK; z < z1 && !solid; z += 1) {
            for (let x = cx * CHUNK; x < x1; x += 1) {
              if (world.get(x, y, z) !== AIR) {
                solid = true;
                break;
              }
            }
          }
        }
        if (solid) found.push([cx, cy, cz]);
      }
    }
  }
  return found;
}
