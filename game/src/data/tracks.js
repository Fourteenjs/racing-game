// Track data for Neon Velocity — Ultimate Edition.
// Six closed-loop circuits, built deterministically from section lists.
// A track is a list of segments; each segment is 200 world units long and
// carries a curve, an elevation (y), a theme, roadside sprites and items.
// No randomness at runtime: every placement comes from mulberry32(track.seed).

export const SEG_LEN = 200;
export const ROAD_HALF = 2000; // half-width of the road in world units

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------- themes
export const THEMES = {
  coast: {
    name: 'Sunset Coast',
    sky: ['#1b1040', '#7b2d8b', '#ff5e62', '#ffb35c'],
    sun: ['#ffd319', '#ff2975'],
    sunY: 0.42,
    ground: '#241040',
    roadA: '#2a2a3a', roadB: '#262634',
    rumbleA: '#ff2e88', rumbleB: '#e8e8f0',
    lane: '#7df9ff',
    fog: 'rgba(27,16,64,0.55)',
    mountains: ['#3b1d5e', '#2a1445'],
    sprites: ['palm', 'palm', 'rock'],
    particle: 'dust',
    particleColor: '#ffd319',
    guardrail: '#ff2e88',
    tunnel: false,
    grip: 1.0,
  },
  city: {
    name: 'Neon Metropolis',
    sky: ['#0b1030', '#232a6e', '#c7245c', '#ff7a3d'],
    sun: ['#ff9a3d', '#ff2975'],
    sunY: 0.38,
    ground: '#0d0d1f',
    roadA: '#23232e', roadB: '#1e1e28',
    rumbleA: '#00e5ff', rumbleB: '#ff2e88',
    lane: '#ffe95c',
    fog: 'rgba(11,16,48,0.6)',
    mountains: ['#1c2450', '#121636'],
    sprites: ['building', 'billboard', 'building', 'pylon'],
    particle: 'dust',
    particleColor: '#00e5ff',
    guardrail: '#00e5ff',
    tunnel: true,
    grip: 1.0,
  },
  volcano: {
    name: 'Volcano Ridge',
    sky: ['#160a12', '#4a1030', '#c22e2e', '#ff7a2a'],
    sun: ['#ff5a1f', '#ffcf3d'],
    sunY: 0.45,
    ground: '#1c0a10',
    roadA: '#2b2226', roadB: '#251d21',
    rumbleA: '#ff7a2a', rumbleB: '#3a2a2a',
    lane: '#ffb35c',
    fog: 'rgba(40,10,16,0.6)',
    mountains: ['#3d1220', '#2a0c16'],
    sprites: ['pine', 'rock', 'pine', 'lava'],
    particle: 'ash',
    particleColor: '#ff8a3d',
    guardrail: '#ff7a2a',
    tunnel: false,
    grip: 1.0,
  },
  dock: {
    name: 'Cyber Dockyard',
    sky: ['#0a1420', '#123a4a', '#ff7a3d', '#ffb35c'],
    sun: ['#ffd319', '#00e5ff'],
    sunY: 0.4,
    ground: '#0a1218',
    roadA: '#262a30', roadB: '#20242a',
    rumbleA: '#ffd319', rumbleB: '#1c1c22',
    lane: '#7df9ff',
    fog: 'rgba(10,20,32,0.6)',
    mountains: ['#12283a', '#0b1a28'],
    sprites: ['container', 'crane', 'container', 'pylon'],
    particle: 'dust',
    particleColor: '#ffd319',
    guardrail: '#ffd319',
    tunnel: false,
    grip: 1.0,
  },
  cavern: {
    name: 'Crystal Cavern',
    sky: ['#060a1e', '#12204a', '#3d2d8b', '#7b2d8b'],
    sun: ['#7df9ff', '#b45cff'],
    sunY: 0.35,
    ground: '#070a18',
    roadA: '#22263a', roadB: '#1d2133',
    rumbleA: '#b45cff', rumbleB: '#2a2a3a',
    lane: '#7df9ff',
    fog: 'rgba(6,10,30,0.7)',
    mountains: ['#18224a', '#0e1430'],
    sprites: ['crystal', 'pillar', 'crystal', 'rock'],
    particle: 'dust',
    particleColor: '#b45cff',
    guardrail: '#b45cff',
    tunnel: true,
    grip: 0.85, // slippery: traction -15%
  },
  orbital: {
    name: 'Orbital Skyway',
    sky: ['#02020a', '#0a1030', '#3d2d8b', '#ff2975'],
    sun: ['#7df9ff', '#ff2975'],
    sunY: 0.3,
    ground: '#020208',
    roadA: '#1e2a44', roadB: '#182238',
    rumbleA: '#7df9ff', rumbleB: '#ff2975',
    lane: '#ffffff',
    fog: 'rgba(2,2,10,0.5)',
    mountains: ['#0e1430', '#080c20'],
    sprites: ['pylon', 'crystal', 'pylon', 'rock'],
    particle: 'dust',
    particleColor: '#ffffff',
    guardrail: '#7df9ff',
    tunnel: false,
    grip: 1.0,
  },
};

