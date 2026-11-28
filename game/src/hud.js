// Everything the islander reads: the crystal mission, the gravity meter, coordinates, the
// nearest rift compass, the hotbar, toasts and the title / pause / win / lose screens.
//
// The game calls these methods every step, so each one returns early when nothing changed:
// a 60 Hz loop should not rewrite text nodes 60 times a second.

import { BLOCKS, GOAL_CRYSTALS, HOTBAR } from './config.js';

const $ = (id) => document.getElementById(id);

function tone(hex, k) {
  const r = Math.min(255, Math.round(parseInt(hex.slice(1, 3), 16) * k));
  const g = Math.min(255, Math.round(parseInt(hex.slice(3, 5), 16) * k));
  const b = Math.min(255, Math.round(parseInt(hex.slice(5, 7), 16) * k));
  return `rgb(${r}, ${g}, ${b})`;
}

export function formatTime(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  const m = Math.floor(s / 60);
  return `${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

/** "Vault Under-Rift" reads as "VAULT ↓" on the compass. */
export function shortRiftName(label) {
  return label.replace(/\s*Under[- ]Rift$/i, ' ↓').replace(/\s*Rift$/i, '').toUpperCase();
}

export class Hud {
  constructor() {
    this.hud = $('hud');
    this.pips = [];
    this.slots = [];
    this.toastTimer = 0;
    this.last = { gravity: null, crystals: -1, coords: '', hotbar: '', slot: -1, counts: '', rift: '' };
    const pipRow = $('pips');
    for (let i = 0; i < GOAL_CRYSTALS; i += 1) {
      const pip = document.createElement('span');
      pipRow.appendChild(pip);
      this.pips.push(pip);
    }
    const hotbar = $('hotbar');
    HOTBAR.forEach((id, i) => {
      const def = BLOCKS[id];
      const slot = document.createElement('div');
      slot.className = 'slot';
      slot.innerHTML = `<span class="key">${i + 1}</span><span class="swatch"></span><span class="count">0</span><span class="name">${def.name}</span>`;
      const swatch = slot.querySelector('.swatch');
      swatch.style.background = `linear-gradient(160deg, ${tone(def.color, 1.35)}, ${def.color} 55%, ${tone(def.color, 0.62)})`;
      hotbar.appendChild(slot);
      this.slots.push(slot);
    });
    this.slotCounts = this.slots.map((slot) => slot.querySelector('.count'));
    // -1 so the first setBest(0) actually paints the "no beacon yet" line.
    this.best = -1;
    this.bestLine = $('bestLine');
    this.bestLine.textContent = '';
  }

  show(visible) {
    this.hud.hidden = !visible;
  }

  setGravity(up) {
    if (this.last.gravity === up) return;
    this.last.gravity = up;
    $('gravity').classList.toggle('up', up);
    $('gArrow').innerHTML = up ? '&#8593;' : '&#8595;';
    $('gLabel').textContent = up ? 'UP' : 'DOWN';
    $('missionHint').textContent = up
      ? 'The underside is yours. Mine the sky-crystal veins in the dusk moss.'
      : 'Rifts flip the sky. Mine the teal veins under the isles.';
  }

  setCrystals(count) {
    if (this.last.crystals === count) return;
    this.last.crystals = count;
    $('crystalCount').textContent = String(count);
    this.pips.forEach((pip, i) => pip.classList.toggle('on', i < count));
  }

  setCoords(x, y, z) {
    const text = `X ${Math.round(x)}  ·  Y ${Math.round(y)}  ·  Z ${Math.round(z)}`;
    if (text === this.last.coords) return;
    this.last.coords = text;
    $('coords').textContent = text;
  }

  setRift(rift, yaw) {
    const box = $('riftHint');
    if (!rift || rift.dist > 54) {
      if (!box.hidden) box.hidden = true;
      this.last.rift = '';
      return;
    }
    const name = shortRiftName(rift.label);
    const dist = String(Math.round(rift.dist));
    const key = `${name}|${dist}`;
    if (key !== this.last.rift) {
      this.last.rift = key;
      $('riftName').textContent = name;
      $('riftDist').textContent = dist;
      box.hidden = false;
    }
    const angle = Math.atan2(rift.dx, -rift.dz) - yaw;
    const arrow = $('riftArrow');
    arrow.style.transform = `rotate(${(angle * 180) / Math.PI - 90}deg)`;
    arrow.style.opacity = rift.dist < 8 ? '1' : '0.6';
  }

  setHotbar(slot, carried) {
    const counts = HOTBAR.map((id) => String(carried[id] ?? 0)).join(',');
    if (counts !== this.last.counts) {
      this.last.counts = counts;
      HOTBAR.forEach((id, i) => {
        this.slotCounts[i].textContent = String(carried[id] ?? 0);
      });
    }
    if (slot === this.last.slot) return;
    this.last.slot = slot;
    this.slots.forEach((el, i) => el.classList.toggle('active', i === slot));
  }

  setBest(seconds) {
    if (seconds === this.best) return;
    this.best = seconds;
    this.bestLine.textContent = seconds > 0 ? `Your quickest beacon: ${formatTime(seconds)}` : 'No beacon lit yet. The isles are waiting.';
  }

  toast(text, teal = false) {
    const el = $('toast');
    el.textContent = text;
    el.classList.toggle('teal', teal);
    el.classList.add('show');
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
  }

  flipFlash() {
    const el = $('flipflash');
    el.classList.remove('play');
    // Force a style flush so the animation restarts on a second flip.
    void el.offsetWidth;
    el.classList.add('play');
  }

  showTitle(visible) {
    $('screen-title').hidden = !visible;
  }

  showPause(visible) {
    $('screen-pause').hidden = !visible;
  }

  showWin(stats) {
    $('winStats').innerHTML = stats;
    $('screen-win').hidden = false;
  }

  showLose(stats) {
    $('loseStats').innerHTML = stats;
    $('screen-lose').hidden = false;
  }

  hideEnd() {
    $('screen-win').hidden = true;
    $('screen-lose').hidden = true;
  }

  setLoading(progress, note) {
    const box = $('loading');
    if (!box) return;
    const bar = box.querySelector('#loadBar div');
    if (bar) bar.style.width = `${Math.round(Math.max(4, Math.min(100, progress)))}%`;
    if (note) {
      const label = $('loadNote');
      if (label) label.textContent = note;
    }
  }

  finishLoading() {
    const box = $('loading');
    if (!box) return;
    box.classList.add('done');
    setTimeout(() => box.remove(), 900);
  }

  /** Staged screenshots have nothing left to wait for: drop the veil in this frame. */
  removeLoading() {
    const box = $('loading');
    if (box) box.remove();
  }
}
