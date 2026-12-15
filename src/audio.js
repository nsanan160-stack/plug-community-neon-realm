const CHORDS = [
  [146.83, 174.61, 220.00, 293.66],
  [116.54, 146.83, 174.61, 233.08],
  [87.31, 110.00, 130.81, 174.61],
  [130.81, 164.81, 196.00, 261.63]
];
const ARPEGGIO = [0, 2, 1, 2, 3, 2, 1, 2, 0, 2, 1, 2, 3, 2, 1, 2];

export class AudioWorld {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.effectsBus = null;
    this.ambientBus = null;
    this.musicBus = null;
    this.enabled = true;
    this.ambientEnabled = true;
    this.musicEnabled = true;
    this.started = false;
    this.scheduler = null;
    this.noiseBuffer = null;
    this.musicStep = 0;
    this.nextMusicStepAt = 0;
    this.stepDuration = 60 / 94 / 4;
  }

  start() {
    if (this.started) {
      this.ctx?.resume?.();
      if (this.ctx) this.nextMusicStepAt = this.ctx.currentTime + 0.04;
      return;
    }
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return;

    this.ctx = new AudioContextClass();
    this.master = this.ctx.createGain();
    this.effectsBus = this.ctx.createGain();
    this.ambientBus = this.ctx.createGain();
    this.musicBus = this.ctx.createGain();
    this.master.gain.value = 0.78;
    this.effectsBus.gain.value = this.enabled ? 0.9 : 0;
    this.ambientBus.gain.value = this.ambientEnabled ? 0.36 : 0;
    this.musicBus.gain.value = this.musicEnabled ? 0.42 : 0;
    this.effectsBus.connect(this.master);
    this.ambientBus.connect(this.master);
    this.musicBus.connect(this.master);
    this.master.connect(this.ctx.destination);

    this.createNoiseBuffer();
    this.startAmbient();
    this.nextMusicStepAt = this.ctx.currentTime + 0.08;
    this.scheduler = window.setInterval(() => this.scheduleMusic(), 70);
    this.started = true;
    this.ctx.resume?.();
  }

  startAmbient() {
    const low = this.ctx.createOscillator();
    const lowGain = this.ctx.createGain();
    const filter = this.ctx.createBiquadFilter();
    low.type = 'sine';
    low.frequency.value = 55;
    filter.type = 'lowpass';
    filter.frequency.value = 170;
    lowGain.gain.value = 0.028;
    low.connect(filter);
    filter.connect(lowGain);
    lowGain.connect(this.ambientBus);
    low.start();

    const shimmer = this.ctx.createOscillator();
    const shimmerGain = this.ctx.createGain();
    shimmer.type = 'triangle';
    shimmer.frequency.value = 110.2;
    shimmerGain.gain.value = 0.009;
    shimmer.connect(shimmerGain);
    shimmerGain.connect(this.ambientBus);
    shimmer.start();
  }

  createNoiseBuffer() {
    const length = Math.floor(this.ctx.sampleRate * 0.2);
    this.noiseBuffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
    const data = this.noiseBuffer.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / length);
  }

  scheduleMusic() {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    if (this.nextMusicStepAt < now - 0.4) this.nextMusicStepAt = now + 0.04;
    const horizon = now + 0.18;
    while (this.nextMusicStepAt < horizon) {
      if (this.musicEnabled) this.scheduleMusicStep(this.musicStep, this.nextMusicStepAt);
      this.musicStep = (this.musicStep + 1) % 64;
      this.nextMusicStepAt += this.stepDuration;
    }
  }

  scheduleMusicStep(step, time) {
    const chord = CHORDS[Math.floor(step / 16)];
    const beat = step % 16;
    if (beat === 0) {
      chord.slice(0, 3).forEach((frequency, index) => {
        this.padNote(frequency / 2, time, 2.45, index === 0 ? 0.032 : 0.024);
      });
    }
    if (beat % 2 === 0) {
      const note = chord[ARPEGGIO[beat]];
      this.pluck(note * (Math.floor(step / 16) === 2 && beat > 7 ? 2 : 1), time, 0.16, 0.045);
    }
    if (beat % 4 === 0) {
      this.bassNote(chord[0] / 2, time, 0.26, 0.072);
      if (beat === 0 || beat === 8) this.kick(time);
      else this.snare(time, 0.025);
    }
    if (beat === 2 || beat === 6 || beat === 10 || beat === 14) this.hat(time);
  }

  padNote(frequency, time, duration, volume) {
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    const filter = this.ctx.createBiquadFilter();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(frequency, time);
    filter.type = 'lowpass';
    filter.frequency.value = 850;
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(volume, time + 0.28);
    gain.gain.setTargetAtTime(0.0001, time + duration - 0.45, 0.2);
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.musicBus);
    osc.start(time);
    osc.stop(time + duration + 0.08);
  }

  pluck(frequency, time, duration, volume) {
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    const filter = this.ctx.createBiquadFilter();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(frequency, time);
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(2200, time);
    filter.frequency.exponentialRampToValueAtTime(650, time + duration);
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(volume, time + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + duration);
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.musicBus);
    osc.start(time);
    osc.stop(time + duration + 0.025);
  }

  bassNote(frequency, time, duration, volume) {
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(frequency, time);
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(volume, time + 0.025);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + duration);
    osc.connect(gain);
    gain.connect(this.musicBus);
    osc.start(time);
    osc.stop(time + duration + 0.025);
  }

  kick(time) {
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(105, time);
    osc.frequency.exponentialRampToValueAtTime(42, time + 0.13);
    gain.gain.setValueAtTime(0.105, time);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.16);
    osc.connect(gain);
    gain.connect(this.musicBus);
    osc.start(time);
    osc.stop(time + 0.18);
  }

  noiseHit(time, volume, cutoff, duration) {
    const source = this.ctx.createBufferSource();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();
    source.buffer = this.noiseBuffer;
    filter.type = 'highpass';
    filter.frequency.value = cutoff;
    gain.gain.setValueAtTime(volume, time);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + duration);
    source.connect(filter);
    filter.connect(gain);
    gain.connect(this.musicBus);
    source.start(time);
    source.stop(time + duration + 0.01);
  }

  snare(time, volume) { this.noiseHit(time, volume, 1700, 0.105); }
  hat(time) { this.noiseHit(time, 0.009, 6200, 0.035); }

  tone(frequency, duration = 0.16, type = 'sine', volume = 0.12, slide = 1) {
    if (!this.enabled || !this.ctx || !this.effectsBus) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(frequency, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(30, frequency * slide), now + duration);
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(gain);
    gain.connect(this.effectsBus);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  collect() { this.tone(660, 0.16, 'sine', 0.14, 1.5); this.tone(990, 0.22, 'triangle', 0.08, 1.1); }
  jump() { this.tone(260, 0.16, 'triangle', 0.08, 1.9); }
  ability() { this.tone(170, 0.4, 'sawtooth', 0.06, 3.2); this.tone(520, 0.28, 'sine', 0.12, 0.65); }
  interact() { this.tone(420, 0.12, 'sine', 0.1, 1.35); }

  setAmbient(on) {
    this.ambientEnabled = on;
    if (this.ambientBus && this.ctx) this.ambientBus.gain.setTargetAtTime(on ? 0.36 : 0, this.ctx.currentTime, 0.04);
  }

  setMusicEnabled(on) {
    this.musicEnabled = on;
    if (this.musicBus && this.ctx) this.musicBus.gain.setTargetAtTime(on ? 0.42 : 0, this.ctx.currentTime, 0.06);
  }

  setEnabled(on) {
    this.enabled = on;
    if (this.effectsBus && this.ctx) this.effectsBus.gain.setTargetAtTime(on ? 0.9 : 0, this.ctx.currentTime, 0.025);
  }

  close() {
    if (this.scheduler) window.clearInterval(this.scheduler);
    this.scheduler = null;
    this.ctx?.close?.();
    this.started = false;
  }
}
