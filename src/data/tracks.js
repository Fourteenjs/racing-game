// tracks.js — six closed-loop 3D circuits for Neon Velocity (real-3D edition).
// A track is a closed Catmull-Rom spline over control points (x, z, y).
// The spline is sampled into a dense arc-length table: each sample carries a
// position, tangent, lateral normal and banking.
//
// ZERO OBSTACLES (Imam, 3 Dec 2026): nothing on the road ever hurts the
// player. No oil slicks, no EMP/laser gates, no spin-outs, no speed
// penalties from the track. The only track items are FUN helpers that
// reward the player: boost pads, nitro canisters and ramps.

import { mulberry32, clamp } from '../engine/math3.js';

export const ROAD_HALF = 7; // half-width of the road in world units

// ---------------------------------------------------------------- themes
export const THEMES = {
  coast: {
    name: 'Sunset Coast', skyTop: '#1b1040', skyMid: '#7b2d8b', skyLow: '#ff5e62',
    sun: ['#ffd319', '#ff2975'], sunDir: [-0.45, 0.32, -0.8], ground: '#241040',
    roadA: '#2a2a3a', roadB: '#262634', kerbA: '#ff2e88', kerbB: '#e8e8f0',
    lane: '#7df9ff', fog: [0.11, 0.06, 0.25], fogNear: 240, fogFar: 950,
    guardrail: '#ff2e88', particle: 'dust', particleColor: '#ffd319', grip: 1.0,
    scenery: 'palm', ambient: '#5a3a8a',
  },
  city: {
    name: 'Neon Metropolis', skyTop: '#0b1030', skyMid: '#232a6e', skyLow: '#c7245c',
    sun: ['#ff9a3d', '#ff2975'], sunDir: [0.5, 0.3, -0.75], ground: '#0d0d1f',
    roadA: '#23232e', roadB: '#1e1e28', kerbA: '#00e5ff', kerbB: '#ff2e88',
    lane: '#ffe95c', fog: [0.05, 0.06, 0.19], fogNear: 220, fogFar: 850,
    guardrail: '#00e5ff', particle: 'dust', particleColor: '#00e5ff', grip: 1.0,
    scenery: 'city', ambient: '#3a4a9a',
  },
  volcano: {
    name: 'Volcano Ridge', skyTop: '#160a12', skyMid: '#4a1030', skyLow: '#c22e2e',
    sun: ['#ff5a1f', '#ffcf3d'], sunDir: [-0.3, 0.4, -0.85], ground: '#1c0a10',
    roadA: '#2b2226', roadB: '#251d21', kerbA: '#ff7a2a', kerbB: '#3a2a2a',
    lane: '#ffb35c', fog: [0.16, 0.04, 0.07], fogNear: 200, fogFar: 800,
    guardrail: '#ff7a2a', particle: 'ash', particleColor: '#ff8a3d', grip: 0.97,
    scenery: 'volcano', ambient: '#6a2a3a',
  },
  dock: {
    name: 'Cyber Dockyard', skyTop: '#0a1420', skyMid: '#123a4a', skyLow: '#ff7a3d',
    sun: ['#ffd319', '#00e5ff'], sunDir: [0.55, 0.35, -0.7], ground: '#0a1418',
    roadA: '#24262e', roadB: '#1f212a', kerbA: '#00e5ff', kerbB: '#ffd319',
    lane: '#7df9ff', fog: [0.05, 0.09, 0.13], fogNear: 220, fogFar: 850,
    guardrail: '#00e5ff', particle: 'dust', particleColor: '#ffd319', grip: 1.0,
    scenery: 'dock', ambient: '#2a4a5a',
  },
  cavern: {
    name: 'Crystal Cavern', skyTop: '#0a0618', skyMid: '#1c1040', skyLow: '#5b2d8b',
    sun: ['#b45cff', '#00e5ff'], sunDir: [0.0, 0.5, -0.9], ground: '#0d0818',
    roadA: '#262034', roadB: '#211b2e', kerbA: '#b45cff', kerbB: '#00e5ff',
    lane: '#e0aaff', fog: [0.05, 0.03, 0.12], fogNear: 180, fogFar: 700,
    guardrail: '#b45cff', particle: 'spark', particleColor: '#b45cff', grip: 0.85,
    scenery: 'cavern', ambient: '#4a2a7a',
  },
  orbital: {
    name: 'Orbital Skyway', skyTop: '#02020a', skyMid: '#0a1030', skyLow: '#232a6e',
    sun: ['#7df9ff', '#ff2975'], sunDir: [-0.2, 0.55, -0.8], ground: '#02020c',
    roadA: '#2a2a4a', roadB: '#22223e', kerbA: '#7df9ff', kerbB: '#ff2e88',
    lane: '#7df9ff', fog: [0.02, 0.03, 0.12], fogNear: 260, fogFar: 1000,
    guardrail: '#7df9ff', particle: 'spark', particleColor: '#7df9ff', grip: 1.02,
    scenery: 'orbital', ambient: '#2a3a7a',
  },
};

