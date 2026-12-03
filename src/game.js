// Neon Velocity — Sunset Grand Prix (real-3D edition): game orchestrator.
// State machine (title / tracks / cars / garage / settings / series / boss /
// race / pause / results), race loop, rival AI, takedowns, rewind, nitro
// levels, perfect start, near-miss / air-time / drift scoring, credits,
// persistence (localStorage), autopilot + ?shot= poses + headless step API.
// All game content is original; all randomness is seeded (mulberry32).
//
// ZERO OBSTACLES: nothing on the track can hurt the player. Boost pads,
// nitro canisters and ramps are rewards. The boss never drops obstacles.

import { trackById, TRACKS, TrackSpline, DIFFICULTY, ROAD_HALF } from './data/tracks.js';
import { CARS, carById, UPGRADES, applyUpgrades, upgradeCost, RELICS, relicById,
  RIVALS, BOSSES, bossById, SERIES, FINAL_BOSS, PALETTE, NITRO, REWIND, RADIO } from './data/cars.js';
import { createRenderer } from './engine/renderer.js';
import { makeCarState, stepCar, collideCars, inSlipstream, RewindBuffer } from './engine/physics.js';
import { createAudio } from './engine/audio.js';
import { createUI, fmtTime } from './ui/hud.js';
import { mulberry32, clamp } from './engine/math3.js';

const SAVE_KEY = 'neonvelocity-3d-v1';

function defaultProfile() {
  return {
    credits: 400, car: 'spectre', ownedCars: ['spectre'],
    levels: {}, ownedRelics: [], equipped: [],
    colors: { body: 'magenta', underglow: 'cyan', flame: 'orange' },
    wins: 0, bestLaps: {}, unlockedTracks: ['coast'],
    seriesDone: [false, false, false], series: 0, bossesBeaten: [],
    settings: { difficulty: 'pro', quality: 'medium',
      volumes: { master: 0.8, sfx: 0.9, music: 0.55 }, transmission: 'auto' },
  };
}

function loadProfile() {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return defaultProfile();
    const p = JSON.parse(raw);
    return { ...defaultProfile(), ...p,
      settings: { ...defaultProfile().settings, ...(p.settings || {}) },
      colors: { ...defaultProfile().colors, ...(p.colors || {}) } };
  } catch (e) { return defaultProfile(); }
}

