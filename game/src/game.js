// NEON VELOCITY — Sunset Grand Prix. Original top-down arcade racer.
// Canvas 2D, no libraries, no network. Keyboard + mouse. Deterministic
// shot poses (?shot=) and autopilot (?auto=1) for headless testing.

import { TRACKS, buildTrack, nearestIndex, mulberry32 } from './tracks.js';
import { Sound } from './audio.js';

export const W = 960;
export const H = 600;

const RIVALS = [
  { name: 'VEX', color: '#ff4d6d', skill: 0.97 },
  { name: 'NOVA', color: '#ffd60a', skill: 0.93 },
  { name: 'ORION', color: '#52ffa8', skill: 0.9 },
  { name: 'LUNA', color: '#c77dff', skill: 0.86 },
  { name: 'BLAZE', color: '#ff8500', skill: 0.82 },
];

const POINTS = [10, 8, 6, 4, 2, 1];
const PRIZES = [500, 350, 250, 150, 100, 60];

const UPGRADES = {
  engine: { name: 'Engine', desc: '+8% top speed, +6% accel per level', costs: [400, 800, 1400], max: 3 },
  tires: { name: 'Grip Tires', desc: '+10% steering, less off-track slide', costs: [300, 600, 1000], max: 3 },
  nitro: { name: 'Nitro Tank', desc: 'Longer boost: 1.6s → 2.2s → 2.8s', costs: [350, 700], max: 2 },
};

function loadProfile() {
  try {
    const raw = localStorage.getItem('neon-velocity-profile');
    if (raw) {
      const p = JSON.parse(raw);
      return {
        credits: p.credits | 0,
        upgrades: { engine: p.upgrades?.engine | 0, tires: p.upgrades?.tires | 0, nitro: p.upgrades?.nitro | 0 },
        best: p.best || {},
        wins: p.wins | 0,
        champs: p.champs | 0,
      };
    }
  } catch { /* fresh profile */ }
  return { credits: 200, upgrades: { engine: 0, tires: 0, nitro: 0 }, best: {}, wins: 0, champs: 0 };
}

function saveProfile(p) {
  try { localStorage.setItem('neon-velocity-profile', JSON.stringify(p)); } catch { /* storage unavailable */ }
}

