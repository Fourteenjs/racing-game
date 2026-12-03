// Procedural WebAudio synthesizer for Neon Velocity — Ultimate Edition.
// No audio files: every sound is synthesized (oscillators + filtered noise).
// The bassline sequencer is a synthwave loop whose tempo rises on the
// final lap. All methods are safe to call before user interaction — the
// AudioContext is created lazily on the first input event.

export function createAudio() {
  let ctx = null;
  let master = null, sfx = null, musicBus = null;
  let engineOsc1 = null, engineOsc2 = null, engineGain = null, engineFilter = null;
  let skidSrc = null, skidGain = null, skidFilter = null;
  let musicTimer = null, musicStep = 0, musicTempo = 112;
  let muted = false;
  let volumes = { master: 0.8, sfx: 0.9, music: 0.55 };

  // A minor-key synthwave bassline (Hz): A1 C2 E2 G1 A1 C2 D2 E2 ...
  const BASSLINE = [55, 65.41, 82.41, 49, 55, 65.41, 73.42, 82.41,
    55, 65.41, 82.41, 98, 110, 98, 82.41, 73.42];
  const ARP = [220, 261.63, 329.63, 392, 329.63, 261.63];

  function ensure() {
    if (ctx) return true;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      ctx = new AC();
      master = ctx.createGain(); master.gain.value = volumes.master; master.connect(ctx.destination);
      sfx = ctx.createGain(); sfx.gain.value = volumes.sfx; sfx.connect(master);
      musicBus = ctx.createGain(); musicBus.gain.value = volumes.music; musicBus.connect(master);
      // Engine: two detuned saws through a lowpass.
      engineOsc1 = ctx.createOscillator(); engineOsc1.type = 'sawtooth'; engineOsc1.frequency.value = 60;
      engineOsc2 = ctx.createOscillator(); engineOsc2.type = 'square'; engineOsc2.frequency.value = 90;
      engineFilter = ctx.createBiquadFilter(); engineFilter.type = 'lowpass'; engineFilter.frequency.value = 500;
      engineGain = ctx.createGain(); engineGain.gain.value = 0;
      engineOsc1.connect(engineFilter); engineOsc2.connect(engineFilter);
      engineFilter.connect(engineGain); engineGain.connect(sfx);
      engineOsc1.start(); engineOsc2.start();
      // Skid: looped noise through a bandpass.
      const len = ctx.sampleRate * 1;
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      skidSrc = ctx.createBufferSource(); skidSrc.buffer = buf; skidSrc.loop = true;
      skidFilter = ctx.createBiquadFilter(); skidFilter.type = 'bandpass'; skidFilter.frequency.value = 900; skidFilter.Q.value = 1.2;
      skidGain = ctx.createGain(); skidGain.gain.value = 0;
      skidSrc.connect(skidFilter); skidFilter.connect(skidGain); skidGain.connect(sfx);
      skidSrc.start();
      startMusic();
      return true;
    } catch (e) {
      ctx = null;
      return false;
    }
  }

  function blip(freq, dur, type, vol, slideTo) {
    if (!ctx || muted) return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator(); const g = ctx.createGain();
    o.type = type || 'sine'; o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(vol || 0.2, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(sfx);
    o.start(t); o.stop(t + dur + 0.02);
  }

  function noiseBurst(dur, filterFreq, vol, type) {
    if (!ctx || muted) return;
    const t = ctx.currentTime;
    const len = Math.ceil(ctx.sampleRate * dur);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = ctx.createBufferSource(); src.buffer = buf;
    const f = ctx.createBiquadFilter(); f.type = type || 'lowpass'; f.frequency.value = filterFreq;
    const g = ctx.createGain(); g.gain.value = vol || 0.3;
    src.connect(f); f.connect(g); g.connect(sfx);
    src.start(t);
  }

  function startMusic() {
    if (musicTimer || !ctx) return;
    const stepDur = () => 60 / musicTempo / 2; // 8th notes
    const tick = () => {
      if (!ctx || muted) { musicTimer = setTimeout(tick, 120); return; }
      const t = ctx.currentTime;
      const bass = BASSLINE[musicStep % BASSLINE.length];
      // Bass note.
      const o = ctx.createOscillator(); const g = ctx.createGain(); const f = ctx.createBiquadFilter();
      o.type = 'sawtooth'; o.frequency.value = bass;
      f.type = 'lowpass'; f.frequency.value = 320;
      g.gain.setValueAtTime(0.16, t); g.gain.exponentialRampToValueAtTime(0.001, t + stepDur() * 0.95);
      o.connect(f); f.connect(g); g.connect(musicBus);
      o.start(t); o.stop(t + stepDur());
      // Sparkle arp every other step.
      if (musicStep % 2 === 0) {
        const a = ctx.createOscillator(); const ag = ctx.createGain();
        a.type = 'triangle'; a.frequency.value = ARP[(musicStep / 2 | 0) % ARP.length] * 2;
        ag.gain.setValueAtTime(0.05, t); ag.gain.exponentialRampToValueAtTime(0.001, t + stepDur() * 0.9);
        a.connect(ag); ag.connect(musicBus);
        a.start(t); a.stop(t + stepDur());
      }
      musicStep++;
      musicTimer = setTimeout(tick, stepDur() * 1000);
    };
    tick();
  }

  return {
    // Call from any user gesture (click / keydown) to unlock audio.
    unlock() { ensure(); if (ctx && ctx.state === 'suspended') ctx.resume(); },
    setMuted(m) {
      muted = m;
      if (master) master.gain.value = m ? 0 : volumes.master;
    },
    isMuted() { return muted; },
    setVolumes(v) {
      volumes = { ...volumes, ...v };
      if (master) master.gain.value = muted ? 0 : volumes.master;
      if (sfx) sfx.gain.value = volumes.sfx;
      if (musicBus) musicBus.gain.value = volumes.music;
    },
    getVolumes() { return { ...volumes }; },
    // rpm 0..1, speed01 0..1, drifting bool, offroad bool.
    engine(rpm, speed01, drifting, boosting) {
      if (!ctx || muted) return;
      const t = ctx.currentTime;
      const base = 55 + rpm * 190 + (boosting ? 40 : 0);
      engineOsc1.frequency.setTargetAtTime(base, t, 0.05);
      engineOsc2.frequency.setTargetAtTime(base * 1.5, t, 0.05);
      engineFilter.frequency.setTargetAtTime(300 + rpm * 2400, t, 0.05);
      engineGain.gain.setTargetAtTime(0.02 + speed01 * 0.06 + (drifting ? 0.02 : 0), t, 0.08);
      skidGain.gain.setTargetAtTime(drifting ? 0.12 : 0, t, 0.06);
      skidFilter.frequency.setTargetAtTime(700 + rpm * 900, t, 0.05);
    },
    engineOff() {
      if (!ctx) return;
      const t = ctx.currentTime;
      engineGain.gain.setTargetAtTime(0, t, 0.1);
      skidGain.gain.setTargetAtTime(0, t, 0.1);
    },
    // Final lap: the bassline tempo rises.
    setFinalLap(on) { musicTempo = on ? 132 : 112; },
    countBeep(final) {
      ensure();
      blip(final ? 880 : 440, final ? 0.5 : 0.18, 'square', 0.22);
    },
    pickup() { ensure(); blip(660, 0.12, 'sine', 0.25, 990); },
    boost() { ensure(); noiseBurst(0.5, 2400, 0.3, 'highpass'); blip(220, 0.4, 'sawtooth', 0.18, 880); },
    crash() { ensure(); noiseBurst(0.25, 300, 0.5); blip(90, 0.25, 'square', 0.3, 45); },
    scrape() { ensure(); noiseBurst(0.12, 1800, 0.12, 'bandpass'); },
    spin() { ensure(); blip(500, 0.6, 'sawtooth', 0.2, 120); },
    click() { ensure(); blip(700, 0.06, 'square', 0.15); },
    win() {
      ensure();
      [523, 659, 784, 1047].forEach((f, i) => setTimeout(() => blip(f, 0.3, 'triangle', 0.25), i * 130));
    },
    lose() {
      ensure();
      [392, 330, 262].forEach((f, i) => setTimeout(() => blip(f, 0.35, 'triangle', 0.2), i * 160));
    },
  };
}
