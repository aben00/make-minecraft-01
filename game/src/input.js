// Keyboard, mouse and pointer lock. The mouse turns the head; WASD walks, Shift sprints,
// Space jumps, left click mines, right click builds, 1-9 (or the wheel) pick a hotbar slot.
//
// Clicks only count while the pointer is locked: a click on the pause overlay must not also
// swing a pick at whatever the camera happened to be pointing at.

export class Input {
  constructor(canvas) {
    this.canvas = canvas;
    this.keys = new Set();
    this.dx = 0;
    this.dy = 0;
    this.mouseLeft = false;
    this.mouseRight = false;
    this.slot = -1;
    this.locked = false;
    this.onLockChange = null;
    this.onAnyKey = null;
    this.enabled = false;

    window.addEventListener('keydown', (event) => {
      if (event.repeat) {
        if (event.code === 'Space') event.preventDefault();
        return;
      }
      this.keys.add(event.code);
      if (/^Digit[1-9]$/.test(event.code)) this.slot = Number(event.code.slice(5)) - 1;
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.code)) event.preventDefault();
      if (this.onAnyKey) this.onAnyKey(event.code);
    });
    window.addEventListener('keyup', (event) => this.keys.delete(event.code));
    window.addEventListener('blur', () => this.releaseAll());

    canvas.addEventListener('contextmenu', (event) => event.preventDefault());
    canvas.addEventListener('mousedown', (event) => {
      if (!this.locked) return;
      if (event.button === 0) this.mouseLeft = true;
      if (event.button === 2) this.mouseRight = true;
    });
    window.addEventListener('mouseup', (event) => {
      if (event.button === 0) this.mouseLeft = false;
      if (event.button === 2) this.mouseRight = false;
    });
    canvas.addEventListener(
      'wheel',
      (event) => {
        if (!this.enabled) return;
        event.preventDefault();
        const current = this.slot < 0 ? 0 : this.slot;
        // Trackpads report tiny, high-frequency deltas; only a real notch turns the bar.
        if (Math.abs(event.deltaY) < 4) return;
        this.slot = event.deltaY > 0 ? (current + 1) % 9 : (current + 8) % 9;
      },
      { passive: false },
    );

    document.addEventListener('mousemove', (event) => {
      if (!this.locked) return;
      this.dx += event.movementX || 0;
      this.dy += event.movementY || 0;
    });

    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === this.canvas;
      this.mouseLeft = false;
      this.mouseRight = false;
      if (!this.locked) this.keys.clear();
      if (this.onLockChange) this.onLockChange(this.locked);
    });
  }

  releaseAll() {
    this.keys.clear();
    this.mouseLeft = false;
    this.mouseRight = false;
    this.dx = 0;
    this.dy = 0;
  }

  requestLock() {
    if (this.locked) return;
    // Chrome returns a promise here and rejects when the gesture is not trusted; that is a
    // normal outcome (a click that also opens a menu), not a crash.
    const result = this.canvas.requestPointerLock?.();
    if (result && typeof result.catch === 'function') result.catch(() => {});
  }

  releaseLock() {
    if (document.pointerLockElement) document.exitPointerLock();
  }

  takeLook() {
    const dx = this.dx;
    const dy = this.dy;
    this.dx = 0;
    this.dy = 0;
    return { dx, dy };
  }

  takeSlot() {
    const slot = this.slot;
    this.slot = -1;
    return slot;
  }

  movement() {
    return {
      forward: this.keys.has('KeyW') || this.keys.has('ArrowUp'),
      back: this.keys.has('KeyS') || this.keys.has('ArrowDown'),
      left: this.keys.has('KeyA') || this.keys.has('ArrowLeft'),
      right: this.keys.has('KeyD') || this.keys.has('ArrowRight'),
      jump: this.keys.has('Space'),
      sprint: this.keys.has('ShiftLeft') || this.keys.has('ShiftRight'),
    };
  }
}