function fmtTime(ms) {
  if (ms == null) return '--:--.---';
  const m = Math.floor(ms / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  const mm = Math.floor(ms % 1000);
  return `${m}:${String(s).padStart(2, '0')}.${String(mm).padStart(3, '0')}`;
}

export function createGame(canvas) {
  const ctx = canvas.getContext('2d');
  const sound = new Sound();
  const profile = loadProfile();
  const keys = {};
  const buttons = []; // {x,y,w,h,action} in canvas coords, rebuilt each render
  const particles = [];

  let screen = 'title'; // title | garage | countdown | race | results | champ
  let trackIdx = 0;
  let track = buildTrack(TRACKS[0]);
  let cars = [];
  let raceTime = 0;
  let countdownT = 0;
  let countdownStep = -1;
  let paused = false;
  let champ = null; // {raceIdx, standings: {name: points}}
  let results = null; // {rows: [{car, time}], credits}
  let message = null; // {text, until}
  let cam = { x: 0, y: 0 };
  let autopilot = new URLSearchParams(location.search).get('auto') === '1';
  let rng = mulberry32(7);
  let frame = 0;

  function trackStats() {
    const up = profile.upgrades;
    return {
      maxSpeed: 335 * (1 + 0.08 * up.engine),
      accel: 265 * (1 + 0.06 * up.engine),
      steer: 2.55 * (1 + 0.1 * up.tires),
      boostDur: [1.6, 2.2, 2.8][up.nitro],
      offroad: 0.45 + 0.08 * up.tires,
    };
  }

  function makeCar(def, isPlayer, gridSlot) {
    const start = track.at(0, 0);
    const back = 46 + Math.floor(gridSlot / 2) * 44;
    const lat = gridSlot % 2 === 0 ? -22 : 22;
    const p = track.at(-back / track.total, lat);
    return {
      name: def.name, color: def.color, isPlayer,
      skill: def.skill ?? 1,
      x: p.x, y: p.y, angle: start.angle,
      speed: 0, vx: 0, vy: 0,
      prog: -back, prevD: 0, hint: 0,
      lap: 1, lapStart: 0, lastLap: null, bestLap: null,
      finished: false, finishTime: null,
      nitro: isPlayer ? 50 : 0, boost: 0, oil: 0, spin: 0,
      offroad: false, wallHit: 0, aiOffset: (mulberry32(99 + gridSlot)() - 0.5) * track.def.width * 0.4,
      place: gridSlot + 1,
    };
  }

  function startRace(idx, championship) {
    trackIdx = idx;
    track = buildTrack(TRACKS[idx]);
    rng = mulberry32(track.def.seed);
    particles.length = 0;
    const order = [...RIVALS];
    // Player starts last (6th) — the comeback is the fun.
    cars = [...order.map((r, i) => makeCar(r, false, i)), makeCar({ name: 'YOU', color: '#22d3ee', skill: 1 }, true, 5)];
    raceTime = 0;
    countdownT = 3.2;
    countdownStep = 4;
    paused = false;
    results = null;
    if (championship && !champ) champ = { raceIdx: 0, standings: {} };
    screen = 'countdown';
    sound.ensure();
    sound.startMusic();
  }

  function finishRace() {
    const rows = [...cars].sort((a, b) => (a.finishTime ?? Infinity) - (b.finishTime ?? Infinity));
    const player = cars.find((c) => c.isPlayer);
    const pos = rows.indexOf(player) + 1;
    let credits = PRIZES[pos - 1];
    if (player.bestLap && Object.values(cars).every((c) => !c.bestLap || c.bestLap >= player.bestLap)) credits += 50;
    profile.credits += credits;
    if (pos === 1) profile.wins++;
    const bestKey = track.def.id;
    if (player.bestLap && (!profile.best[bestKey] || player.bestLap < profile.best[bestKey])) profile.best[bestKey] = player.bestLap;
    if (champ) {
      champ.standings[player.name] = (champ.standings[player.name] || 0) + POINTS[pos - 1];
      rows.forEach((c, i) => {
        if (!c.isPlayer) champ.standings[c.name] = (champ.standings[c.name] || 0) + POINTS[i];
      });
    }
    saveProfile(profile);
    results = { rows, pos, credits, champDone: champ ? champ.raceIdx >= TRACKS.length - 1 : false };
    if (results.champDone) {
      const standings = Object.entries(champ.standings).sort((a, b) => b[1] - a[1]);
      if (standings[0][0] === 'YOU') {
        profile.credits += 800;
        profile.champs++;
        saveProfile(profile);
        results.champWin = true;
      }
      results.standings = standings;
    }
    sound.engineOff();
    sound.stopMusic();
    if (pos === 1) sound.win();
    screen = champ && results.champDone ? 'champ' : 'results';
  }

  function stepCar(c, dt, input) {
    if (c.finished) { c.speed *= 1 - 0.6 * dt; }
    const stats = trackStats();
    const ai = !c.isPlayer || autopilot;
    // --- steering target ---
    let steer = 0;
    let throttle = 1;
    let wantBoost = false;
    if (ai) {
      const look = 90 + Math.abs(c.speed) * 0.55;
      const ahead = track.at((c.prog + look) / track.total, c.aiOffset);
      const want = Math.atan2(ahead.y - c.y, ahead.x - c.x);
      let diff = want - c.angle;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      steer = Math.max(-1, Math.min(1, diff * 2.2));
      // Slow for sharp turns ahead.
      const ahead2 = track.at((c.prog + 260) / track.total, 0);
      const turn = Math.abs(((Math.atan2(ahead2.y - c.y, ahead2.x - c.x) - c.angle + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
      if (turn > 0.9 && Math.abs(c.speed) > 190) throttle = 0.55;
      if (c.nitro > 0 && Math.abs(diff) < 0.15 && Math.abs(c.speed) > 200) wantBoost = true;
    } else {
      steer = (input.left ? -1 : 0) + (input.right ? 1 : 0);
      throttle = input.up ? 1 : input.down ? -0.6 : 0;
      wantBoost = input.boost && c.nitro > 0;
    }
    if (c.spin > 0) {
      c.spin -= dt;
      c.angle += 9 * dt * (c.spin > 0.35 ? 1 : -1);
      steer = 0;
      throttle = 0;
    }
    // --- longitudinal ---
    const maxSpd = stats.maxSpeed * (c.boost > 0 ? 1.45 : 1) * (c.isPlayer ? 1 : c.skill * 1.02);
    if (throttle > 0) c.speed += stats.accel * throttle * dt * (c.offroad ? stats.offroad : 1);
    else if (throttle < 0) c.speed += stats.accel * 1.5 * throttle * dt;
    else c.speed -= Math.sign(c.speed) * Math.min(Math.abs(c.speed), 60 * dt);
    // Drag + off-road drag.
    c.speed -= c.speed * (c.offroad ? 0.55 : 0.12) * dt;
    if (c.speed > maxSpd) c.speed = Math.max(maxSpd, c.speed - 500 * dt);
    if (c.speed < -130) c.speed = -130;
    // --- boost ---
    if (wantBoost && c.boost <= 0) {
      c.boost = c.isPlayer ? stats.boostDur : 1.2;
      if (c.isPlayer) c.nitro = Math.max(0, c.nitro - 34);
      else c.nitro = 0;
      spawnParticles(c.x, c.y, 10, '#22d3ee');
    }
    if (c.boost > 0) c.boost -= dt;
    // --- steering ---
    const spdF = Math.min(1, Math.abs(c.speed) / 160);
    c.angle += steer * stats.steer * spdF * Math.sign(c.speed || 1) * dt;
    // --- integrate ---
    c.x += Math.cos(c.angle) * c.speed * dt;
    c.y += Math.sin(c.angle) * c.speed * dt;
    // --- track position ---
    c.hint = nearestIndex(track.loop, c.x, c.y, c.hint);
    const p = track.loop[c.hint];
    const dx = c.x - p.x;
    const dy = c.y - p.y;
    const lat = dx * p.nx + dy * p.ny;
    const half = track.def.width / 2;
    c.offroad = Math.abs(lat) > half - 4;
    if (Math.abs(lat) > half - 10) {
      // Wall: clamp to the edge, scrub speed, spark.
      const over = Math.abs(lat) - (half - 10);
      c.x -= p.nx * Math.sign(lat) * over;
      c.y -= p.ny * Math.sign(lat) * over;
      if (Math.abs(c.speed) > 120 && c.wallHit <= 0) {
        spawnParticles(c.x, c.y, 8, '#ffd60a');
        if (c.isPlayer) sound.crash();
        c.wallHit = 0.5;
      }
      c.speed *= 1 - 1.4 * dt;
    }
    if (c.wallHit > 0) c.wallHit -= dt;
    // Progress + laps (wrapped delta).
    let d = p.dist;
    let delta = d - c.prevD;
    if (delta > track.total / 2) delta -= track.total;
    if (delta < -track.total / 2) delta += track.total;
    c.prevD = d;
    if (screen === 'race' || screen === 'countdown') {
      c.prog += delta;
      const lap = Math.floor(c.prog / track.total) + 1;
      if (lap > c.lap && !c.finished) {
        c.lap = lap;
        const lapMs = raceTime * 1000 - c.lapStart;
        c.lastLap = lapMs;
        if (!c.bestLap || lapMs < c.bestLap) c.bestLap = lapMs;
        c.lapStart = raceTime * 1000;
        if (c.isPlayer) {
          if (lap > track.def.laps) {
            c.finished = true;
            c.finishTime = raceTime * 1000;
          } else if (lap === track.def.laps) {
            showMessage('FINAL LAP', 1.6);
            sound.blip(660, 0.15, 'square', 0.12);
          }
        } else if (lap > track.def.laps && !c.finished) {
          c.finished = true;
          c.finishTime = raceTime * 1000 + 200 + rng() * 1500;
        }
      }
    }
    // --- pickups ---
    if (!c.finished) {
      for (const n of track.nitro) {
        if (n.taken) continue;
        const np = track.at(n.s, n.lat);
        if (Math.hypot(c.x - np.x, c.y - np.y) < 26) {
          n.taken = true;
          n.timer = 8;
          if (c.isPlayer) { c.nitro = Math.min(100, c.nitro + 50); sound.pickup(); showMessage('NITRO +50', 1.2); }
          else c.nitro = 50;
          spawnParticles(np.x, np.y, 8, '#22d3ee');
        }
      }
      for (const o of track.oil) {
        const op = track.at(o.s, o.lat);
        if (c.spin <= 0 && Math.hypot(c.x - op.x, c.y - op.y) < 20) {
          c.spin = 0.7;
          c.speed *= 0.5;
          spawnParticles(c.x, c.y, 10, '#111111');
          if (c.isPlayer) sound.noise(0.3, 0.15);
        }
      }
      for (const b of track.boost) {
        const bp = track.at(b.s, b.lat);
        if (Math.hypot(c.x - bp.x, c.y - bp.y) < 30 && c.boost <= 0) {
          c.boost = 0.9;
          spawnParticles(c.x, c.y, 10, '#ff9f1c');
        }
      }
    }
    // Dust when off-road and moving.
    if (c.offroad && Math.abs(c.speed) > 80 && rng() < 0.3) {
      spawnParticles(c.x - Math.cos(c.angle) * 14, c.y - Math.sin(c.angle) * 14, 1, '#c9a86a');
    }
    // Rubber-band: AI gently chases the player.
    if (!c.isPlayer && !c.finished) {
      const player = cars.find((x) => x.isPlayer);
      if (player) {
        const gap = player.prog - c.prog;
        if (gap > 500) c.speed += 14 * dt;
        else if (gap < -600) c.speed -= 10 * dt;
      }
    }
  }

  function stepCars(dt, input) {
    for (const c of cars) stepCar(c, dt, input);
    // Car-car collisions: circles r=15.
    for (let i = 0; i < cars.length; i++) {
      for (let j = i + 1; j < cars.length; j++) {
        const a = cars[i];
        const b = cars[j];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const d = Math.hypot(dx, dy);
        if (d > 0.01 && d < 30) {
          const push = (30 - d) / 2;
          const nx = dx / d;
          const ny = dy / d;
          a.x -= nx * push; a.y -= ny * push;
          b.x += nx * push; b.y += ny * push;
          const avg = (a.speed + b.speed) / 2;
          a.speed = avg * 0.96;
          b.speed = avg * 0.96;
        }
      }
    }
    // Rank.
    const ranked = [...cars].sort((a, b) => {
      const pa = a.finished ? 1e9 - (a.finishTime ?? 0) : a.prog;
      const pb = b.finished ? 1e9 - (b.finishTime ?? 0) : b.prog;
      return pb - pa;
    });
    ranked.forEach((c, i) => { c.place = i + 1; });
    // Nitro pickups respawn.
    for (const n of track.nitro) {
      if (n.taken) {
        n.timer -= dt;
        if (n.timer <= 0) n.taken = false;
      }
    }
  }

  function spawnParticles(x, y, n, color) {
    for (let i = 0; i < n; i++) {
      particles.push({
        x, y,
        vx: (rng() - 0.5) * 120, vy: (rng() - 0.5) * 120,
        life: 0.4 + rng() * 0.4, max: 0.8, color, size: 2 + rng() * 4,
      });
    }
    if (particles.length > 300) particles.splice(0, particles.length - 300);
  }

  function showMessage(text, dur) {
    message = { text, until: raceTime + dur };
  }

  // ---------------- rendering ----------------

  function offsetPath(sign, dist) {
    const pts = [];
    for (const p of track.loop) {
      pts.push([p.x + p.nx * sign * dist, p.y + p.ny * sign * dist]);
    }
    return pts;
  }

  function strokePath(pts, close = true) {
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    if (close) ctx.closePath();
    ctx.stroke();
  }

  function drawWorld() {
    const t = track.def.theme;
    // Ground.
    ctx.fillStyle = t.ground;
    ctx.fillRect(cam.x - 40, cam.y - 40, W + 80, H + 80);
    // Subtle ground tiles.
    ctx.strokeStyle = t.groundAlt;
    ctx.lineWidth = 2;
    const gx0 = Math.floor((cam.x - 40) / 160) * 160;
    const gy0 = Math.floor((cam.y - 40) / 160) * 160;
    ctx.beginPath();
    for (let x = gx0; x < cam.x + W + 40; x += 160) { ctx.moveTo(x, cam.y - 40); ctx.lineTo(x, cam.y + H + 40); }
    for (let y = gy0; y < cam.y + H + 40; y += 160) { ctx.moveTo(cam.x - 40, y); ctx.lineTo(cam.x + W + 40, y); }
    ctx.stroke();
    // Decorations.
    for (const d of track.decorations) {
      if (d.x < cam.x - 60 || d.x > cam.x + W + 60 || d.y < cam.y - 60 || d.y > cam.y + H + 60) continue;
      drawDecoration(d);
    }
    // Curb ribbon.
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.strokeStyle = t.curbA;
    ctx.lineWidth = track.def.width + 16;
    strokePath(track.loop.map((p) => [p.x, p.y]));
    ctx.strokeStyle = t.curbB;
    ctx.lineWidth = track.def.width + 16;
    ctx.setLineDash([26, 26]);
    strokePath(track.loop.map((p) => [p.x, p.y]));
    ctx.setLineDash([]);
    // Asphalt.
    ctx.strokeStyle = t.road;
    ctx.lineWidth = track.def.width;
    strokePath(track.loop.map((p) => [p.x, p.y]));
    // Edge lines.
    ctx.strokeStyle = t.roadEdge;
    ctx.globalAlpha = 0.5;
    ctx.lineWidth = 3;
    strokePath(offsetPath(1, track.def.width / 2 - 5));
    strokePath(offsetPath(-1, track.def.width / 2 - 5));
    // Center dashes.
    ctx.globalAlpha = 0.35;
    ctx.setLineDash([24, 30]);
    ctx.lineWidth = 3;
    strokePath(track.loop.map((p) => [p.x, p.y]));
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
    // Start line (checkered).
    const s0 = track.loop[0];
    ctx.save();
    ctx.translate(s0.x, s0.y);
    ctx.rotate(Math.atan2(s0.ty, s0.tx));
    for (let i = 0; i < 4; i++) {
      for (let j = 0; j < 2; j++) {
        ctx.fillStyle = (i + j) % 2 === 0 ? '#fff' : '#111';
        ctx.fillRect(-7 + i * 7, -track.def.width / 2 + j * (track.def.width / 2), 7, track.def.width / 2);
      }
    }
    ctx.restore();
    // Boost pads.
    for (const b of track.boost) {
      const bp = track.at(b.s, b.lat);
      ctx.save();
      ctx.translate(bp.x, bp.y);
      ctx.rotate(bp.angle);
      ctx.fillStyle = 'rgba(255,159,28,0.85)';
      for (let i = -1; i <= 1; i++) {
        ctx.beginPath();
        ctx.moveTo(i * 16 - 8, -14); ctx.lineTo(i * 16 + 6, 0); ctx.lineTo(i * 16 - 8, 14); ctx.lineTo(i * 16 - 2, 0);
        ctx.closePath(); ctx.fill();
      }
      ctx.restore();
    }
    // Oil slicks.
    for (const o of track.oil) {
      const op = track.at(o.s, o.lat);
      ctx.fillStyle = 'rgba(10,10,18,0.9)';
      ctx.beginPath();
      ctx.ellipse(op.x, op.y, 18, 12, op.angle, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(120,80,255,0.35)';
      ctx.beginPath();
      ctx.ellipse(op.x - 4, op.y - 3, 8, 5, op.angle, 0, Math.PI * 2);
      ctx.fill();
    }
    // Nitro pickups.
    for (const n of track.nitro) {
      if (n.taken) continue;
      const np = track.at(n.s, n.lat);
      const pulse = 1 + Math.sin(frame * 0.12 + n.s * 20) * 0.12;
      ctx.save();
      ctx.translate(np.x, np.y);
      ctx.scale(pulse, pulse);
      ctx.fillStyle = '#22d3ee';
      ctx.beginPath(); ctx.arc(0, 0, 13, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#0b1020';
      ctx.font = 'bold 13px sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('N', 0, 1);
      ctx.restore();
    }
    // Particles.
    for (const p of particles) {
      ctx.globalAlpha = Math.max(0, p.life / p.max);
      ctx.fillStyle = p.color;
      ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
    }
    ctx.globalAlpha = 1;
    // Cars (sorted so the player draws last).
    const drawOrder = [...cars].sort((a, b) => (a.isPlayer ? 1 : 0) - (b.isPlayer ? 1 : 0));
    for (const c of drawOrder) drawCar(c);
  }

  function drawDecoration(d) {
    const theme = track.def.id;
    ctx.save();
    ctx.translate(d.x, d.y);
    if (theme === 'sunset-coast') {
      // Palm tree.
      ctx.strokeStyle = '#7a5a34';
      ctx.lineWidth = 4 * d.size;
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(4 * d.size, -16 * d.size); ctx.stroke();
      ctx.strokeStyle = '#3fae5a';
      ctx.lineWidth = 3 * d.size;
      for (let i = 0; i < 5; i++) {
        const a = d.rot + (i * Math.PI * 2) / 5;
        ctx.beginPath();
        ctx.moveTo(4 * d.size, -16 * d.size);
        ctx.quadraticCurveTo(4 * d.size + Math.cos(a) * 14 * d.size, -16 * d.size + Math.sin(a) * 14 * d.size - 6, 4 * d.size + Math.cos(a) * 20 * d.size, -16 * d.size + Math.sin(a) * 20 * d.size + 6);
        ctx.stroke();
      }
    } else if (theme === 'neon-city') {
      // Building with neon windows.
      const w = 26 * d.size;
      const h = 34 * d.size;
      ctx.fillStyle = '#181830';
      ctx.fillRect(-w / 2, -h / 2, w, h);
      ctx.fillStyle = d.kind < 0.5 ? '#00e5ff' : '#ff2fb3';
      ctx.globalAlpha = 0.75;
      for (let i = 0; i < 4; i++) ctx.fillRect(-w / 2 + 4 + (i % 2) * 12 * d.size, -h / 2 + 5 + Math.floor(i / 2) * 12 * d.size, 7 * d.size, 7 * d.size);
      ctx.globalAlpha = 1;
    } else {
      // Volcano rock + ember glow.
      ctx.fillStyle = '#3a2226';
      ctx.beginPath();
      ctx.moveTo(-14 * d.size, 8 * d.size);
      ctx.lineTo(-6 * d.size, -12 * d.size);
      ctx.lineTo(8 * d.size, -8 * d.size);
      ctx.lineTo(14 * d.size, 8 * d.size);
      ctx.closePath(); ctx.fill();
      if (d.kind < 0.4) {
        ctx.fillStyle = 'rgba(255,122,26,0.8)';
        ctx.beginPath(); ctx.arc(0, 0, 4 * d.size, 0, Math.PI * 2); ctx.fill();
      }
    }
    ctx.restore();
  }

  function drawCar(c) {
    ctx.save();
    ctx.translate(c.x, c.y);
    ctx.rotate(c.angle);
    // Boost flame.
    if (c.boost > 0) {
      ctx.fillStyle = '#ff9f1c';
      ctx.beginPath();
      ctx.moveTo(-16, -6); ctx.lineTo(-16 - 14 - rng() * 8, 0); ctx.lineTo(-16, 6);
      ctx.closePath(); ctx.fill();
    }
    // Shadow.
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.beginPath(); ctx.ellipse(2, 3, 17, 10, 0, 0, Math.PI * 2); ctx.fill();
    // Body.
    ctx.fillStyle = c.color;
    roundRect(-17, -10, 34, 20, 6);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.25)';
    roundRect(-17, -10, 34, 7, 6);
    ctx.fill();
    // Windshield + rear window.
    ctx.fillStyle = '#0b1020';
    roundRect(2, -7, 9, 14, 3);
    ctx.fill();
    roundRect(-14, -7, 5, 14, 2);
    ctx.fill();
    // Wheels.
    ctx.fillStyle = '#111';
    ctx.fillRect(-12, -12, 8, 4); ctx.fillRect(6, -12, 8, 4);
    ctx.fillRect(-12, 8, 8, 4); ctx.fillRect(6, 8, 8, 4);
    // Player marker.
    if (c.isPlayer) {
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.moveTo(0, -24); ctx.lineTo(-6, -32); ctx.lineTo(6, -32);
      ctx.closePath(); ctx.fill();
    }
    ctx.restore();
    // Name tag (world space, not rotated).
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.font = 'bold 10px sans-serif';
    ctx.textAlign = 'center';
    const label = c.isPlayer ? 'YOU' : c.name;
    const tw = ctx.measureText(label).width + 8;
    ctx.fillRect(c.x - tw / 2, c.y - 44, tw, 13);
    ctx.fillStyle = '#fff';
    ctx.fillText(label, c.x, c.y - 34);
  }

  function roundRect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function drawMinimap() {
    const mw = 168;
    const mh = 108;
    const mx = W - mw - 14;
    const my = 14;
    let minX = Infinity; let minY = Infinity; let maxX = -Infinity; let maxY = -Infinity;
    for (const p of track.loop) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
    const sx = mw / (maxX - minX);
    const sy = mh / (maxY - minY);
    const s = Math.min(sx, sy);
    const ox = mx + (mw - (maxX - minX) * s) / 2;
    const oy = my + (mh - (maxY - minY) * s) / 2;
    ctx.fillStyle = 'rgba(5,8,20,0.72)';
    roundRect(mx - 6, my - 6, mw + 12, mh + 12, 8);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.65)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    track.loop.forEach((p, i) => {
      const x = ox + (p.x - minX) * s;
      const y = oy + (p.y - minY) * s;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    });
    ctx.closePath();
    ctx.stroke();
    for (const c of cars) {
      ctx.fillStyle = c.color;
      ctx.beginPath();
      ctx.arc(ox + (c.x - minX) * s, oy + (c.y - minY) * s, c.isPlayer ? 5 : 3.5, 0, Math.PI * 2);
      ctx.fill();
      if (c.isPlayer) {
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    }
  }

  function drawHUD() {
    const player = cars.find((c) => c.isPlayer);
    if (!player) return;
    ctx.textBaseline = 'alphabetic';
    // Position.
    ctx.fillStyle = 'rgba(5,8,20,0.72)';
    roundRect(12, 12, 150, 64, 10);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 30px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(`${player.place}${ordinal(player.place)}`, 24, 42);
    ctx.font = '13px sans-serif';
    ctx.fillStyle = '#9fb3d1';
    ctx.fillText(`LAP ${Math.min(player.lap, track.def.laps)}/${track.def.laps}`, 24, 64);
    // Time.
    ctx.fillStyle = 'rgba(5,8,20,0.72)';
    roundRect(170, 12, 210, 64, 10);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 20px sans-serif';
    ctx.fillText(fmtTime(raceTime * 1000), 182, 40);
    ctx.font = '12px sans-serif';
    ctx.fillStyle = '#9fb3d1';
    ctx.fillText(`BEST ${fmtTime(player.bestLap)}`, 182, 60);
    ctx.fillText(`LAST ${fmtTime(player.lastLap)}`, 282, 60);
    drawMinimap();
    // Speed + nitro, bottom right.
    const kmh = Math.round(Math.abs(player.speed) * 0.55);
    ctx.fillStyle = 'rgba(5,8,20,0.72)';
    roundRect(W - 230, H - 66, 218, 54, 10);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 26px sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(`${kmh}`, W - 66, H - 30);
    ctx.font = '12px sans-serif';
    ctx.fillStyle = '#9fb3d1';
    ctx.fillText('km/h', W - 24, H - 30);
    ctx.textAlign = 'left';
    // Nitro bar.
    ctx.fillStyle = '#123';
    ctx.fillRect(W - 218, H - 22, 130, 8);
    ctx.fillStyle = player.boost > 0 ? '#ff9f1c' : '#22d3ee';
    ctx.fillRect(W - 218, H - 22, 130 * (player.nitro / 100), 8);
    ctx.fillStyle = '#9fb3d1';
    ctx.font = '11px sans-serif';
    ctx.fillText('NITRO [Space]', W - 218, H - 28);
    // Message.
    if (message && raceTime < message.until) {
      ctx.font = 'bold 34px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(0,0,0,0.5)';
      ctx.fillText(message.text, W / 2 + 2, 122);
      ctx.fillStyle = '#ffd60a';
      ctx.fillText(message.text, W / 2, 120);
    }
    if (paused) {
      ctx.fillStyle = 'rgba(0,0,0,0.6)';
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 40px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('PAUSED', W / 2, H / 2);
      ctx.font = '16px sans-serif';
      ctx.fillText('Press P to resume', W / 2, H / 2 + 32);
    }
  }

  function ordinal(n) {
    return n === 1 ? 'st' : n === 2 ? 'nd' : n === 3 ? 'rd' : 'th';
  }

  function drawCountdown() {
    const n = Math.ceil(countdownT);
    ctx.fillStyle = 'rgba(5,8,20,0.45)';
    ctx.fillRect(0, 0, W, H);
    ctx.font = 'bold 120px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = n === 0 ? '#52ffa8' : '#fff';
    ctx.fillText(n === 0 ? 'GO!' : String(n), W / 2, H / 2 + 40);
    ctx.font = '20px sans-serif';
    ctx.fillStyle = '#cdd8ea';
    ctx.fillText(`${track.def.name} · ${track.def.laps} laps · ${cars.length} racers`, W / 2, H / 2 + 90);
  }

  // ---------------- screens ----------------

  function drawTitle() {
    const grad = ctx.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, '#1a0533');
    grad.addColorStop(0.55, '#3b0f4f');
    grad.addColorStop(1, '#ff7a1a');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);
    // Sun.
    ctx.fillStyle = '#ffd60a';
    ctx.beginPath(); ctx.arc(W / 2, 178, 58, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ff9f1c';
    ctx.beginPath(); ctx.arc(W / 2, 178, 46, 0, Math.PI * 2); ctx.fill();
    // Road lines perspective hint.
    ctx.strokeStyle = 'rgba(255,255,255,0.25)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(W / 2 - 260, H); ctx.lineTo(W / 2 - 60, 300);
    ctx.moveTo(W / 2 + 260, H); ctx.lineTo(W / 2 + 60, 300);
    ctx.moveTo(W / 2, H); ctx.lineTo(W / 2, 300);
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 64px sans-serif';
    ctx.fillText('NEON VELOCITY', W / 2, 110);
    ctx.font = '20px sans-serif';
    ctx.fillStyle = '#ffd60a';
    ctx.fillText('— SUNSET GRAND PRIX —', W / 2, 142);
    ctx.fillStyle = '#e8eefc';
    ctx.font = '15px sans-serif';
    ctx.fillText('Out-drive 5 rivals across 3 tracks. Win credits, tune your car, take the championship.', W / 2, 268);
    // Track cards.
    TRACKS.forEach((t, i) => {
      const x = 90 + i * 270;
      const y = 290;
      const w = 250;
      const h = 150;
      ctx.fillStyle = 'rgba(5,8,20,0.78)';
      roundRect(x, y, w, h, 12);
      ctx.fill();
      ctx.strokeStyle = t.theme.accent;
      ctx.lineWidth = 2;
      roundRect(x, y, w, h, 12);
      ctx.stroke();
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 20px sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(t.name, x + 16, y + 34);
      ctx.fillStyle = '#9fb3d1';
      ctx.font = '12px sans-serif';
      ctx.fillText(t.tagline, x + 16, y + 56, w - 32);
      ctx.fillStyle = '#ffd60a';
      ctx.font = 'bold 13px sans-serif';
      const best = profile.best[t.id];
      ctx.fillText(best ? `BEST LAP ${fmtTime(best)}` : 'NO TIME SET YET', x + 16, y + 82);
      ctx.fillStyle = '★'.repeat(t.difficulty) + '☆'.repeat(3 - t.difficulty);
      ctx.fillText('★'.repeat(t.difficulty) + '☆'.repeat(3 - t.difficulty), x + 16, y + 106);
      addButton(x + 16, y + 116, 110, 26, 'RACE →', () => startRace(i, false));
    });
    addButton(W / 2 - 240, 470, 220, 40, '🏆 CHAMPIONSHIP (3 races)', () => startRace(0, true));
    addButton(W / 2 + 20, 470, 220, 40, `🔧 GARAGE · ${profile.credits} CR`, () => { screen = 'garage'; });
    ctx.fillStyle = '#cdd8ea';
    ctx.font = '13px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Arrows / WASD drive · Space nitro · P pause · M mute · R restart', W / 2, 545);
    ctx.fillText(`Wins: ${profile.wins} · Championships: ${profile.champs}`, W / 2, 568);
  }

  function drawGarage() {
    ctx.fillStyle = '#0d0d1f';
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 36px sans-serif';
    ctx.fillText('GARAGE', 60, 80);
    ctx.font = '16px sans-serif';
    ctx.fillStyle = '#ffd60a';
    ctx.fillText(`Credits: ${profile.credits} CR — win races to earn more`, 60, 110);
    Object.entries(UPGRADES).forEach(([key, u], i) => {
      const lvl = profile.upgrades[key];
      const y = 150 + i * 120;
      ctx.fillStyle = 'rgba(255,255,255,0.07)';
      roundRect(60, y, 840, 100, 12);
      ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 22px sans-serif';
      ctx.fillText(`${u.name}  ${'●'.repeat(lvl)}${'○'.repeat(u.max - lvl)}`, 84, y + 36);
      ctx.fillStyle = '#9fb3d1';
      ctx.font = '14px sans-serif';
      ctx.fillText(u.desc, 84, y + 62);
      if (lvl < u.max) {
        const cost = u.costs[lvl];
        const afford = profile.credits >= cost;
        addButton(700, y + 30, 160, 40, `UPGRADE · ${cost} CR`, () => {
          if (profile.credits >= cost) {
            profile.credits -= cost;
            profile.upgrades[key]++;
            saveProfile(profile);
            sound.pickup();
          }
        }, !afford);
      } else {
        ctx.fillStyle = '#52ffa8';
        ctx.font = 'bold 16px sans-serif';
        ctx.fillText('MAXED', 730, y + 58);
      }
    });
    addButton(60, 520, 160, 40, '← BACK', () => { screen = 'title'; });
  }

  function drawResults() {
    ctx.fillStyle = '#0d0d1f';
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center';
    ctx.fillStyle = results.pos === 1 ? '#ffd60a' : '#fff';
    ctx.font = 'bold 44px sans-serif';
    ctx.fillText(results.pos === 1 ? '🏆 YOU WIN!' : `FINISHED ${results.pos}${ordinal(results.pos)}`, W / 2, 80);
    ctx.fillStyle = '#9fb3d1';
    ctx.font = '16px sans-serif';
    ctx.fillText(`${track.def.name} · +${results.credits} credits`, W / 2, 110);
    const rows = results.rows;
    rows.forEach((c, i) => {
      const y = 150 + i * 52;
      ctx.fillStyle = i === 0 ? 'rgba(255,214,10,0.16)' : 'rgba(255,255,255,0.05)';
      roundRect(W / 2 - 320, y, 640, 44, 8);
      ctx.fill();
      ctx.fillStyle = c.color;
      ctx.beginPath(); ctx.arc(W / 2 - 290, y + 22, 9, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 18px sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(`${i + 1}. ${c.name}`, W / 2 - 268, y + 28);
      ctx.textAlign = 'right';
      ctx.fillText(fmtTime(c.finishTime), W / 2 + 150, y + 28);
      ctx.fillStyle = '#9fb3d1';
      ctx.font = '13px sans-serif';
      ctx.fillText(`best ${fmtTime(c.bestLap)}`, W / 2 + 300, y + 28);
      ctx.textAlign = 'center';
    });
    const y = 150 + rows.length * 52 + 30;
    if (champ && !results.champDone) {
      addButton(W / 2 - 230, y, 220, 44, `NEXT RACE → ${TRACKS[champ.raceIdx + 1].name}`, () => {
        champ.raceIdx++;
        startRace(champ.raceIdx, true);
      });
      addButton(W / 2 + 10, y, 220, 44, 'QUIT CHAMPIONSHIP', () => { champ = null; screen = 'title'; });
    } else {
      addButton(W / 2 - 230, y, 220, 44, '↻ RACE AGAIN', () => startRace(trackIdx, false));
      addButton(W / 2 + 10, y, 220, 44, '← MENU', () => { champ = null; screen = 'title'; });
    }
  }

  function drawChamp() {
    ctx.fillStyle = '#0d0d1f';
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffd60a';
    ctx.font = 'bold 44px sans-serif';
    ctx.fillText(results.champWin ? '🏆 CHAMPION!' : 'CHAMPIONSHIP OVER', W / 2, 80);
    ctx.fillStyle = '#9fb3d1';
    ctx.font = '16px sans-serif';
    ctx.fillText(results.champWin ? 'You take the Sunset Grand Prix crown — +800 credits!' : 'The crown goes to another driver this time.', W / 2, 110);
    results.standings.forEach(([name, pts], i) => {
      const y = 150 + i * 52;
      ctx.fillStyle = name === 'YOU' ? 'rgba(34,211,238,0.18)' : 'rgba(255,255,255,0.05)';
      roundRect(W / 2 - 320, y, 640, 44, 8);
      ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 18px sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(`${i + 1}. ${name}`, W / 2 - 290, y + 28);
      ctx.textAlign = 'right';
      ctx.fillText(`${pts} pts`, W / 2 + 300, y + 28);
      ctx.textAlign = 'center';
    });
    addButton(W / 2 - 110, 150 + results.standings.length * 52 + 30, 220, 44, '← MENU', () => { champ = null; screen = 'title'; });
  }

  function addButton(x, y, w, h, label, action, disabled = false) {
    buttons.push({ x, y, w, h, action, disabled });
    ctx.fillStyle = disabled ? 'rgba(255,255,255,0.12)' : 'rgba(34,211,238,0.9)';
    roundRect(x, y, w, h, 8);
    ctx.fill();
    ctx.fillStyle = disabled ? '#8a94a8' : '#06121f';
    ctx.font = 'bold 14px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, x + w / 2, y + h / 2 + 1);
    ctx.textBaseline = 'alphabetic';
  }

  // ---------------- update + loop ----------------

  function update(dt) {
    frame++;
    for (const p of particles) {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.life -= dt;
    }
    for (let i = particles.length - 1; i >= 0; i--) {
      if (particles[i].life <= 0) particles.splice(i, 1);
    }
    if (screen === 'countdown') {
      countdownT -= dt;
      const step = Math.ceil(countdownT);
      if (step !== countdownStep) {
        countdownStep = step;
        sound.count(step === 0);
      }
      if (countdownT <= 0) {
        screen = 'race';
        raceTime = 0;
        for (const c of cars) { c.lapStart = 0; }
        showMessage('GO!', 1);
      }
    } else if (screen === 'race' && !paused) {
      raceTime += dt;
      const player = cars.find((c) => c.isPlayer);
      const input = {
        up: keys.ArrowUp || keys.KeyW,
        down: keys.ArrowDown || keys.KeyS,
        left: keys.ArrowLeft || keys.KeyA,
        right: keys.ArrowRight || keys.KeyD,
        boost: keys.Space,
      };
      stepCars(dt, input);
      sound.setEngine(Math.min(1, Math.abs(player.speed) / 340), player.boost > 0);
      sound.skid(player.offroad && Math.abs(player.speed) > 150);
      const target = { x: player.x - W / 2, y: player.y - H / 2 };
      cam.x += (target.x - cam.x) * Math.min(1, 6 * dt);
      cam.y += (target.y - cam.y) * Math.min(1, 6 * dt);
      if (cars.every((c) => c.finished)) finishRace();
    }
  }

  function render() {
    buttons.length = 0;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (screen === 'title') { drawTitle(); return; }
    if (screen === 'garage') { drawGarage(); return; }
    if (screen === 'results') { drawResults(); return; }
    if (screen === 'champ') { drawChamp(); return; }
    // In-race screens.
    const player = cars.find((c) => c.isPlayer);
    if (player && (screen === 'race' || screen === 'countdown')) {
      cam.x = player.x - W / 2;
      cam.y = player.y - H / 2;
    }
    ctx.setTransform(1, 0, 0, 1, -Math.round(cam.x), -Math.round(cam.y));
    drawWorld();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (screen === 'race') drawHUD();
    if (screen === 'countdown') {
      drawHUD();
      drawCountdown();
    }
  }

  // ---------------- input ----------------

  window.addEventListener('keydown', (e) => {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
    if (e.repeat) return;
    keys[e.code] = true;
    sound.ensure();
    if (e.code === 'KeyM') sound.toggleMute();
    if (e.code === 'KeyP' && screen === 'race') paused = !paused;
    if (e.code === 'KeyR' && (screen === 'race' || screen === 'countdown')) startRace(trackIdx, !!champ);
  });
  window.addEventListener('keyup', (e) => { keys[e.code] = false; });
  canvas.addEventListener('click', (e) => {
    sound.ensure();
    const r = canvas.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * W;
    const y = ((e.clientY - r.top) / r.height) * H;
    for (const b of buttons) {
      if (!b.disabled && x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) {
        b.action();
        break;
      }
    }
  });

  // ---------------- shot poses (deterministic, for screenshots) ----------------

  function setupShot(shot, seed) {
    rng = mulberry32(seed || 7);
    if (shot === 'title') {
      screen = 'title';
    } else if (shot === 'start') {
      startRace(0, false);
      screen = 'countdown';
      countdownT = 2.4;
    } else if (shot === 'race' || shot === 'podium') {
      startRace(shot === 'podium' ? 1 : 0, false);
      screen = 'race';
      raceTime = 0;
      // Simulate the race headlessly at fixed dt with autopilot on.
      const saveAuto = autopilot;
      autopilot = true;
      const target = shot === 'podium' ? 400 : 28;
      for (let i = 0; i < target * 60 && !cars.every((c) => c.finished); i++) {
        raceTime += 1 / 60;
        stepCars(1 / 60, { up: true, down: false, left: false, right: false, boost: true });
        if (shot === 'race' && i > 28 * 60) break;
      }
      autopilot = saveAuto;
      if (shot === 'podium' && cars.every((c) => c.finished)) {
        // finishRace was not called during the sim loop — call it now.
        if (!results) finishRace();
      }
    }
    const player = cars.find((c) => c.isPlayer);
    if (player) {
      cam.x = player.x - W / 2;
      cam.y = player.y - H / 2;
    }
    render();
    window.__shotReady = true;
  }

  // ---------------- main loop ----------------

  let last = performance.now();
  let acc = 0;
  function loop(now) {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    acc += dt;
    const step = 1 / 60;
    let n = 0;
    while (acc >= step && n < 5) {
      update(step);
      acc -= step;
      n++;
    }
    render();
    requestAnimationFrame(loop);
  }

  const params = new URLSearchParams(location.search);
  const shot = params.get('shot');
  if (shot) {
    setupShot(shot, Number(params.get('seed') || 7));
  } else {
    screen = 'title';
    requestAnimationFrame(loop);
  }

  return {
    state() {
      const player = cars.find((c) => c.isPlayer);
      return {
        screen, track: track.def.id, raceTime,
        player: player ? { place: player.place, lap: player.lap, speed: Math.round(player.speed), nitro: Math.round(player.nitro), finished: player.finished, bestLap: player.bestLap } : null,
        cars: cars.map((c) => ({ name: c.name, place: c.place, lap: c.lap, finished: c.finished })),
        credits: profile.credits,
      };
    },
    startRace,
    setAutopilot(v) { autopilot = v; },
    profile,
  };
}
