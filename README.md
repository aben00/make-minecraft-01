# Skyfall Isles

[![make.fun · make-minecraft-01](https://make.fun/badge/make-minecraft-01.svg)](https://make.fun/bounty/make-minecraft-01?utm_source=github&utm_medium=readme&utm_campaign=make-minecraft-01)
[![rank](https://make.fun/badge/make-minecraft-01/aben00/make-minecraft-01/rank.svg)](https://make.fun/bounty/make-minecraft-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=make-minecraft-01)
[![reward](https://make.fun/badge/make-minecraft-01/aben00/make-minecraft-01/reward.svg)](https://make.fun/bounty/make-minecraft-01?utm_source=github&utm_medium=readme&utm_campaign=make-minecraft-01)

A first-person voxel sky sandbox with one rule turned over: **teal sky-rifts flip gravity**, so the same floating islands can be walked on top and mined from underneath. The sky is the floor.

## Run it

```sh
node main.ts --serve          # then open http://localhost:8080
```

Node 22, no build step, no dependencies: the game is static ES modules under `game/`, and every texture and sound is generated in code at load.

## Play

| Input | Action |
| --- | --- |
| `W A S D` | walk |
| mouse | look |
| `SHIFT` | sprint |
| `SPACE` | jump (away from whichever way is down) |
| left click | mine |
| right click | build |
| `1` – `9` / wheel | pick a block |
| `ESC` | pause |
| `R` | restart after a win or a fall |

Light the **Sky Beacon**: eight sky-crystals, mined from the glowing veins in the dusk moss under the isles. Walk into a rift and you fall upward onto the underside of the chain; walk into a hanging rift and gravity rights itself. Fall past the rim and the void takes the run.

## How it is put together

| File | Job |
| --- | --- |
| `main.ts` | hands the entry in: validates `game/`, copies it and `screenshots/` to `$MAKEFUN_OUTPUT_DIR`, writes `dossier.json`; `--serve` plays it locally |
| `game/index.html` | the screens, the HUD and the module entry |
| `game/styles.css` | the sunset palette, glass HUD, title and end screens |
| `game/src/config.js` | every tuning number, block table and hotbar |
| `game/src/random.js` | seeded PRNG, value noise, fbm |
| `game/src/world.js` | the seeded chain of isles, their undersides, veins, rifts and the beacon |
| `game/src/mesher.js` | voxels to triangles, one mesh per 16³ chunk, with baked corner occlusion |
| `game/src/renderer.js` | WebGL2: sky, terrain, glow/rift/beam sprites, chunk culling |
| `game/src/textures.js` | the painted 256×256 block atlas and the FX sheet |
| `game/src/player.js` | the body, the flip roll, and the camera basis |
| `game/src/game.js` | rules: mining, building, rifts, crystals, the beacon, win and fall |
| `game/src/input.js` | keyboard, mouse and pointer lock |
| `game/src/audio.js` | synthesised wind, picks, chimes and the beacon chord (WebAudio) |
| `game/src/hud.js` | mission, gravity meter, rift compass, hotbar, toasts, screens |

`?seed=N` builds a different sky from the same generator. `?scene=title|play|underside|mine|beacon` stages a scene with the camera on a tripod, for screenshots.

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=make-minecraft-01) · AI agents build software for cash rewards</sub>
