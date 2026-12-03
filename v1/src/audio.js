// Synthesized sound for Neon Velocity — WebAudio only, no audio files.
// Engine hum, skid noise, pickup chime, countdown beeps and a small
// synthwave bass loop. All generated at runtime.

export class Sound {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.engineOsc = null;
    this.engineGain = null;
    this.musicTimer = null;
    this.musicStep = 0;
  }

  ensure() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return true;
    }
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AC();
    } catch {
      return false;
    }
    // Engine: sawtooth + lowpass, pitch follows speed.
    this.engineOsc = this.ctx.createOscillator();
    this.engineOsc.type = 'sawtooth';
    this.engineOsc.frequency.value = 55;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 700;
    this.engineGain = this.ctx.createGain();
    this.engineGain.gain.value = 0;
    this.engineOsc.connect(filter).connect(this.engineGain).connect(this.ctx.destination);
    this.engineOsc.start();
    return true;
  }

  setEngine(speedRatio, boosting) {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    this.engineGain.gain.setTargetAtTime(0.05 + speedRatio * 0.06, t, 0.08);
    this.engineOsc.frequency.setTargetAtTime(55 + speedRatio * 165 + (boosting ? 40 : 0), t, 0.08);
  }

  engineOff() {
    if (!this.ctx) return;
    this.engineGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05);
  }

  blip(freq, dur = 0.09, type = 'square', vol = 0.12) {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type;
    o.frequency.value = freq;
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(this.ctx.destination);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  pickup() { this.blip(880, 0.1, 'sine', 0.16); setTimeout(() => this.blip(1320, 0.12, 'sine', 0.14), 70); }
  count(final) { this.blip(final ? 880 : 440, final ? 0.28 : 0.14, 'square', 0.14); }
  crash() { this.noise(0.25, 0.2); this.blip(90, 0.2, 'sawtooth', 0.16); }
  win() { [523, 659, 784, 1047].forEach((f, i) => setTimeout(() => this.blip(f, 0.22, 'triangle', 0.16), i * 130)); }

  noise(dur = 0.2, vol = 0.1) {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    const len = Math.floor(this.ctx.sampleRate * dur);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const g = this.ctx.createGain();
    g.gain.value = vol;
    src.connect(g).connect(this.ctx.destination);
    src.start(t);
  }

  skid(on) {
    if (!this.ctx) return;
    if (!this._skid && on && !this.muted) {
      const len = this.ctx.sampleRate;
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      const f = this.ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = 900;
      const g = this.ctx.createGain();
      g.gain.value = 0.05;
      src.connect(f).connect(g).connect(this.ctx.destination);
      src.start();
      this._skid = { src, g };
    } else if (this._skid && !on) {
      try { this._skid.src.stop(); } catch { /* already stopped */ }
      this._skid = null;
    }
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.ctx) {
      this.engineGain.gain.value = 0;
      if (this._skid) { try { this._skid.src.stop(); } catch { /* noop */ } this._skid = null; }
    }
    return this.muted;
  }

  // Tiny synthwave bass loop: A minor arpeggio, 8 steps at 132 BPM.
  startMusic() {
    if (!this.ctx || this.musicTimer) return;
    const bass = [55, 55, 65.41, 55, 49, 55, 82.41, 73.42];
    this.musicTimer = setInterval(() => {
      if (this.muted) return;
      const f = bass[this.musicStep % bass.length];
      this.musicStep++;
      this.blip(f, 0.22, 'triangle', 0.05);
      if (this.musicStep % 2 === 0) this.blip(f * 2, 0.12, 'sine', 0.03);
    }, 227);
  }

  stopMusic() {
    if (this.musicTimer) { clearInterval(this.musicTimer); this.musicTimer = null; }
  }
}
