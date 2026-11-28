# SKYFALL ISLES — dossier

*Make Minecraft (with a twist!)* — make.fun / Freebuff. A first-person voxel sky sandbox,
built with no engine, no libraries and no assets: the world, the art and every sound are
generated in code the first time the page opens.

## The twist: the sky is the floor

The isles are floating shelves with two entirely different faces. A sunlit **crown** of
moss, emberwood and cloudstone, and an **inverted underside** of dusk moss, hanging trees
and glowing sky-crystal veins.

Walking into a **teal sky-rift** turns gravity over. The body falls *upward*, the camera
rolls a full turn, and you land on the ceiling of the world below you — the underside of the
chain — where the crystals are. Rift pillars stand on every crown and hang beneath every
shelf, so the twist is the only way to move between the two halves of each island, and the
only way back. Jump is always *away* from whichever way is down, and the HUD's gravity
meter, its arrow and the mission hint all turn over with you.

That single rule changes everything downstream: the level design is a chain (what you can
reach upward is what you could not reach downward), the camera basis carries a roll,
particles pick their gravity per-emitter, and the terrain shader lights the underside from
a sun that is now beneath your feet.

## The goal, and the fall

Mine **eight sky-crystals** out of the veins and the **Sky Beacon** lights: a golden beam
and rising rings over the sunstone plaza on Hearth. A run ends when you fall past either
shoulder of the void (below the isles, or up past the cloud deck with reversed gravity),
and restarts into the same seeded sky. The clock is kept in `localStorage` as your quickest
beacon.

## Look

Golden hour, always: the sky palette is interpolated from the sun's elevation between five
hand-tuned keys (night, dusk, sunset, gold, day), so a single `dayPhase` drives the zenith,
horizon, haze, fog, ambient and sun tint together. Fog fades the far isles into that same
haze. Glow is baked per block and added in the fragment shader, so crystal veins burn at dusk
instead of flattening in sunlight.

Rendering is WebGL2 with three small programs: a full-screen sky (gradients, sun, moon,
stars, two drifting cloud decks with fbm noise), the voxel terrain (one mesh per 16³ chunk,
only faces touching open sky, per-corner ambient occlusion baked into the vertex light), and
a screen-facing sprite pass for waterfalls, water mist, rifts, drifting crystal motes, block
chips, the aim outline and the beacon's beam and rings. Chunks are frustum-culled against
their own bounding sphere. One texture atlas (8×8 tiles of 32 px, painted 16 logical pixels
wide) holds every block face; a second 128×128 sheet holds glow, water, spark and ring
sprites. Nothing is fetched.

The world is deterministic: one 32-bit seed, mulberry32, and value-noise fbm. Islands are
wobbling discs whose top is a dome plus hills and whose bottom is a rougher broken mirror, so
the underside reads as the same rock seen from behind. Everything is one flat `Uint8Array`
(160 × 192 × 160), y-major so column scans are contiguous.

Sound is synthesised: filtered noise shapes the wind, footsteps, picks and breaks; oscillators
with pitch sweeps make the gravity flip's whoom, the four-note crystal chime and the beacon's
chord. Notes are scheduled on the AudioContext clock, and the graph suspends with the pause
screen.

## Controls

`WASD` walk · mouse look · `SHIFT` sprint · `SPACE` jump · left click mine · right click
build · `1`–`9`/wheel hotbar · `ESC` pause · `R` restart.

## Files

`game/` is the whole game (`index.html`, `styles.css`, twelve ES modules in `game/src/`).
`main.ts` validates the tree and hands it in (`mkdir -p out && MAKEFUN_OUTPUT_DIR=out node
main.ts`), writing `dossier.json` with make.fun's library; it also serves the game locally
with `--serve`. `vendor/makefun-game.ts` is make.fun's dossier library, unchanged.

## Screenshot scenes

`?scene=` puts the camera on a tripod in a real world for the four hand-in screenshots:
`title` (the sunset behind the title), `play` (the Hearth vista, beacon at centre),
`underside` (standing on the Vault's ceiling under the hanging emberwood, `GRAVITY UP`),
`mine` (mid-mining a vein, chips and sparks flying, `GRAVITY UP`). The scenes are the live
renderer, not composites: `window.__shotReady` is set once the loading veil is gone and the
frame is settled.

## Checks

`node main.ts` validates the entry before hand-in: file and byte caps, no outside URLs or
bare module specifiers, every module import and `index.html` reference resolving on disk, and
3–4 screenshots that are whole PNG/JPEG files within 1280 px / 256 KiB / 480 px short side.
