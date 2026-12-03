// Track definitions + closed Catmull-Rom spline sampling for Neon Velocity.
// Original track layouts designed for this entry. All geometry is generated
// deterministically from the control points below — no randomness at runtime.

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Closed Catmull-Rom sample: returns array of {x, y, tx, ty (unit tangent),
// nx, ny (unit left normal), dist (cumulative distance)}.
export function sampleLoop(points, samplesPerSeg = 40) {
  const n = points.length;
  const raw = [];
  for (let i = 0; i < n; i++) {
    const p0 = points[(i - 1 + n) % n];
    const p1 = points[i];
    const p2 = points[(i + 1) % n];
    const p3 = points[(i + 2) % n];
    for (let j = 0; j < samplesPerSeg; j++) {
      const t = j / samplesPerSeg;
      const t2 = t * t;
      const t3 = t2 * t;
      const x =
        0.5 *
        (2 * p1[0] +
          (-p0[0] + p2[0]) * t +
          (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 +
          (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3);
      const y =
        0.5 *
        (2 * p1[1] +
          (-p0[1] + p2[1]) * t +
          (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 +
          (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3);
      raw.push({ x, y });
    }
  }
  // Tangents + cumulative distance.
  const pts = raw.map((p, i) => {
    const a = raw[(i - 1 + raw.length) % raw.length];
    const b = raw[(i + 1) % raw.length];
    let tx = b.x - a.x;
    let ty = b.y - a.y;
    const len = Math.hypot(tx, ty) || 1;
    tx /= len; ty /= len;
    return { x: p.x, y: p.y, tx, ty, nx: -ty, ny: tx, dist: 0 };
  });
  let total = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    total += Math.hypot(b.x - a.x, b.y - a.y);
    b.dist = total;
  }
  pts.totalLength = total;
  return pts;
}

export const TRACKS = [
  {
    id: 'sunset-coast',
    name: 'Sunset Coast',
    tagline: 'Wide beach sweepers · gentle curves · perfect first race',
    difficulty: 1,
    width: 116,
    laps: 3,
    seed: 101,
    theme: {
      ground: '#1d2b4a', groundAlt: '#223354', sand: '#c9a86a',
      road: '#33354a', roadEdge: '#f2f2f2', curbA: '#ff5d73', curbB: '#ffffff',
      accent: '#ffb347', sky: ['#2b1055', '#7597de'],
    },
    points: [
      [420, 300], [700, 210], [1080, 190], [1460, 230], [1780, 320],
      [1980, 520], [1960, 820], [1780, 1080], [1420, 1180], [1080, 1120],
      [760, 1180], [460, 1080], [280, 820], [300, 540],
    ],
  },
  {
    id: 'neon-city',
    name: 'Neon City',
    tagline: 'Tight 90° corners · neon canyons · brake late or lose',
    difficulty: 2,
    width: 96,
    laps: 3,
    seed: 202,
    theme: {
      ground: '#0d0d1f', groundAlt: '#12122a', sand: '#3a3f66',
      road: '#23233a', roadEdge: '#e8e8ff', curbA: '#00e5ff', curbB: '#ff2fb3',
      accent: '#00e5ff', sky: ['#050514', '#1b1b3a'],
    },
    points: [
      [480, 360], [900, 260], [1320, 300], [1620, 260], [1880, 480],
      [1840, 820], [1560, 900], [1500, 1120], [1080, 1140], [900, 900],
      [560, 940], [420, 1140], [300, 760], [340, 520],
    ],
  },
  {
    id: 'volcano-ridge',
    name: 'Volcano Ridge',
    tagline: 'Narrow cliff hairpins · lava glow · one mistake costs the race',
    difficulty: 3,
    width: 82,
    laps: 3,
    seed: 303,
    theme: {
      ground: '#241016', groundAlt: '#2e141b', sand: '#4a2c1a',
      road: '#2e2a33', roadEdge: '#ffd27a', curbA: '#ff7a1a', curbB: '#ffe9a8',
      accent: '#ff7a1a', sky: ['#1a0505', '#4a0f0f'],
    },
    points: [
      [520, 420], [860, 240], [1240, 300], [1580, 220], [1900, 420],
      [1860, 700], [1600, 780], [1660, 1060], [1240, 1160], [980, 960],
      [620, 1080], [420, 900], [620, 720], [340, 620],
    ],
  },
];

// Build runtime data for a track: sampled loop + deterministic decorations,
// nitro pickups, oil slicks and boost pads placed by track progress (0..1).
export function buildTrack(def) {
  const loop = sampleLoop(def.points, 48);
  const total = loop.totalLength;
  const rng = mulberry32(def.seed);
  const at = (s, lat = 0) => {
    const d = ((s % 1) + 1) % 1 * total;
    let lo = 0;
    let hi = loop.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (loop[mid].dist < d) lo = mid + 1; else hi = mid;
    }
    const p = loop[Math.max(0, lo - 1)];
    return { x: p.x + p.nx * lat, y: p.y + p.ny * lat, angle: Math.atan2(p.ty, p.tx) };
  };
  const decorations = [];
  for (let i = 0; i < 90; i++) {
    const s = rng();
    const side = rng() < 0.5 ? -1 : 1;
    const off = def.width / 2 + 40 + rng() * 260;
    const p = at(s, side * off);
    decorations.push({ x: p.x, y: p.y, kind: rng(), size: 0.7 + rng() * 0.9, rot: rng() * Math.PI * 2 });
  }
  const nitro = [0.12, 0.38, 0.62, 0.85].map((s) => ({ s, lat: (rng() - 0.5) * def.width * 0.5, taken: false, timer: 0 }));
  const oil = [0.25, 0.55, 0.78].map((s) => ({ s, lat: (rng() - 0.5) * def.width * 0.45 }));
  const boost = [0.05, 0.47, 0.72].map((s) => ({ s, lat: 0 }));
  return { def, loop, total, at, decorations, nitro, oil, boost };
}

// Nearest sample index to a point (coarse scan, fine for 60Hz with 672 samples
// when seeded from the previous index — we scan a window around the hint).
export function nearestIndex(loop, x, y, hint = 0) {
  const n = loop.length;
  let best = hint;
  let bestD = Infinity;
  const WINDOW = 60;
  for (let k = -WINDOW; k <= WINDOW; k++) {
    const i = (((hint + k) % n) + n) % n;
    const dx = loop[i].x - x;
    const dy = loop[i].y - y;
    const d = dx * dx + dy * dy;
    if (d < bestD) { bestD = d; best = i; }
  }
  // If the window search is suspiciously far, fall back to a full scan.
  if (bestD > 400 * 400) {
    for (let i = 0; i < n; i += 2) {
      const dx = loop[i].x - x;
      const dy = loop[i].y - y;
      const d = dx * dx + dy * dy;
      if (d < bestD) { bestD = d; best = i; }
    }
  }
  return best;
}