// ------------------------------------------------------------ track defs
// sections: { n (segments), curve (-6..6), climb (total y change),
//             fork?: true (branching road), tunnel?: true, items? }
// items are placed by the builder with the track seed.
export const TRACKS = [
  {
    id: 'coast', name: 'Sunset Coast', theme: 'coast', seed: 101,
    difficulty: 1, laps: 3, par: 62,
    desc: 'Wide coastal sweepers under neon palms. Learn to drift here.',
    sections: [
      { n: 40, curve: 0, climb: 0 },
      { n: 30, curve: 2, climb: 30 },
      { n: 30, curve: -2, climb: -30 },
      { n: 25, curve: 4, climb: 10 },
      { n: 25, curve: -4, climb: -10 },
      { n: 30, curve: 1, climb: 20 },
      { n: 30, curve: -1, climb: -20 },
    ],
  },
  {
    id: 'city', name: 'Neon Metropolis', theme: 'city', seed: 202,
    difficulty: 2, laps: 3, par: 66,
    desc: 'Dense downtown circuit. Tight 90° corners, hologram tunnels, wet asphalt.',
    sections: [
      { n: 25, curve: 0, climb: 0, tunnel: true },
      { n: 20, curve: 5, climb: 0 },
      { n: 20, curve: -5, climb: 0 },
      { n: 25, curve: 0, climb: 15, tunnel: true },
      { n: 20, curve: 6, climb: 0 },
      { n: 20, curve: -6, climb: 0 },
      { n: 20, curve: 3, climb: -15 },
      { n: 20, curve: -3, climb: 0 },
    ],
  },
  {
    id: 'volcano', name: 'Volcano Ridge', theme: 'volcano', seed: 303,
    difficulty: 3, laps: 3, par: 72,
    desc: 'Narrow cliff road over lava. Extreme hairpins, falling ash, no guardrails in places.',
    sections: [
      { n: 30, curve: 0, climb: 40 },
      { n: 20, curve: 6, climb: 30 },
      { n: 20, curve: -6, climb: -20 },
      { n: 15, curve: 8, climb: 20 },
      { n: 15, curve: -8, climb: -30 },
      { n: 25, curve: 2, climb: 40 },
      { n: 20, curve: -4, climb: -40 },
      { n: 15, curve: 5, climb: 10 },
    ],
  },
  {
    id: 'dock', name: 'Cyber Dockyard', theme: 'dock', seed: 404,
    difficulty: 3, laps: 3, par: 74,
    desc: 'Container port with a branching road: safe wide lane or a risky narrow shortcut.',
    sections: [
      { n: 30, curve: 0, climb: 0 },
      { n: 25, curve: 3, climb: 10, fork: true },
      { n: 25, curve: -3, climb: -10 },
      { n: 20, curve: 0, climb: 0, fork: true },
      { n: 25, curve: 5, climb: 0 },
      { n: 25, curve: -5, climb: 0 },
      { n: 20, curve: 2, climb: 10 },
    ],
  },
  {
    id: 'cavern', name: 'Crystal Cavern', theme: 'cavern', seed: 505,
    difficulty: 4, laps: 3, par: 78,
    desc: 'Underground crystal cave. Slippery surface, crystal pillars to dodge.',
    sections: [
      { n: 25, curve: 0, climb: 0, tunnel: true },
      { n: 25, curve: 4, climb: 20, tunnel: true },
      { n: 25, curve: -4, climb: -20, tunnel: true },
      { n: 20, curve: 6, climb: 10, tunnel: true },
      { n: 20, curve: -6, climb: -10, tunnel: true },
      { n: 25, curve: 2, climb: 0, tunnel: true },
      { n: 20, curve: -2, climb: 0, tunnel: true },
    ],
  },
  {
    id: 'orbital', name: 'Orbital Skyway', theme: 'orbital', seed: 606,
    difficulty: 5, laps: 3, par: 84,
    desc: 'FINAL BOSS TRACK. Floating space highway, glowing transparent road, ramps and moving lasers.',
    sections: [
      { n: 30, curve: 0, climb: 0 },
      { n: 20, curve: 3, climb: 50 },
      { n: 20, curve: -3, climb: -50 },
      { n: 20, curve: 5, climb: 30 },
      { n: 20, curve: -5, climb: -30 },
      { n: 15, curve: 0, climb: 0 },
      { n: 25, curve: 4, climb: 40 },
      { n: 20, curve: -4, climb: -40 },
    ],
  },
];

