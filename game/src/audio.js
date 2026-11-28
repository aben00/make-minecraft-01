// Every sound in the isles is synthesised here with WebAudio: wind, footsteps, picks,
// block breaks, the deep whoom of a gravity flip, crystal chimes and the beacon's chord.
// No audio files, nothing fetched.
//
// Notes are scheduled on the AudioContext's own clock rather than with setTimeout, so a
// chime stays in time and a paused game does not fire notes into a suspended graph.

export class Sound {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.wind = null;
    this.noise = null;
    this.enabled = true;
    this.muted = false;
  }

  ensure() {
    if (!this.enabled) return null;
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) {
        this.enabled = false;
        return null;
      }
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.55;
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -16;
      comp.ratio.value = 5;
      this.master.connect(comp);
      comp.connect(this.ctx.destination);
      this.noise = this.makeNoise(2.4);
      this.startWind();
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
    return this.ctx;
  }

  suspend() {
    if (this.ctx && this.ctx.state === 'running') this.ctx.suspend();
  }

  resume() {
    if (this.ctx && this.ctx.state !== 'running') this.ctx.resume();
  }

  /** One second of coloured noise, looped by the wind and the noise bursts. */
  makeNoise(seconds) {
    const ctx = this.ctx;
    const buffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * seconds), ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < data.length; i += 1) {
      const white = Math.random() * 2 - 1;
      last = last * 0.92 + white * 0.08;
      data[i] = white * 0.7 + last * 1.3;
    }
    return buffer;
  }

  startWind() {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 420;
    filter.Q.value = 0.6;
    const gain = ctx.createGain();
    gain.gain.value = 0.05;
    // A slow swell, so the wind breathes instead of hissing at a constant level.
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.07;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 0.026;
    lfo.connect(lfoGain);
    lfoGain.connect(gain.gain);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);
    src.start();
    lfo.start();
    this.wind = { gain, filter };
  }

  tone(freq, duration, options = {}) {
    const ctx = this.ensure();
    if (!ctx) return;
    const at = ctx.currentTime + (options.at ?? 0);
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    osc.type = options.type ?? 'sine';
    osc.frequency.setValueAtTime(freq, at);
    if (options.slide) osc.frequency.exponentialRampToValueAtTime(Math.max(12, options.slide), at + duration);
    filter.type = 'lowpass';
    filter.frequency.value = options.cutoff ?? 5000;
    const peak = options.gain ?? 0.2;
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(peak, at + (options.attack ?? 0.008));
    gain.gain.exponentialRampToValueAtTime(0.0001, at + duration);
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);
    if (options.detune) osc.detune.value = options.detune;
    osc.start(at);
    osc.stop(at + duration + 0.05);
  }

  noiseBurst(duration, options = {}) {
    const ctx = this.ensure();
    if (!ctx) return;
    const at = ctx.currentTime + (options.delay ?? 0);
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = options.type ?? 'bandpass';
    filter.frequency.setValueAtTime(options.freq ?? 1400, at);
    if (options.slide) filter.frequency.exponentialRampToValueAtTime(Math.max(40, options.slide), at + duration);
    filter.Q.value = options.q ?? 1.1;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(options.gain ?? 0.16, at);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + duration);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);
    src.start(at);
    src.stop(at + duration + 0.05);
  }

  step(soft = false) {
    this.noiseBurst(0.075, { freq: 620, q: 0.9, gain: soft ? 0.035 : 0.055, type: 'lowpass' });
  }

  jump() {
    this.tone(220, 0.12, { type: 'triangle', slide: 330, gain: 0.09 });
  }

  land() {
    this.noiseBurst(0.14, { freq: 260, q: 0.7, gain: 0.14, type: 'lowpass', slide: 120 });
    this.tone(90, 0.12, { slide: 55, gain: 0.12 });
  }

  dig(blockName) {
    const freq = /Vein|Crystal/i.test(blockName) ? 2600 : /wood|leaves/i.test(blockName) ? 900 : 520;
    this.noiseBurst(0.16, { freq, q: 1.6, gain: 0.16, slide: freq * 0.5 });
    this.tone(freq * 0.22, 0.09, { type: 'square', gain: 0.05, slide: freq * 0.12 });
  }

  place() {
    this.noiseBurst(0.09, { freq: 420, q: 1.1, gain: 0.12, type: 'lowpass' });
    this.tone(150, 0.1, { type: 'triangle', slide: 96, gain: 0.1 });
  }

  /** A rising four-note chime, one note per crystal. */
  crystal() {
    const notes = [880, 1174.7, 1568, 2093];
    notes.forEach((f, i) => {
      this.tone(f, 1.1 - i * 0.12, { type: 'sine', gain: 0.14, attack: 0.01, at: i * 0.065 });
      this.tone(f * 2, 0.6, { type: 'sine', gain: 0.03, at: i * 0.065 });
    });
  }

  flip() {
    const ctx = this.ensure();
    if (!ctx) return;
    // The whoom: a sub sweep, a rush of air, and a rising shimmer.
    this.tone(120, 1.15, { type: 'sine', slide: 34, gain: 0.34, attack: 0.02 });
    this.tone(60, 1.4, { type: 'triangle', slide: 24, gain: 0.2 });
    this.noiseBurst(1.1, { freq: 300, slide: 2600, q: 0.5, gain: 0.2, type: 'bandpass', delay: 0.05 });
    this.noiseBurst(0.55, { freq: 4200, slide: 500, q: 0.8, gain: 0.06, type: 'highpass', delay: 0.35 });
    this.tone(523.25, 0.7, { type: 'sine', slide: 1046.5, gain: 0.06 });
  }

  beacon() {
    const chord = [261.63, 329.63, 392.0, 523.25, 659.25];
    chord.forEach((f, i) => {
      this.tone(f, 2.6, { type: 'sine', gain: 0.1, attack: 0.05, at: i * 0.09 });
      this.tone(f * 2, 1.6, { type: 'triangle', gain: 0.03, at: i * 0.09 + 0.06 });
    });
    this.noiseBurst(1.6, { freq: 800, slide: 6000, q: 0.6, gain: 0.1 });
  }

  fail() {
    this.tone(300, 0.9, { type: 'sawtooth', slide: 60, gain: 0.1, cutoff: 900 });
    this.noiseBurst(0.9, { freq: 400, slide: 80, q: 0.8, gain: 0.1, type: 'lowpass' });
  }

  click() {
    this.tone(660, 0.07, { type: 'square', gain: 0.05 });
  }

  setMuted(muted) {
    this.muted = muted;
    if (this.ctx && this.master) this.master.gain.setTargetAtTime(muted ? 0 : 0.55, this.ctx.currentTime, 0.08);
  }

  /** Duck the wind when the game is paused or the tab is hidden. */
  toggleWind(on) {
    if (!this.ctx || !this.wind) return;
    this.wind.gain.gain.setTargetAtTime(on ? 0.05 : 0.012, this.ctx.currentTime, 0.4);
  }
}