// ------------------------------------------------------------ track shapes
// Control points: [x, z, y]. Spacing ~350-550 units; loops ~4,500-5,500 long.
const SHAPES = {
  coast: [
    [0, 0, 0], [420, -120, 6], [760, -420, 14], [820, -820, 10], [560, -1080, 2],
    [120, -1120, 0], [-260, -980, 4], [-520, -680, 12], [-560, -280, 8], [-320, -60, 2],
  ],
  city: [
    [0, 0, 0], [380, -60, 0], [700, -260, 0], [760, -640, 0], [520, -900, 0],
    [120, -940, 0], [-240, -820, 0], [-520, -560, 0], [-540, -180, 0], [-280, 40, 0],
  ],
  volcano: [
    [0, 0, 0], [360, -200, 22], [640, -520, 48], [620, -880, 30], [300, -1080, 12],
    [-80, -1020, 26], [-420, -820, 52], [-560, -460, 38], [-380, -160, 16], [-140, -40, 6],
  ],
  dock: [
    [0, 0, 0], [420, -80, 0], [780, -300, 0], [820, -700, 0], [560, -960, 0],
    [140, -1000, 0], [-260, -860, 0], [-540, -560, 0], [-500, -160, 0], [-260, 20, 0],
  ],
  cavern: [
    [0, 0, 0], [340, -160, -8], [620, -460, -20], [600, -820, -10], [280, -1020, -4],
    [-100, -960, -16], [-400, -740, -24], [-520, -400, -12], [-340, -140, -6], [-120, -30, -2],
  ],
  orbital: [
    [0, 0, 60], [400, -140, 90], [720, -440, 120], [700, -840, 90], [380, -1060, 70],
    [-40, -1080, 100], [-380, -900, 130], [-540, -560, 100], [-420, -200, 75], [-180, -40, 65],
  ],
};

// Branching alternate routes: inside [s0, s1] (fractions of track length) the
// road widens on `side` by extraWidth; cars in the widened lane travel the
// chord and gain a speed bonus. A shortcut, not a trap.
const BRANCHES = {
  dock: [{ s0: 0.30, s1: 0.52, side: 1, extraWidth: 9, bonus: 1.28, name: 'CONTAINER SHORTCUT' }],
  cavern: [{ s0: 0.55, s1: 0.78, side: -1, extraWidth: 8, bonus: 1.22, name: 'CRYSTAL CUT-THROUGH' }],
  orbital: [{ s0: 0.18, s1: 0.40, side: 1, extraWidth: 8, bonus: 1.25, name: 'SKY LANE' }],
};

export const TRACKS = Object.keys(SHAPES).map((id, i) => ({
  id,
  name: THEMES[id].name,
  theme: id,
  points: SHAPES[id],
  seed: 1234 + i * 777,
  branches: BRANCHES[id] || [],
  laps: 3,
  difficulty: i + 1,
  par: 62 + i * 4,
  desc: {
    coast: 'Wide coastal sweepers under neon palms. Learn to drift here.',
    city: 'Dense downtown circuit. Tight 90° corners, hologram tunnels, wet asphalt.',
    volcano: 'Narrow cliff road over lava. Extreme hairpins, falling ash.',
    dock: 'Container port with a branching road: safe wide lane or a speedy shortcut.',
    cavern: 'Underground crystal cave. Slippery surface, glowing crystals.',
    orbital: 'FINAL BOSS TRACK. Floating space highway, glowing road, big ramps.',
  }[id],
}));

export function trackById(id) {
  return TRACKS.find((t) => t.id === id) || TRACKS[0];
}

// ------------------------------------------------------- Catmull-Rom spline
function catmullRom(p0, p1, p2, p3, t) {
  const t2 = t * t, t3 = t2 * t;
  const out = [0, 0, 0];
  for (let i = 0; i < 3; i++) {
    out[i] = 0.5 * (
      2 * p1[i]
      + (-p0[i] + p2[i]) * t
      + (2 * p0[i] - 5 * p1[i] + 4 * p2[i] - p3[i]) * t2
      + (-p0[i] + 3 * p1[i] - 3 * p2[i] + p3[i]) * t3
    );
  }
  return out;
}

