// Every tuning number of SKYFALL ISLES in one place: the world's size, its block kinds, the
// player's body, the rift that turns gravity over, and the goal. One voxel is one unit;
// one second is one second.

export const CHUNK = 16;
/** The sky box, in voxels. Islands float inside it; the void waits at its edges. */
export const WORLD = { sx: 160, sy: 192, sz: 160 };

// Simulation.
export const STEP = 1 / 60;
export const WALK_SPEED = 4.7;
export const SPRINT_SPEED = 7.4;
export const GRAVITY = 25;
export const JUMP_SPEED = 8.2;
export const MAX_FALL = 34;
export const PLAYER = { w: 0.62, h: 1.72, eyeDown: 1.58, eyeUp: 0.14 };
export const REACH = 6.4;

// The twist: a sky-rift swallows the player and gravity turns over. The roll that sells it
// is animation only; the cooldown keeps one rift from flipping the player back and forth.
export const FLIP_TIME = 0.95;
export const FLIP_COOLDOWN = 1.5;
export const RIFT_REACH = 2.7;

// Hands.
export const MINE_COOLDOWN = 0.24;
export const PLACE_COOLDOWN = 0.2;

// Falling out of the sky box ends the run; these are the two shoulders of the void.
export const VOID_FLOOR = -8;
export const VOID_CEILING = 198;
export const VOID_WARN_LOW = 14;
export const VOID_WARN_HIGH = 168;

export const GOAL_CRYSTALS = 8;
export const DAY_LENGTH = 260;
export const SEED = 20261128;

export const AIR = 0;
export const SUNMOSS = 1;
export const LOAM = 2;
export const SKYROCK = 3;
export const CLOUDSTONE = 4;
export const EMBERWOOD = 5;
export const EMBERLEAVES = 6;
export const CRYSTAL_VEIN = 7;
export const DUSKMOSS = 8;
export const SKYCRYSTAL = 9;
export const SUNSTONE = 10;
export const MISTGLASS = 11;

// The texture atlas: 8 columns by 8 rows of TILE_PX, painted in textures.js. The mesher and
// the renderer both measure UVs with these two numbers.
export const ATLAS_COLS = 8;
export const TILE_PX = 32;

// Atlas tile numbers, given as tiles: [top, side, bottom].
export const BLOCKS = [
  { id: AIR, name: 'Air', solid: false, tiles: null, glow: 0, color: '#000000' },
  { id: SUNMOSS, name: 'Sunmoss', solid: true, tiles: [0, 1, 2], glow: 0.02, color: '#79b84a' },
  { id: LOAM, name: 'Loam', solid: true, tiles: [2, 2, 2], glow: 0, color: '#83502f' },
  { id: SKYROCK, name: 'Skyrock', solid: true, tiles: [3, 3, 3], glow: 0, color: '#727a8e' },
  { id: CLOUDSTONE, name: 'Cloudstone', solid: true, tiles: [4, 4, 4], glow: 0.06, color: '#f2e6d6' },
  { id: EMBERWOOD, name: 'Emberwood', solid: true, tiles: [6, 5, 6], glow: 0.12, color: '#6a4028' },
  { id: EMBERLEAVES, name: 'Emberleaves', solid: true, tiles: [7, 7, 7], glow: 0.55, color: '#e07a35' },
  { id: CRYSTAL_VEIN, name: 'Skycrystal Vein', solid: true, tiles: [8, 8, 8], glow: 0.95, color: '#63f2e4' },
  { id: DUSKMOSS, name: 'Duskmoss', solid: true, tiles: [9, 10, 10], glow: 0.14, color: '#6b5b96' },
  { id: SKYCRYSTAL, name: 'Skycrystal', solid: true, tiles: [11, 11, 11], glow: 1, color: '#7cfff1' },
  { id: SUNSTONE, name: 'Sunstone', solid: true, tiles: [12, 12, 12], glow: 0.06, color: '#d99a45' },
  { id: MISTGLASS, name: 'Mistglass', solid: true, tiles: [13, 13, 13], glow: 0.3, color: '#bfe6dd' },
];

export const HOTBAR = [SUNMOSS, LOAM, SKYROCK, CLOUDSTONE, EMBERWOOD, EMBERLEAVES, DUSKMOSS, SKYCRYSTAL, SUNSTONE];

export const START_INVENTORY = {
  [SUNMOSS]: 24,
  [LOAM]: 16,
  [SKYROCK]: 12,
  [CLOUDSTONE]: 32,
  [EMBERWOOD]: 16,
  [EMBERLEAVES]: 8,
  [DUSKMOSS]: 12,
  [SKYCRYSTAL]: 0,
  [SUNSTONE]: 8,
};