export function createGame(canvas) {
  const renderer = createRenderer(canvas);
  const audio = createAudio();
  const ui = createUI(document.querySelector('.stage'));
  const profile = loadProfile();
  const save = () => { try { localStorage.setItem(SAVE_KEY, JSON.stringify(profile)); } catch (e) {} };
  const relics = () => new Set(profile.equipped);

  let screen = 'title';
  let time = 0;
  let lastTs = 0;
  let race = null;
  let results = null;
  let champ = null; // { series, raceIdx }
  let pendingBoss = null;
  let attractS = 0;
  const attract = renderer.setTrack(TRACKS[0]);
  ui.minimapInit(attract.spline);
  const autopilotOn = new URLSearchParams(location.search).get('auto') === '1';
  let autopilot = autopilotOn;
  const shotMode = new URLSearchParams(location.search).get('shot');

  const keys = {};
  const curCar = () => carById(profile.car);
  const curStats = () => applyUpgrades(curCar(), profile.levels);
  const carColor = () => {
    const p = PALETTE.find((x) => x.id === profile.colors.body);
    return p ? p.hex : '#ff2e88';
  };
  const underglowColor = () => {
    const p = PALETTE.find((x) => x.id === profile.colors.underglow);
    return p ? p.hex : '#00e5ff';
  };

  // ---------------------------------------------------------- race setup
  function startRace(trackId, mode, bossDef) {
    const def = trackById(trackId);
    const built = renderer.setTrack(def);
    const stats = curStats();
    const player = makeCarState(stats);
    player.s = 0; player.d = -3;
    const rivals = [];
    if (mode === 'boss' && bossDef) {
      const diff = DIFFICULTY[profile.settings.difficulty];
      const st = makeCarState({
        topSpeed: stats.topSpeed * 0.98 * diff.speed * bossDef.skill / 0.9,
        accel: 62, grip: 0.7, nosPower: 1.35, nosMax: 3, mass: 1.6, driftCharge: 0.4,
      });
      st.s = 0; st.d = 3;
      rivals.push({ ...bossDef, state: st, color: bossDef.color, underglow: '#ff2e88',
        def: CARS[3], boss: true, lane: 3, style: bossDef.style, spinT: 0, spinYaw: 0 });
    } else {
      RIVALS.forEach((r, i) => {
        const diff = DIFFICULTY[profile.settings.difficulty];
        const top = 84 * r.skill * diff.speed;
        const st = makeCarState({
          topSpeed: top, accel: 52 * (0.9 + r.skill * 0.2), grip: 0.55 + r.skill * 0.2,
          nosPower: 1.5, nosMax: 3, mass: 1.0, driftCharge: 0.4,
        });
        st.s = 12 + i * 10; st.d = -5 + (i + 1) * 2;
        rivals.push({ ...r, state: st, color: r.color, underglow: '#00e5ff',
          def: CARS[i % 4], lane: -5 + (i + 1) * 2, spinT: 0, spinYaw: 0, _relS: 0 });
      });
    }
    race = {
      spline: built.spline, helpers: built.helpers, theme: built.theme, def, mode,
      bossDef: bossDef || null,
      player, rivals,
      time: 0, countdown: 3.2, phase: 'countdown', _lastCount: 99,
      particles: [],
      lapStart: 0, raceStart: 0,
      finished: false, finishOrder: [],
      seedRnd: mulberry32(def.seed * 7 + 13),
      cameraMode: 'chase', shake: 0, steerVis: 0,
      takedowns: 0, nearMiss: 0, airTime: 0, bonusCR: 0,
      rewinds: REWIND.usesPerRace, rewinding: false, rewindBuf: new RewindBuffer(),
      rewindAcc: 0, perfectStart: false, startGasAt: -1,
      minimapPts: null,
    };
    ui.minimapInit(race.spline);
    screen = 'race';
    ui.showHUD();
    audio.unlock();
    audio.setFinalLap(false);
    if (relics().has('launch')) { player.speed = 16; }
  }

  function popup(text, sub) { ui.popup(text, sub); }

  // ------------------------------------------------------------ race tick
  function raceInput(car, isPlayer) {
    if (isPlayer) {
      if (autopilot) return autopilotInput(car);
      const steer = (keys.ArrowLeft || keys.KeyA ? -1 : 0) + (keys.ArrowRight || keys.KeyD ? 1 : 0);
      return {
        gas: !!(keys.ArrowUp || keys.KeyW),
        brake: !!(keys.ArrowDown || keys.KeyS),
        steer,
        drift: !!(keys.ArrowDown || keys.KeyS) && Math.abs(steer) > 0.6,
        nos: !!(keys.Space || keys.ShiftLeft || keys.ShiftRight),
        nosReleased: false,
      };
    }
    return aiInput(car);
  }

  function curvatureAhead(car, dist) {
    const sm = race.spline.at(car.s + dist);
    return sm.curv;
  }

  function autopilotInput(car) {
    const curv = curvatureAhead(car, 60);
    // Hold a drift through the corner: keep steering the drift direction
    // until the road straightens out, then bank the chain.
    if (car.drifting && Math.abs(curv) >= 0.18) {
      return { gas: true, brake: false, steer: car.driftDir * 0.9, drift: true, nos: false, nosReleased: false };
    }
    // Race the inside line: aim opposite the centrifugal push.
    const targetD = clamp(curv * 8, -4.5, 4.5);
    const steer = clamp((targetD - car.d) * 0.55 - car.yaw * 1.4, -1, 1);
    const speed01 = car.speed / car.topSpeed;
    const brake = Math.abs(curv) > 0.4 && speed01 > 0.62;
    return {
      gas: !brake,
      brake,
      steer,
      drift: brake && Math.abs(steer) > 0.45,
      nos: Math.abs(curv) < 0.15 && speed01 > 0.55 && car.nos > 0.4,
      nosReleased: false,
    };
  }

  function aiInput(car) {
    const r = car._rival;
    const curv = curvatureAhead(car, 55);
    const diff = DIFFICULTY[profile.settings.difficulty];
    let targetD = (r.lane ?? 0) + clamp(curv * 7, -4, 4);
    if (race.seedRnd() < diff.mistakes * 0.02) targetD += (race.seedRnd() - 0.5) * 4;
    const steer = clamp((targetD - car.d) * 0.5 - car.yaw * 1.2, -1, 1);
    const speed01 = car.speed / car.topSpeed;
    let brake = Math.abs(curv) > 0.55 && speed01 > 0.72;
    if (r.style === 'rammer') brake = Math.abs(curv) > 0.7 && speed01 > 0.8;
    if (r.style === 'technical') brake = Math.abs(curv) > 0.45 && speed01 > 0.68;
    return {
      gas: !brake,
      brake,
      steer,
      drift: brake && Math.abs(steer) > 0.55,
      nos: Math.abs(curv) < 0.15 && speed01 > 0.6 && car.nos > 0.5,
      nosReleased: false,
    };
  }

  function snapshot() {
    const snapCar = (c) => ({ s: c.s, d: c.d, y: c.y, yVel: c.yVel, speed: c.speed, yaw: c.yaw,
      nos: c.nos, lap: c.lap, lastLap: c.lastLap, bestLap: c.bestLap, finished: c.finished,
      finishTime: c.finishTime, driftScore: c.driftScore });
    return {
      time: race.time, raceStart: race.raceStart, lapStart: race.lapStart,
      player: snapCar(race.player),
      rivals: race.rivals.map((r) => snapCar(r.state)),
      takedowns: race.takedowns, nearMiss: race.nearMiss, airTime: race.airTime, bonusCR: race.bonusCR,
    };
  }
  function restore(snap) {
    const apply = (c, s) => {
      Object.assign(c, { s: s.s, d: s.d, y: s.y, yVel: s.yVel, speed: s.speed, yaw: s.yaw,
        nos: s.nos, lap: s.lap, lastLap: s.lastLap, bestLap: s.bestLap, finished: s.finished,
        finishTime: s.finishTime, driftScore: s.driftScore });
    };
    apply(race.player, snap.player);
    snap.rivals.forEach((s, i) => apply(race.rivals[i].state, s));
    race.time = snap.time; race.raceStart = snap.raceStart; race.lapStart = snap.lapStart;
    race.takedowns = snap.takedowns; race.nearMiss = snap.nearMiss;
    race.airTime = snap.airTime; race.bonusCR = snap.bonusCR;
  }

  function updateRace(dt) {
    const player = race.player;
    race.time += dt;

    // --- rewind: while R is held and uses remain, scrub the buffer back.
    if (race.rewinding) {
      const snap = race.rewindBuf.pop();
      if (snap) restore(snap);
      return;
    }
    // Record snapshots at 30 Hz.
    race.rewindAcc += dt;
    if (race.rewindAcc >= 1 / 30) {
      race.rewindAcc = 0;
      race.rewindBuf.push(snapshot());
    }

    if (race.phase === 'countdown') {
      race.countdown -= dt;
      // Perfect start: gas held during the final 0.5s before GO.
      if ((keys.ArrowUp || keys.KeyW) && race.countdown < 0.5 && race.startGasAt < 0) {
        race.startGasAt = race.countdown;
      }
      const n = Math.ceil(race.countdown);
      if (n !== race._lastCount) {
        race._lastCount = n;
        audio.countBeep(n <= 0);
        ui.countdown(n);
      }
      if (race.countdown <= 0) {
        race.phase = 'racing';
        race.raceStart = race.time;
        race.lapStart = race.time;
        ui.countdownHide();
        if (race.startGasAt >= 0) {
          race.perfectStart = true;
          player.boostTimer = 1.2;
          popup('PERFECT START!', '+boost');
          audio.boost();
        } else {
          popup('GO!', '');
        }
      }
      return;
    }

    const spline = race.spline;
    const playerLap = Math.floor(player.s / spline.length) + 1;
    const finalLap = playerLap === race.def.laps;
    audio.setFinalLap(finalLap);

    let slip = false;
    for (const r of race.rivals) {
      if (inSlipstream(player, r.state, relics().has('lucky') ? 36 : 18)) { slip = true; break; }
    }

    const branch = spline.branchAt(player.s);
    if (branch && !player._inBranch) {
      player._inBranch = true;
      if (Math.sign(player.d) === branch.side && Math.abs(player.d) > ROAD_HALF) {
        popup(branch.name + '!', 'shortcut — faster line');
      }
    }
    if (!branch) player._inBranch = false;

    const input = raceInput(player, true);
    const evs = stepCar(player, input, spline, race.theme.grip, relics(), {
      dt, slipstream: slip, finalLap, branch,
    });
    if (player.drifting) player._driftTotal = (player._driftTotal || 0) + dt;
    handleEvents(player, evs, true);
    race.steerVis = input.steer;

    for (const r of race.rivals) {
      const st = r.state;
      if (r.spinT > 0) {
        // Spun out by a takedown: rotate, bleed speed, no steering.
        r.spinT -= dt;
        r.spinYaw += dt * 8;
        st.speed *= (1 - 1.8 * dt);
        st.s += st.speed * dt;
        continue;
      }
      if (st.finished) {
        // Cruise past the line so a finished car never sits on the racing line.
        const cruise = { gas: true, brake: false,
          steer: clamp((0 - st.d) * 0.4 - st.yaw, -1, 1), drift: false, nos: false, nosReleased: false };
        const savedTop = st.topSpeed;
        st.topSpeed = Math.min(savedTop, 34);
        stepCar(st, cruise, spline, race.theme.grip, new Set(), {
          dt, slipstream: false, finalLap: false, branch: spline.branchAt(st.s),
        });
        st.topSpeed = savedTop;
        if (st.speed > 34) st.speed = 34;
        continue;
      }
      const diff = (player.s - st.s) / spline.length;
      let bandTop = st.topSpeed;
      if (diff > 0.05) bandTop *= 1.06;
      else if (diff < -0.05) bandTop *= 0.96;
      st._rival = r;
      const savedTop = st.topSpeed;
      st.topSpeed = bandTop;
      const rin = aiInput(st);
      const revs = stepCar(st, rin, spline, race.theme.grip, new Set(), {
        dt, slipstream: false, finalLap: false, branch: spline.branchAt(st.s),
      });
      st.topSpeed = savedTop;
      if (revs.includes('scrape')) spawnSparks(st);
      const rLap = Math.floor(st.s / spline.length) + 1;
      if (rLap > race.def.laps && !st.finished) {
        st.finished = true; st.finishTime = race.time - race.raceStart;
        race.finishOrder.push({ name: r.name, color: r.color, time: st.finishTime, me: false });
      }
    }

    // --- collisions + takedowns + near-miss
    for (const r of race.rivals) {
      if (r.state.finished || r.spinT > 0) continue;
      const relSpeed = player.speed - r.state.speed;
      const res = collideCars(player, r.state, relics(), relSpeed);
      if (res === 'takedown') {
        r.spinT = 1.6; r.spinYaw = 0;
        race.takedowns++;
        race.bonusCR += NITRO.takedownReward;
        popup('TAKEDOWN!', `+${NITRO.takedownReward} CR — ${r.name} spun out`);
        audio.takedown();
        ui.takedownFlash();
        spawnSparks(player);
      } else if (res === 'hit') {
        audio.crash();
        spawnSparks(player);
      }
      // Near-miss: player passes a rival closely without touching.
      const relS = player.s - r.state.s;
      if (r._relS < 0 && relS >= 0 && Math.abs(player.d - r.state.d) < 3.5 && res !== 'takedown') {
        race.nearMiss++;
        race.bonusCR += NITRO.nearMissReward;
        popup('NEAR MISS!', `+${NITRO.nearMissReward} CR`);
      }
      r._relS = relS;
      // Rival takedown attempt on the player: warning flash when a rammer
      // is closing fast from behind.
      if (r.style === 'rammer' && relSpeed < -16 && Math.abs(player.d - r.state.d) < 3 && r._warnT !== race.time) {
        r._warnT = race.time;
        ui.takedownFlash();
      }
    }
    for (let i = 0; i < race.rivals.length; i++) {
      if (race.rivals[i].state.finished || race.rivals[i].spinT > 0) continue;
      for (let j = i + 1; j < race.rivals.length; j++) {
        if (race.rivals[j].state.finished || race.rivals[j].spinT > 0) continue;
        const a = race.rivals[i].state, b = race.rivals[j].state;
        const res = collideCars(a, b, new Set(), a.speed - b.speed);
        if (res === 'takedown') {
          race.rivals[j].spinT = 1.6; race.rivals[j].spinYaw = 0;
          spawnSparks(b);
        }
      }
    }

    checkHelpers(player);

    if (playerLap > player.lap) {
      const lapTime = race.time - race.lapStart;
      player.lastLap = lapTime;
      if (player.bestLap == null || lapTime < player.bestLap) player.bestLap = lapTime;
      const key = race.def.id;
      if (!profile.bestLaps[key] || lapTime < profile.bestLaps[key]) profile.bestLaps[key] = lapTime;
      race.lapStart = race.time;
      player.lap = playerLap;
      // New lap: helpers refresh.
      for (const it of race.helpers) it.takenLap = -1;
      if (playerLap <= race.def.laps) popup(`LAP ${playerLap}/${race.def.laps}`, '');
    }
    if (playerLap > race.def.laps && !player.finished) {
      player.finished = true;
      player.finishTime = race.time - race.raceStart;
      race.finishOrder.push({ name: 'YOU', color: carColor(), time: player.finishTime, me: true });
      finishRace();
      return;
    }

    updateParticles(dt);
    const speed01 = Math.min(1, player.speed / player.topSpeed);
    const rpm = player.gear ? (0.3 + (speed01 * 5 - (player.gear - 1)) * 0.7) : speed01;
    audio.engine(clamp(rpm, 0, 1), speed01, player.drifting, player.boosting);

    race.shake = player.offroad ? 5 : player.drifting ? 2 : (player.boosting ? 3 : 0);
    ui.setSpeedLines(player.boosting || speed01 > 0.92);
  }

  function handleEvents(car, evs, isPlayer) {
    for (const e of evs) {
      if (e === 'scrape' && isPlayer) { audio.scrape(); spawnSparks(car); }
      if (e === 'land' && isPlayer) {
        race.airTime++;
        race.bonusCR += NITRO.airTimeReward;
        popup('AIR TIME!', `+${NITRO.airTimeReward} CR`);
      }
      if (e === 'perfect' && isPlayer) {
        popup('PERFECT NITRO!', 'max boost');
        audio.boost();
      }
      if (e === 'driftbank' && isPlayer) {
        const banked = car._bankedScore || 0;
        const delta = car.driftScore - banked;
        car._bankedScore = car.driftScore;
        race.bonusCR += delta;
        popup(`DRIFT CHAIN ×${car.driftChain}`, `+${delta} CR`);
      }
    }
  }

  function checkHelpers(car) {
    const L = race.spline.length;
    const lap = Math.floor(car.s / L) + 1;
    const sMod = ((car.s % L) + L) % L;
    for (const it of race.helpers) {
      if (it.takenLap === lap) continue;
      let ds = Math.abs(sMod - it.s);
      ds = Math.min(ds, L - ds); // wrapped distance along the loop
      if (ds > 4) continue;
      if (Math.abs(car.d - it.d) > 3) continue;
      if (it.kind === 'pad') {
        car.boostTimer = 1.5; it.takenLap = lap;
        audio.boost(); popup('BOOST!', '');
      } else if (it.kind === 'canister') {
        const amt = car.nosMax * (relics().has('recycler') ? 0.5 : 0.35);
        car.nos = Math.min(car.nosMax, car.nos + amt); it.takenLap = lap;
        audio.pickup(); popup('+NOS', '');
      } else if (it.kind === 'ramp') {
        car.yVel = 10; car.airborne = 0.01; it.takenLap = lap;
        audio.boost(); popup('AIR TIME!', '');
      }
    }
  }

  function carWorldPos(car) {
    const p = race.spline.pointAt(car.s, car.d, car.y);
    return p;
  }

  function spawnSparks(car) {
    const p = carWorldPos(car);
    for (let i = 0; i < 6; i++) {
      race.particles.push({
        x: p[0] + (Math.random() - 0.5) * 2, y: p[1] + 0.5 + Math.random(), z: p[2] + (Math.random() - 0.5) * 2,
        vx: (Math.random() - 0.5) * 8, vy: 2 + Math.random() * 4, vz: (Math.random() - 0.5) * 8,
        life: 0.4, size: 2 + Math.random() * 2, r: 1, g: 0.8, b: 0.2, a: 1,
      });
    }
  }

  function updateParticles(dt) {
    const p = race.player;
    const pp = carWorldPos(p);
    // Drift smoke behind the car.
    if (p.drifting && race.particles.length < 160) {
      race.particles.push({
        x: pp[0] + (Math.random() - 0.5) * 2, y: pp[1] + 0.4, z: pp[2] - 2,
        vx: (Math.random() - 0.5) * 2, vy: 1 + Math.random(), vz: -2,
        life: 0.9, size: 5 + Math.random() * 5, r: 0.8, g: 0.8, b: 0.85, a: 0.5,
      });
    }
    // Boost flames.
    if (p.boosting && race.particles.length < 160) {
      race.particles.push({
        x: pp[0] + (Math.random() - 0.5) * 1, y: pp[1] + 0.6, z: pp[2] - 2.4,
        vx: 0, vy: 0.5, vz: -8,
        life: 0.25, size: 3 + Math.random() * 2, r: 0.3, g: 0.7, b: 1, a: 0.9,
      });
    }
    // Off-road dust.
    if (p.offroad && race.particles.length < 160 && Math.random() < 0.5) {
      race.particles.push({
        x: pp[0], y: pp[1] + 0.3, z: pp[2],
        vx: (Math.random() - 0.5) * 3, vy: 1.5, vz: (Math.random() - 0.5) * 3,
        life: 0.7, size: 4 + Math.random() * 3, r: 0.7, g: 0.6, b: 0.5, a: 0.5,
      });
    }
    // Ambient atmosphere motes near the track.
    if (race.particles.length < 60 && Math.random() < 0.3) {
      const c = race.theme.particleColor;
      const hex = parseInt(c.slice(1), 16);
      race.particles.push({
        x: pp[0] + (Math.random() - 0.5) * 60, y: pp[1] + 1 + Math.random() * 8, z: pp[2] + 20 + Math.random() * 40,
        vx: 0, vy: 0.3, vz: 0,
        life: 2, size: 1 + Math.random() * 2,
        r: ((hex >> 16) & 255) / 255, g: ((hex >> 8) & 255) / 255, b: (hex & 255) / 255, a: 0.7,
      });
    }
    for (let i = race.particles.length - 1; i >= 0; i--) {
      const pt = race.particles[i];
      pt.life -= dt;
      pt.x += (pt.vx || 0) * dt; pt.y += (pt.vy || 0) * dt; pt.z += (pt.vz || 0) * dt;
      pt.a = Math.max(0, Math.min(1, pt.life));
      if (pt.life <= 0) race.particles.splice(i, 1);
    }
  }

  function standings() {
    const all = [{ name: 'YOU', color: carColor(), car: race.player, me: true }];
    for (const r of race.rivals) all.push({ name: r.name, color: r.color, car: r.state, me: false });
    all.sort((a, b) => {
      const af = a.car.finished, bf = b.car.finished;
      if (af && bf) return a.car.finishTime - b.car.finishTime;
      if (af) return -1;
      if (bf) return 1;
      return b.car.s - a.car.s;
    });
    return all;
  }

  function finishRace() {
    const order = standings();
    const place = order.findIndex((o) => o.me) + 1;
    let credits = [300, 200, 150, 100, 60, 30][place - 1] || 30;
    const best = race.player.bestLap;
    if (best != null && best < race.def.par) credits += 50;
    credits += race.bonusCR;
    const isBoss = race.mode === 'boss';
    if (isBoss && place === 1) {
      credits += 500;
      if (race.bossDef.id === FINAL_BOSS) credits += 2500;
      if (!profile.bossesBeaten.includes(race.bossDef.id)) profile.bossesBeaten.push(race.bossDef.id);
      if (race.bossDef.id === FINAL_BOSS && !profile.ownedCars.includes('omega')) {
        profile.ownedCars.push('omega');
      }
    }
    if (place === 1) profile.wins++;
    if (place <= 3) {
      const idx = TRACKS.findIndex((t) => t.id === race.def.id);
      if (idx >= 0 && idx + 1 < TRACKS.length && !profile.unlockedTracks.includes(TRACKS[idx + 1].id)) {
        profile.unlockedTracks.push(TRACKS[idx + 1].id);
      }
    }
    profile.credits += credits;
    save();
    audio.engineOff();
    ui.setSpeedLines(false);
    if (place === 1) audio.win(); else audio.lose();

    const rows = order.map((o) => ({
      name: o.name, color: o.color, me: o.me,
      time: o.me ? fmtTime(race.player.finishTime) : (o.car.finished ? fmtTime(o.car.finishTime) : `+${((race.player.s - o.car.s) / 1000).toFixed(1)} km`),
    }));
    results = {
      title: isBoss ? (place === 1 ? 'BOSS DOWN!' : 'BOSS WINS') : (place === 1 ? 'VICTORY!' : 'RACE OVER'),
      sub: `${race.def.name} · ${race.mode === 'boss' ? 'BOSS DUEL' : race.mode === 'champ' ? 'CHAMPIONSHIP' : 'SINGLE RACE'} · You finished ${place}/${order.length} · Takedowns ${race.takedowns} · Drift +${race.player.driftScore} pts`,
      rows, credits,
      buttons: isBoss ? ['continue'] : race.mode === 'champ' ? ['next', 'garage', 'title'] : ['retry', 'garage', 'title'],
      place, mode: race.mode, _track: race.def.id,
    };
    screen = 'results';
    ui.results(results);
    race = null;
  }

  // ------------------------------------------------------------- menus
  function backToTitle() {
    screen = 'title';
    // Restore the coast track so the attract-mode drive matches the render.
    const coast = renderer.setTrack(TRACKS[0]);
    attract.spline = coast.spline;
    ui.title({ carName: curCar().name, credits: profile.credits, wins: profile.wins });
  }

  function handleAction(id) {
    audio.unlock(); audio.click();
    if (id === 'champ') { screen = 'series'; ui.series(SERIES.map((s) => ({
      tracks: s.tracks.map((x) => trackById(x).name), boss: bossById(s.boss).name,
    })), { series: profile.series, seriesDone: profile.seriesDone }); return; }
    if (id === 'single') { screen = 'tracks'; ui.tracks(TRACKS, TRACKS.map((t) => profile.unlockedTracks.includes(t.id))); return; }
    if (id === 'cars') { screen = 'cars'; ui.cars(CARS, profile.ownedCars, profile.credits, profile.car); return; }
    if (id === 'garage') { screen = 'garage'; ui.garage({
      credits: profile.credits, levels: profile.levels, upgrades: UPGRADES,
      relics: RELICS, equipped: profile.equipped, ownedRelics: profile.ownedRelics,
      colors: profile.colors, palette: PALETTE, carName: curCar().name,
    }); return; }
    if (id === 'settings') { screen = 'settings'; ui.settings({
      difficulty: profile.settings.difficulty, quality: profile.settings.quality,
      transmission: profile.settings.transmission, volumes: profile.settings.volumes,
    }); return; }
    if (id === 'back') { backToTitle(); return; }
    if (id.startsWith('track:')) { startRace(id.slice(6), 'single'); return; }
    if (id.startsWith('car:')) {
      const cid = id.slice(4);
      const c = carById(cid);
      if (!profile.ownedCars.includes(cid)) {
        if (c.bossOnly) return;
        if (profile.credits < c.price) return;
        profile.credits -= c.price; profile.ownedCars.push(cid);
      }
      profile.car = cid; save(); backToTitle(); return;
    }
    if (id.startsWith('up:')) {
      const uid = id.slice(3);
      const lv = profile.levels[uid] || 0;
      const u = UPGRADES.find((x) => x.id === uid);
      if (lv >= u.max || profile.credits < u.costs[lv]) return;
      profile.credits -= u.costs[lv];
      profile.levels[uid] = lv + 1;
      save(); handleAction('garage'); return;
    }
    if (id.startsWith('relic:')) {
      const rid = id.slice(6);
      const r = relicById(rid);
      if (profile.equipped.includes(rid)) {
        profile.equipped = profile.equipped.filter((x) => x !== rid);
      } else if (profile.ownedRelics.includes(rid)) {
        if (profile.equipped.length >= 3) return;
        profile.equipped.push(rid);
      } else {
        if (profile.credits < r.cost) return;
        profile.credits -= r.cost;
        profile.ownedRelics.push(rid);
        if (profile.equipped.length < 3) profile.equipped.push(rid);
      }
      save(); handleAction('garage'); return;
    }
    if (id.startsWith('paint:')) {
      const [, slot, pid] = id.split(':');
      profile.colors[slot] = pid; save(); handleAction('garage'); return;
    }
    if (id.startsWith('diff:')) { profile.settings.difficulty = id.slice(5); save(); handleAction('settings'); return; }
    if (id.startsWith('quality:')) { profile.settings.quality = id.slice(8); save(); handleAction('settings'); return; }
    if (id.startsWith('trans:')) { profile.settings.transmission = id.slice(6); save(); handleAction('settings'); return; }
    if (id.startsWith('series:')) {
      champ = { series: profile.series, raceIdx: 0 };
      const s = SERIES[profile.series];
      startRace(s.tracks[0], 'champ');
      return;
    }
    if (id === 'boss:go') {
      const b = bossById(pendingBoss);
      startRace(b.track, 'boss', b);
      return;
    }
    if (id === 'resume') { screen = 'race'; ui.showHUD(); return; }
    if (id === 'quit') { race = null; backToTitle(); return; }
    if (id === 'continue') {
      if (results && results.mode === 'champ' && champ) {
        const s = SERIES[champ.series];
        if (champ.raceIdx < s.tracks.length - 1) {
          champ.raceIdx++;
          startRace(s.tracks[champ.raceIdx], 'champ');
          return;
        }
        pendingBoss = s.boss;
        screen = 'boss';
        ui.bossIntro(bossById(pendingBoss));
        return;
      }
      if (results && results.mode === 'boss' && champ) {
        if (results.place === 1) {
          profile.seriesDone[champ.series] = true;
          profile.series = Math.min(SERIES.length - 1, champ.series + 1);
        }
        champ = null; save();
        backToTitle();
        return;
      }
      backToTitle(); return;
    }
    if (id === 'next') {
      if (results && results.mode === 'champ' && champ) {
        const s = SERIES[champ.series];
        if (champ.raceIdx < s.tracks.length - 1) {
          champ.raceIdx++;
          startRace(s.tracks[champ.raceIdx], 'champ');
          return;
        }
        pendingBoss = s.boss;
        screen = 'boss';
        ui.bossIntro(bossById(pendingBoss));
        return;
      }
      backToTitle(); return;
    }
    if (id === 'retry') { if (results) startRace(results._track || 'coast', 'single'); return; }
    if (id === 'title') { backToTitle(); return; }
  }

  // Menu clicks (event delegation on the overlay).
  ui.menuEl.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-action]');
    if (!btn || btn.disabled) return;
    handleAction(btn.dataset.action);
  });
  ui.menuEl.addEventListener('input', (e) => {
    const vol = e.target.dataset && e.target.dataset.vol;
    if (!vol) return;
    profile.settings.volumes[vol] = e.target.value / 100;
    audio.setVolumes(profile.settings.volumes);
    const val = e.target.parentElement.querySelector('.vol-val');
    if (val) val.textContent = e.target.value + '%';
    save();
  });

  // ------------------------------------------------------------- input
  window.addEventListener('keydown', (e) => {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
    audio.unlock();
    const wasDown = !!keys[e.code];
    keys[e.code] = true;
    if (e.code === 'KeyM') { audio.setMuted(!audio.isMuted()); }
    if (e.code === 'Digit1') { audio.setStation(0); popup('RADIO: ' + RADIO[0].name, RADIO[0].tag); }
    if (e.code === 'Digit2') { audio.setStation(1); popup('RADIO: ' + RADIO[1].name, RADIO[1].tag); }
    if (e.code === 'Digit3') { audio.setStation(2); popup('RADIO: ' + RADIO[2].name, RADIO[2].tag); }
    if (e.code === 'KeyC' && screen === 'race' && race) {
      race.cameraMode = race.cameraMode === 'chase' ? 'hood' : race.cameraMode === 'hood' ? 'high' : 'chase';
    }
    if (e.code === 'KeyR' && screen === 'race' && race && !wasDown) {
      if (race.rewinds > 0 && race.phase === 'racing') {
        race.rewinds--;
        race.rewinding = true;
        audio.rewind();
        popup('REWIND', `${race.rewinds} left`);
      } else {
        // No rewinds left: R is the reset fallback.
        race.player.d = 0; race.player.yaw = 0; race.player.speed *= 0.5;
        popup('RESET', '');
      }
    }
    if (e.code === 'KeyP' && screen === 'race') { screen = 'pause'; ui.pause(); }
    else if (e.code === 'Escape' && screen === 'pause') { screen = 'race'; ui.showHUD(); }
    if (e.code === 'KeyE' && profile.settings.transmission === 'manual' && race) {
      race.player.gear = Math.min(5, (race.player.gear || 1) + 1);
    }
    if (e.code === 'KeyQ' && profile.settings.transmission === 'manual' && race) {
      race.player.gear = Math.max(1, (race.player.gear || 1) - 1);
    }
  });
  window.addEventListener('keyup', (e) => {
    keys[e.code] = false;
    if (e.code === 'KeyR' && race) race.rewinding = false;
  });

  // --------------------------------------------------------- shot poses
  function setupShot() {
    if (shotMode === 'title') {
      backToTitle();
      setTimeout(() => { window.__shotReady = true; }, 400);
    } else if (shotMode === 'start') {
      startRace('coast', 'single');
      race.countdown = 0.6;
      setTimeout(() => { window.__shotReady = true; }, 500);
    } else if (shotMode === 'race') {
      startRace('city', 'single');
      autopilot = true;
      race.countdown = 0;
      race.phase = 'racing';
      race.raceStart = 0; race.lapStart = 0;
      race.player.s = race.spline.length * 0.35;
      race.player.speed = 82; race.player.d = 0.5;
      race.player.nos = 2.4;
      race.rivals.forEach((r, i) => {
        r.state.s = race.player.s + 14 + i * 12;
        r.state.d = -4 + i * 2; r.state.speed = 76 + i * 2;
      });
      race.player.lap = 2;
      // Drive ~2.5s of autopilot so the frame shows motion, then freeze.
      for (let i = 0; i < 150; i++) updateRace(1 / 60);
      renderRace();
      window.__shotReady = true;
    } else if (shotMode === 'podium') {
      results = {
        title: 'VICTORY!', sub: 'Sunset Coast · SINGLE RACE · You finished 1/6 · Takedowns 2 · Drift +120 pts',
        rows: [
          { name: 'YOU', color: '#ff2e88', me: true, time: '2:41.20' },
          { name: 'BLAZE', color: '#ff7a2a', me: false, time: '+1.84' },
          { name: 'NOVA', color: '#00e5ff', me: false, time: '+3.12' },
          { name: 'ORION', color: '#ffd319', me: false, time: '+4.55' },
          { name: 'VEX', color: '#ff3b30', me: false, time: '+6.01' },
          { name: 'LUNA', color: '#b45cff', me: false, time: '+8.40' },
        ],
        credits: 350, buttons: ['continue'], place: 1, mode: 'single',
      };
      screen = 'results';
      ui.results(results);
      setTimeout(() => { window.__shotReady = true; }, 400);
    }
  }

  // -------------------------------------------------------------- loop
  function renderRace() {
    const player = race.player;
    const order = standings();
    const place = order.findIndex((o) => o.me) + 1;
    const speed01 = Math.min(1, player.speed / player.topSpeed);
    renderer.render({
      player: { ...player, def: curCar(), color: carColor(), underglow: underglowColor() },
      rivals: race.rivals.map((r) => ({
        ...r.state, def: r.def, color: r.color, underglow: r.underglow, boss: !!r.boss,
        spinT: r.spinT, spinYaw: r.spinYaw,
      })),
      particles: race.particles,
      time: time * 1000,
      cameraMode: race.cameraMode || 'chase',
      fovKick: player.boosting ? 10 : speed01 > 0.92 ? 4 : 0,
      shake: race.shake || 0,
      quality: profile.settings.quality,
    });
    const L = race.spline.length;
    const prog = (c) => (((c.s % L) + L) % L) / L;
    const dots = [];
    const pi = ui.minimapPoint(prog(player));
    dots.push({ x: pi[0], y: pi[1], color: '#ffd319', me: true });
    for (const r of race.rivals) {
      const pt = ui.minimapPoint(prog(r.state));
      dots.push({ x: pt[0], y: pt[1], color: r.color, me: false });
    }
    ui.updateHUD({
      place, total: order.length,
      lap: Math.min(race.def.laps, Math.floor(player.s / L) + 1),
      laps: race.def.laps,
      time: Math.max(0, race.time - race.raceStart),
      lastLap: player.lastLap, bestLap: player.bestLap,
      speedKmh: player.speed * 3.6,
      rpm01: clamp(player.gear ? (0.3 + (speed01 * 5 - (player.gear - 1)) * 0.7) : speed01, 0, 1),
      nos01: player.nos / player.nosMax,
      boosting: player.boosting, nosLevel: player.nosLevel, perfect: player.perfectNos > 0,
      drifting: player.drifting, driftTime: player.driftTime, driftChain: player.driftChain,
      rewinds: race.rewinds,
      station: audio.stationName(),
      trackName: race.def.name,
      dots,
      finalLap: Math.floor(player.s / L) + 1 === race.def.laps,
      gear: player.gear || 1,
      manual: profile.settings.transmission === 'manual',
    });
  }

  function renderMenu(dt) {
    // Attract mode: slow auto-drive on the coast track behind the menu.
    attractS += dt * 26;
    const sm = attract.spline.at(attractS);
    const fakePlayer = {
      s: attractS, d: Math.sin(attractS * 0.0004) * 3, y: 0, yaw: 0,
      speed: 52, topSpeed: 88, nosMax: 3, nos: 2, boosting: false, drifting: false,
      nosLevel: 0, perfectNos: 0, def: curCar(), color: carColor(), underglow: underglowColor(),
    };
    renderer.render({
      player: fakePlayer, rivals: [], particles: [],
      time: time * 1000, cameraMode: 'chase', fovKick: 0, shake: 0,
      quality: profile.settings.quality,
    });
    void sm;
  }

  function frame(ts) {
    requestAnimationFrame(frame);
    const dt = Math.min(0.05, (ts - lastTs) / 1000 || 0.016);
    lastTs = ts;
    time += dt;
    audio.setVolumes(profile.settings.volumes);

    if (screen === 'race' && race) {
      updateRace(dt);
      if (screen === 'race' && race) renderRace();
    } else if (screen === 'pause' && race) {
      renderRace();
    } else {
      renderMenu(dt);
    }
  }

  // Headless fast-forward: advance the race simulation without rendering.
  function step(dt, n) {
    for (let i = 0; i < n; i++) {
      if (screen !== 'race' || !race) break;
      time += dt;
      updateRace(dt);
    }
  }

  backToTitle();
  if (shotMode) setupShot();
  requestAnimationFrame(frame);

  return {
    state() {
      return {
        screen,
        credits: profile.credits,
        player: race ? {
          lap: Math.floor(race.player.s / race.spline.length) + 1,
          place: standings().findIndex((o) => o.me) + 1,
          speed: Math.round(race.player.speed),
          s: Math.round(race.player.s),
          d: Number(race.player.d.toFixed(2)),
          nos: Number(race.player.nos.toFixed(2)),
          finished: race.player.finished,
          driftScore: race.player.driftScore,
          drifting: race.player.drifting,
          driftTime: Number(race.player.driftTime.toFixed(2)),
        } : null,
        raceTime: race ? Number(Math.max(0, race.time - race.raceStart).toFixed(1)) : null,
        takedowns: race ? race.takedowns : 0,
        nearMiss: race ? race.nearMiss : 0,
        rewinds: race ? race.rewinds : 0,
        bonusCR: race ? race.bonusCR : 0,
        rivals: race ? race.rivals.map((r) => ({
          name: r.name, s: Math.round(r.state.s), speed: Math.round(r.state.speed),
          spinT: Number((r.spinT || 0).toFixed(2)),
        })) : [],
      };
    },
    setAutopilot(v) { autopilot = v; },
    step,
    renderOnce() { if (screen === 'race' && race) renderRace(); else renderMenu(0.016); },
    debugStart(trackId) { startRace(trackId || 'coast', 'single'); },
    debugBoss(bossId) {
      const b = bossById(bossId || 'wraith');
      startRace(b.track, 'boss', b);
    },
    // Test hook: put a slow rival directly ahead of the player so the
    // autopilot rams it and triggers a takedown.
    debugTakedown() {
      if (!race || !race.rivals.length) return false;
      const r = race.rivals[0];
      r.state.s = race.player.s + 4;
      r.state.d = race.player.d;
      r.state.speed = 20;
      return true;
    },
  };
}