// Build the dense arc-length sample table for a track.
export class TrackSpline {
  constructor(track) {
    this.track = track;
    this.theme = THEMES[track.theme];
    // Control points are authored [x, z, y] (plan view + elevation);
    // convert to world [x, y, z] before splining.
    const pts = track.points.map((p) => [p[0], p[2], p[1]]);
    const n = pts.length;
    // Dense raw samples first.
    const raw = [];
    const SEG = 40;
    for (let i = 0; i < n; i++) {
      const p0 = pts[(i - 1 + n) % n], p1 = pts[i], p2 = pts[(i + 1) % n], p3 = pts[(i + 2) % n];
      for (let j = 0; j < SEG; j++) raw.push(catmullRom(p0, p1, p2, p3, j / SEG));
    }
    // Arc-length resample at ~8 unit steps.
    this.samples = [];
    let acc = 0;
    let prev = raw[0];
    this.samples.push({ pos: prev, s: 0 });
    for (let i = 1; i <= raw.length; i++) {
      const p = raw[i % raw.length];
      const d = Math.hypot(p[0] - prev[0], p[1] - prev[1], p[2] - prev[2]);
      acc += d;
      if (acc >= 8) {
        this.samples.push({ pos: p, s: this.samples[this.samples.length - 1].s + acc });
        acc = 0;
      }
      prev = p;
    }
    this.length = this.samples[this.samples.length - 1].s + acc;
    const N = this.samples.length;
    // Tangent / normal / banking per sample.
    for (let i = 0; i < N; i++) {
      const a = this.samples[(i - 1 + N) % N].pos;
      const b = this.samples[(i + 1) % N].pos;
      let tan = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      const tl = Math.hypot(tan[0], tan[1], tan[2]) || 1;
      tan = [tan[0] / tl, tan[1] / tl, tan[2] / tl];
      // Lateral normal: perpendicular to tangent in the XZ plane.
      let nor = [-tan[2], 0, tan[0]];
      const nl = Math.hypot(nor[0], nor[2]) || 1;
      nor = [nor[0] / nl, 0, nor[2] / nl];
      this.samples[i].tan = tan;
      this.samples[i].nor = nor;
      // Banking from curvature: angle between consecutive tangents.
      const c = this.samples[(i + 2) % N].pos;
      const t2 = [c[0] - b[0], c[1] - b[1], c[2] - b[2]];
      const cross = tan[0] * t2[2] - tan[2] * t2[0];
      this.samples[i].bank = clamp(cross * 0.5, -0.22, 0.22);
      this.samples[i].curv = cross;
    }
    this.step = this.length / N; // mean sample spacing, for at()
  }

  // Sample at arc distance s (wraps). Returns {pos, tan, nor, bank, curv, index}.
  at(s) {
    const L = this.length;
    let x = ((s % L) + L) % L;
    const step = this.step || 8;
    const fi = x / step;
    const i0 = Math.floor(fi) % this.samples.length;
    const i1 = (i0 + 1) % this.samples.length;
    const t = fi - Math.floor(fi);
    const a = this.samples[i0], b = this.samples[i1];
    const lerp3 = (u, v) => [u[0] + (v[0] - u[0]) * t, u[1] + (v[1] - u[1]) * t, u[2] + (v[2] - u[2]) * t];
    return {
      pos: lerp3(a.pos, b.pos), tan: lerp3(a.tan, b.tan), nor: lerp3(a.nor, b.nor),
      bank: a.bank + (b.bank - a.bank) * t, curv: a.curv + (b.curv - a.curv) * t,
      index: i0,
    };
  }

  // World position of a point at arc distance s and lateral offset d.
  pointAt(s, d, yOff = 0) {
    const sm = this.at(s);
    return [
      sm.pos[0] + sm.nor[0] * d,
      sm.pos[1] + yOff,
      sm.pos[2] + sm.nor[2] * d,
    ];
  }

  // Heading (yaw) of the track at arc distance s.
  yawAt(s) {
    const sm = this.at(s);
    return Math.atan2(sm.tan[0], sm.tan[2]);
  }

  // Branch zone covering arc distance s, or null.
  branchAt(s) {
    const f = (((s % this.length) + this.length) % this.length) / this.length;
    for (const b of this.track.branches || []) {
      if (f >= b.s0 && f <= b.s1) return b;
    }
    return null;
  }
}

// ------------------------------------------------------------ difficulty
// AI difficulty only scales rival speed and mistakes now — there are no
// hazards left to scale.
export const DIFFICULTY = {
  rookie: { name: 'Rookie', speed: 0.86, mistakes: 0.25, label: 'EASY' },
  pro: { name: 'Pro', speed: 0.94, mistakes: 0.1, label: 'NORMAL' },
  ace: { name: 'Ace', speed: 1.0, mistakes: 0.02, label: 'HARD' },
};

// ------------------------------------------------------------ fun helpers
// The ONLY track items: boost pads, nitro canisters and ramps. All of them
// reward the player; none of them can hurt. Deterministic per track seed.
export function generateHelpers(track) {
  const rng = mulberry32(track.seed + 99);
  const spline = new TrackSpline(track);
  const L = spline.length;
  const items = [];
  const place = (kind, count, minGap) => {
    let tries = 0;
    let placed = 0;
    while (placed < count && tries < count * 40) {
      tries++;
      const s = 150 + rng() * (L - 300);
      if (items.some((it) => Math.abs(it.s - s) < minGap)) continue;
      items.push({ kind, s, d: (rng() * 2 - 1) * (ROAD_HALF - 2.5), seed: rng() });
      placed++;
    }
  };
  place('pad', 14, 200);
  place('canister', 12, 240);
  place('ramp', 4, 600);
  items.sort((a, b) => a.s - b.s);
  return items;
}