// ---------------------------------------------------------- build a track
// Returns { def, theme, segments, length, totalLength }.
// Segment: { index, curve, y1, y2, z1, z2, fork, tunnel, sprites[], items[], color }
// sprites: { kind, offset (world x from center, in road half-widths), scale }
// items: { type: 'boost'|'nitro'|'oil'|'emp'|'ramp', offset, on }
export function buildTrack(def) {
  const theme = THEMES[def.theme];
  const rnd = mulberry32(def.seed);
  const segments = [];
  let y = 0;
  let z = 0;
  let idx = 0;
  for (const sec of def.sections) {
    const dy = sec.n > 0 ? sec.climb / sec.n : 0;
    for (let i = 0; i < sec.n; i++) {
      const y1 = y;
      y += dy;
      const seg = {
        index: idx,
        curve: sec.curve,
        y1, y2: y,
        z1: z, z2: z + SEG_LEN,
        fork: !!sec.fork,
        tunnel: !!(sec.tunnel || theme.tunnel) && (i % 3 === 0),
        sprites: [],
        items: [],
        dark: (idx % 2) === 0,
      };
      z += SEG_LEN;
      idx++;
      segments.push(seg);
    }
  }
  const total = segments.length;

  // Roadside sprites: deterministic, one per few segments so big sprites
  // (billboards, buildings) never stack on top of each other.
  for (let i = 4; i < total - 4; i += 3) {
    const seg = segments[i];
    if (rnd() < 0.5) {
      const kind = theme.sprites[Math.floor(rnd() * theme.sprites.length)];
      const side = rnd() < 0.5 ? -1 : 1;
      seg.sprites.push({ kind, offset: side * (1.6 + rnd() * 2.2), scale: 0.8 + rnd() * 0.7 });
    }
  }

  // Items: boost pads, nitro canisters, oil slicks; ramps + EMP on later tracks.
  const place = (type, every, jitter) => {
    for (let i = 18; i < total - 10; i += every) {
      const at = Math.min(total - 6, i + Math.floor(rnd() * jitter));
      segments[at].items.push({ type, offset: (rnd() * 1.4 - 0.7), on: true });
    }
  };
  place('boost', 26, 8);
  place('nitro', 22, 8);
  place('oil', 30, 10);
  if (def.difficulty >= 3) place('ramp', 46, 10);
  if (def.difficulty >= 4) {
    for (let i = 30; i < total - 10; i += 52) {
      segments[i].items.push({ type: 'emp', offset: 0, on: true });
    }
  }
  // Never put items on the start/finish straight.
  for (let i = 0; i < 8; i++) segments[i].items = [];

  return { def, theme, segments, length: total * SEG_LEN, totalSegments: total };
}

export function trackById(id) {
  return TRACKS.find((t) => t.id === id) || TRACKS[0];
}
