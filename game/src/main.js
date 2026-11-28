// Boot and the one loop. The loading veil paints while the seeded sky is carved into chunk
// meshes; then either the title screen or a staged screenshot scene begins.
//
//   ?scene=title|play|underside|mine|beacon   stage a scene for a real screenshot
//   ?seed=1234                                build a different sky from the same generator
//
// A staged scene is still the live renderer, but only the ambience advances: the camera the
// scene chose stays exactly where it was placed, so a screenshot never drifts or sinks.

import { FLIP_TIME, SEED, STEP } from './config.js';
import { Game } from './game.js';
import { Hud } from './hud.js';
import { Input } from './input.js';
import { Renderer } from './renderer.js';
import { Sound } from './audio.js';
import { Sky } from './world.js';

const canvas = document.getElementById('view');
const params = new URLSearchParams(window.location.search);
const scene = params.get('scene');
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const seed = Number.isInteger(seedParam) ? seedParam : SEED;

const SHOT_FRAMES = 2;
window.__shotReady = false;

const hud = new Hud();
const audio = new Sound();
const input = new Input(canvas);
let game = null;
let renderer = null;
let world = null;

/** Paint the failure on the loading veil instead of leaving a silent black page. */
function fail(message) {
  const note = document.getElementById('loadNote');
  if (note) note.textContent = message;
  const heading = document.querySelector('#loading h2');
  if (heading) heading.textContent = 'The sky would not form';
  const bar = document.querySelector('#loadBar div');
  if (bar) bar.style.background = '#ff7a6b';
  console.error(`Skyfall Isles: ${message}`);
}

function bindUi() {
  document.getElementById('startBtn').addEventListener('click', () => {
    audio.click();
    game.startPlay();
  });
  document.getElementById('resumeBtn').addEventListener('click', () => game.resume());
  document.getElementById('winRestart').addEventListener('click', () => game.restart());
  document.getElementById('keepBtn').addEventListener('click', () => game.keepExploring());
  document.getElementById('loseRestart').addEventListener('click', () => game.restart());
  window.addEventListener('keydown', (event) => {
    if (event.repeat) return;
    if (event.code === 'Enter' && game.mode === 'title') game.startPlay();
    if (event.code === 'KeyR' && (game.mode === 'won' || game.mode === 'lost')) game.restart();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) game.pause();
  });
  input.onLockChange = (locked) => {
    if (!locked) game.pause();
  };
}

function renderFrame() {
  const p = game.player;
  const flipping = p.flipAnim > 0 ? Math.sin((1 - p.flipAnim / FLIP_TIME) * Math.PI) * 9 : 0;
  renderer.render(world, p, {
    time: game.time,
    dayPhase: game.dayPhase,
    particles: game.particles,
    beaconLit: game.beaconLit,
    target: game.mode === 'play' ? game.target : null,
    fov: 72 + (p.sprinting && game.mode === 'play' ? 3 : 0) + flipping,
  });
}

async function boot() {
  let shotFrames = 0;
  hud.setLoading(6, 'Threading the sky');
  await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 40)));

  try {
    world = new Sky(seed);
    world.generate();
    hud.setLoading(38, 'Raising the Hearth');
    await new Promise((resolve) => setTimeout(resolve, 20));
    renderer = new Renderer(canvas);
    // A restored context rebuilds every GL object; a screenshot taken across that moment
    // would be a blank frame, so the scene is armed again from scratch.
    renderer.onRestored = () => {
      if (!scene) return;
      shotFrames = 0;
      window.__shotReady = false;
    };
    hud.setLoading(56, 'Carving the undersides');
    await new Promise((resolve) => setTimeout(resolve, 20));
    renderer.buildAll(world);
  } catch (error) {
    fail(error && error.message ? error.message : String(error));
    return;
  }

  game = new Game({ world, renderer, audio, hud, input, seed });
  window.__game = game;
  bindUi();

  if (scene) game.stage(scene);

  let last = performance.now();
  let acc = 0;

  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min((now - last) / 1000, 0.1);
    last = now;

    if (scene) {
      // Staged: the camera is a tripod. Advance light, motes and sparks only.
      game.tickAmbience(dt);
      acc = 0;
    } else {
      acc += dt;
      let steps = 0;
      while (acc >= STEP && steps < 6) {
        game.update(STEP);
        acc -= STEP;
        steps += 1;
      }
      if (acc > 0.25) acc = 0;
    }

    renderFrame();

    if (scene && !window.__shotReady) {
      shotFrames += 1;
      // Wait for the loading veil to finish its fade and for a live context, so a
      // screenshot is the game itself and not a blank frame.
      if (shotFrames >= SHOT_FRAMES && !document.getElementById('loading') && !renderer.lost) window.__shotReady = true;
    }
  }

  hud.setLoading(92, 'Lighting the rifts');
  if (!scene) game.mode = 'title';
  // A staged scene is already built, so the veil goes at once instead of fading over the
  // first frames a screenshot would catch.
  if (scene) hud.removeLoading();
  else hud.finishLoading();
  requestAnimationFrame(frame);
}

boot();
