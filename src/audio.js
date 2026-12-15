export class AudioWorld {
  constructor() { this.ctx = null; this.master = null; this.ambient = null; this.enabled = true; this.ambientEnabled = true; this.started = false; }
  start() {
    if (this.started) { this.ctx?.resume?.(); return; }
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    this.ctx = new Ctx(); this.master = this.ctx.createGain(); this.master.gain.value = 0.32; this.master.connect(this.ctx.destination);
    const low = this.ctx.createOscillator(); low.type = 'sine'; low.frequency.value = 55;
    const lowGain = this.ctx.createGain(); lowGain.gain.value = 0.035;
    const filter = this.ctx.createBiquadFilter(); filter.type = 'lowpass'; filter.frequency.value = 170;
    low.connect(filter); filter.connect(lowGain); lowGain.connect(this.master); low.start();
    const shimmer = this.ctx.createOscillator(); shimmer.type = 'triangle'; shimmer.frequency.value = 110.2;
    const shimmerGain = this.ctx.createGain(); shimmerGain.gain.value = 0.012;
    shimmer.connect(shimmerGain); shimmerGain.connect(this.master); shimmer.start();
    this.ambient = { lowGain, shimmerGain };
    this.started = true;
  }
  tone(freq, duration = 0.16, type = 'sine', volume = 0.12, slide = 1) {
    if (!this.enabled || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator(), gain = this.ctx.createGain();
    osc.type = type; osc.frequency.setValueAtTime(freq, now); osc.frequency.exponentialRampToValueAtTime(Math.max(30, freq * slide), now + duration);
    gain.gain.setValueAtTime(volume, now); gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(gain); gain.connect(this.master); osc.start(now); osc.stop(now + duration + 0.02);
  }
  collect() { this.tone(660, 0.16, 'sine', 0.14, 1.5); this.tone(990, 0.22, 'triangle', 0.08, 1.1); }
  jump() { this.tone(260, 0.16, 'triangle', 0.08, 1.9); }
  ability() { this.tone(170, 0.4, 'sawtooth', 0.06, 3.2); this.tone(520, 0.28, 'sine', 0.12, 0.65); }
  interact() { this.tone(420, 0.12, 'sine', 0.1, 1.35); }
  setAmbient(on) {
    this.ambientEnabled = on;
    if (this.ambient) { this.ambient.lowGain.gain.value = on ? 0.035 : 0; this.ambient.shimmerGain.gain.value = on ? 0.012 : 0; }
  }
  setEnabled(on) { this.enabled = on; }
}
