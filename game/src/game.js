// Neon Velocity — Ultimate Edition: game orchestrator.
// State machine (title / select / garage / settings / championship / boss /
// countdown / race / results), race loop, rival AI, item pickups, credits,
// persistence (localStorage), autopilot + ?shot= poses for headless tests.
// All game content is original; all randomness is seeded (mulberry32).

import { buildTrack, trackById, TRACKS, SEG_LEN, mulberry32 } from './data/tracks.js';
import { CARS, carById, UPGRADES, applyUpgrades, upgradeCost, RELICS, relicById,
  RIVALS, BOSSES, bossById, SERIES, FINAL_BOSS, DIFFICULTY, PALETTE } from './data/cars.js';
import { createRenderer } from './engine/renderer.js';
import { makeCarState, stepCar, collideCars, inSlipstream } from './engine/physics.js';
import { createAudio } from './engine/audio.js';
import { UI, minimapPoints, fmtTime } from './ui/hud.js';

const SAVE_KEY = 'neonvelocity-ultimate-v1';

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
  const W = canvas.width, H = canvas.height;
  const profile = loadProfile();
  const save = () => { try { localStorage.setItem(SAVE_KEY, JSON.stringify(profile)); } catch (e) {} };
  const relics = () => new Set(profile.equipped);

  let screen = 'title';
  let buttons = [];
  let hover = null;
  let time = 0;
  let lastTs = 0;
  let race = null;
  let results = null;
  let champ = null; // { series, raceIdx }
  let pendingBoss = null;
  let attractZ = 0;
  const attractTrack = buildTrack(TRACKS[0]);
  let autopilot = new URLSearchParams(location.search).get('auto') === '1';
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
    const built = buildTrack(def);
    const stats = curStats();
    const player = makeCarState(stats);
    player.z = 0; player.x = -0.55;
    const rivals = [];
    if (mode === 'boss' && bossDef) {
      const b = { ...bossDef, state: makeCarState({
        // Bosses are tuned to be beatable: a top speed near the player's, so
        // the duel is decided by cornering and NOS use, not raw pace.
        topSpeed: 7600 * DIFFICULTY[profile.settings.difficulty].speed * bossDef.skill,
        accel: 6400, grip: 0.7, nosPower: 1.35, nosMax: 3, mass: 1.6, driftCharge: 0.4,
      }), boss: true, color: bossDef.color, underglow: '#ff2e88' };
      b.state.z = 0; b.state.x = 0.55;
      rivals.push(b);
    } else {
      RIVALS.forEach((r, i) => {
        const diff = DIFFICULTY[profile.settings.difficulty];
        const top = 8000 * r.skill * diff.speed;
        const st = makeCarState({
          topSpeed: top, accel: 5200 * (0.9 + r.skill * 0.2), grip: 0.55 + r.skill * 0.2,
          nosPower: 1.5, nosMax: 3, mass: 1.0, driftCharge: 0.4,
        });
        st.z = 1000 + i * 1000; st.x = -0.6 + (i + 1) * 0.24;
        rivals.push({ ...r, state: st, color: r.color, underglow: '#00e5ff', lane: -0.6 + (i + 1) * 0.24 });
      });
    }
    race = {
      track: built, def, mode, bossDef: bossDef || null,
      player, rivals,
      time: 0, countdown: 3.2, phase: 'countdown', _lastCount: 99,
      particles: [], wparticles: [],
      lapStart: 0, raceStart: 0,
      msg: '', msgT: 0,
      minimap: minimapPoints(built),
      finished: false, finishOrder: [],
      bossDropT: 0,
      seedRnd: mulberry32(def.seed * 7 + 13),
      cameraMode: 'chase', shake: 0, steerVis: 0,
    };
    screen = 'race';
    audio.unlock();
    audio.setFinalLap(false);
    if (relics().has('launch')) { player.speed = 1500; }
  }

  function showMsg(m, t) {
    if (!race) return;
    race.msg = m; race.msgT = t || 2;
  }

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
      };
    }
    return aiInput(car);
  }

  function curveAhead(car, n) {
    const segIdx = Math.floor(car.z / SEG_LEN) % race.track.totalSegments;
    let sum = 0;
    for (let i = 0; i < n; i++) sum += race.track.segments[(segIdx + i) % race.track.totalSegments].curve;
    return sum / n;
  }

  function autopilotInput(car) {
    const ca = curveAhead(car, 12);
    const targetX = Math.max(-0.6, Math.min(0.6, -ca * 0.16));
    const steer = Math.max(-1, Math.min(1, (targetX - car.x) * 1.6));
    const speed01 = car.speed / car.topSpeed;
    const brake = Math.abs(ca) > 3.5 && speed01 > 0.72;
    return {
      gas: !brake,
      brake,
      steer,
      drift: brake && Math.abs(steer) > 0.6,
      nos: Math.abs(ca) < 1 && speed01 > 0.6 && car.nos > 0.4,
    };
  }

  function aiInput(car) {
    const r = car._rival;
    const ca = curveAhead(car, 10);
    const diff = DIFFICULTY[profile.settings.difficulty];
    let targetX = (r.lane ?? 0) + -ca * 0.14;
    if (race.seedRnd() < diff.mistakes * 0.02) targetX += (race.seedRnd() - 0.5) * 0.8;
    const steer = Math.max(-1, Math.min(1, (targetX - car.x) * 1.4));
    const speed01 = car.speed / car.topSpeed;
    let brake = Math.abs(ca) > 4 && speed01 > 0.75;
    if (r.style === 'rammer') brake = Math.abs(ca) > 5 && speed01 > 0.82;
    if (r.style === 'technical') brake = Math.abs(ca) > 3 && speed01 > 0.7;
    return {
      gas: !brake,
      brake,
      steer,
      drift: brake && Math.abs(steer) > 0.6,
      nos: Math.abs(ca) < 0.8 && speed01 > 0.65 && car.nos > 0.5,
    };
  }

  function updateRace(dt) {
    const track = race.track;
    const player = race.player;
    race.time += dt;
    if (race.phase === 'countdown') {
      race.countdown -= dt;
      const n = Math.ceil(race.countdown);
      if (n !== race._lastCount) {
        race._lastCount = n;
        audio.countBeep(n <= 0);
      }
      if (race.countdown <= 0) {
        race.phase = 'racing';
        race.raceStart = race.time;
        race.lapStart = race.time;
        race.msg = 'GO!'; race.msgT = 1;
      }
      return;
    }
    race.msgT = Math.max(0, race.msgT - dt);

    const segIdx = Math.floor(player.z / SEG_LEN) % track.totalSegments;
    const seg = track.segments[segIdx];
    const playerLap = Math.floor(player.z / track.length) + 1;
    const finalLap = playerLap === race.def.laps;
    audio.setFinalLap(finalLap);

    let slip = false;
    for (const r of race.rivals) {
      if (inSlipstream(player, r.state, relics().has('lucky') ? 3600 : 1800)) { slip = true; break; }
    }

    const fork = seg.fork ? { active: true, dx: 2.2, half: 0.45 } : null;
    const input = raceInput(player, true);
    const evs = stepCar(player, input, seg, { dt, relics: relics(), fork, trackGrip: track.theme.grip, slipstream: slip, finalLap });
    if (player.drifting) player._driftTotal = (player._driftTotal || 0) + dt;
    handleEvents(player, evs, true);
    race.steerVis = input.steer;

    for (const r of race.rivals) {
      const st = r.state;
      const rs = track.segments[Math.floor(st.z / SEG_LEN) % track.totalSegments];
      const rf = rs.fork ? { active: true, dx: 2.2, half: 0.45 } : null;
      if (st.finished) {
        // Cruise past the line at moderate speed so a finished car never sits
        // on the racing line as a hazard for cars still racing.
        const cruise = { gas: true, brake: false,
          steer: Math.max(-1, Math.min(1, (0 - st.x) * 1.2)), drift: false, nos: false };
        const savedTop = st.topSpeed;
        st.topSpeed = Math.min(savedTop, 3200);
        stepCar(st, cruise, rs, { dt, relics: new Set(), fork: rf, trackGrip: track.theme.grip, slipstream: false, finalLap: false });
        st.topSpeed = savedTop;
        // stepCar's gas accel fights its own decay, so clamp hard: a finished
        // car cruises at 3200, it does not keep racing at 4600.
        if (st.speed > 3200) st.speed = 3200;
        continue;
      }
      const diff = (player.z - st.z) / track.length;
      let bandTop = st.topSpeed;
      if (diff > 0.05) bandTop *= 1.06;
      else if (diff < -0.05) bandTop *= 0.96;
      st._rival = r;
      const savedTop = st.topSpeed;
      st.topSpeed = bandTop;
      const rin = aiInput(st);
      const revs = stepCar(st, rin, rs, { dt, relics: new Set(), fork: rf, trackGrip: track.theme.grip, slipstream: false, finalLap: false });
      st.topSpeed = savedTop;
      if (revs.includes('scrape')) spawnSparks(st);
      if (r.boss) {
        race.bossDropT -= dt;
        if (race.bossDropT <= 0) {
          race.bossDropT = 6 + race.seedRnd() * 3;
          const bseg = track.segments[Math.floor(st.z / SEG_LEN) % track.totalSegments];
          bseg.items.push({ type: 'emp', offset: st.x, on: true, temp: true, born: race.time });
        }
      }
      const rLap = Math.floor(st.z / track.length) + 1;
      if (rLap > race.def.laps && !st.finished) {
        st.finished = true; st.finishTime = race.time - race.raceStart;
        race.finishOrder.push({ name: r.name, color: r.color, time: st.finishTime, me: false });
      }
    }

    for (const r of race.rivals) {
      if (r.state.finished) continue;
      if (collideCars(player, r.state, relics())) {
        audio.crash();
        spawnSparks(player);
        if (!relics().has('spikes')) showMsg('BUMP!', 1);
      }
    }
    for (let i = 0; i < race.rivals.length; i++) {
      if (race.rivals[i].state.finished) continue;
      for (let j = i + 1; j < race.rivals.length; j++) {
        if (race.rivals[j].state.finished) continue;
        collideCars(race.rivals[i].state, race.rivals[j].state, new Set());
      }
    }

    checkItems(player, seg, true);
    for (const s of track.segments) {
      s.items = s.items.filter((it) => !it.temp || race.time - (it.born || 0) < 12);
    }

    if (playerLap > player.lap) {
      const lapTime = race.time - race.lapStart;
      player.lastLap = lapTime;
      if (player.bestLap == null || lapTime < player.bestLap) player.bestLap = lapTime;
      const key = race.def.id;
      if (!profile.bestLaps[key] || lapTime < profile.bestLaps[key]) profile.bestLaps[key] = lapTime;
      race.lapStart = race.time;
      player.lap = playerLap;
      if (playerLap <= race.def.laps) showMsg(`LAP ${playerLap}/${race.def.laps}`, 1.5);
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
    audio.engine(Math.max(0, Math.min(1, rpm)), speed01, player.drifting, player.boosting);

    race.shake = player.offroad ? 5 : player.drifting ? 2 : 0;
  }

  function handleEvents(car, evs, isPlayer) {
    for (const e of evs) {
      if (e === 'scrape' && isPlayer) { audio.scrape(); spawnSparks(car); }
      if (e === 'land' && isPlayer) showMsg('AIR TIME! +NOS', 1.2);
    }
  }

  function checkItems(car, seg, isPlayer) {
    if (!isPlayer) return;
    const lap = Math.floor(car.z / race.track.length) + 1;
    for (const it of seg.items) {
      if (it.takenLap === lap) continue;
      if (Math.abs(car.x - it.offset) > 0.42) continue;
      if (it.type === 'boost') {
        car.boostTimer = 1.5; it.takenLap = lap;
        audio.boost(); showMsg('BOOST!', 1);
      } else if (it.type === 'nitro') {
        const amt = car.nosMax * (relics().has('recycler') ? 0.5 : 0.35);
        car.nos = Math.min(car.nosMax, car.nos + amt); it.takenLap = lap;
        audio.pickup(); showMsg('+NOS', 1);
      } else if (it.type === 'oil') {
        it.takenLap = lap;
        if (relics().has('oilproof')) { showMsg('OIL IMMUNE', 1); continue; }
        if (keys.ArrowDown || keys.KeyS) { car.speed *= 0.6; showMsg('OIL — SAVED!', 1); continue; }
        car.spin = 1.2; audio.spin(); showMsg('SPIN OUT!', 1.2);
      } else if (it.type === 'ramp') {
        car.airborne = 0.9; it.takenLap = lap;
        audio.boost(); showMsg('AIR TIME!', 1);
      } else if (it.type === 'emp') {
        const gateOn = Math.floor(time / 0.45) % 2 === 0;
        if (!gateOn) continue;
        it.takenLap = lap;
        car.slowTimer = 2; car.nos *= 0.5;
        audio.crash(); showMsg('EMP HIT! -50% SPEED', 1.5);
      }
    }
  }

  function spawnSparks(car) {
    // Throttled: scrape fires every frame while on the wall, so cap the
    // live spark count and throw them sideways off the scraping edge.
    const live = race.particles.filter((p) => p.color === '#ffd319').length;
    if (live > 24) return;
    const side = car.x >= 0 ? 1 : -1;
    for (let i = 0; i < 5; i++) {
      race.particles.push({
        screen: true, x: W / 2 + side * (70 + Math.random() * 40), y: H * 0.9,
        vx: side * (60 + Math.random() * 140), vy: -40 - Math.random() * 100,
        life: 0.35, size: 1.5 + Math.random() * 2, color: '#ffd319',
      });
    }
  }

  function updateParticles(dt) {
    const p = race.player;
    if (p.drifting && race.particles.length < 120) {
      race.particles.push({
        screen: true, x: W / 2 + (Math.random() - 0.5) * 90, y: H * 0.9,
        vx: (Math.random() - 0.5) * 30, vy: -20 - Math.random() * 30,
        life: 0.9, size: 8 + Math.random() * 10, color: 'rgba(200,200,220,0.5)',
      });
    }
    if (race.wparticles.length < 40 && Math.random() < 0.3) {
      race.wparticles.push({
        z: p.z + 1000 + Math.random() * 9000,
        x: (Math.random() - 0.5) * 8, y: Math.random() * 2,
        life: 1, size: 1 + Math.random() * 2, color: race.track.theme.particleColor,
      });
    }
    for (const arr of [race.particles, race.wparticles]) {
      for (let i = arr.length - 1; i >= 0; i--) {
        const pt = arr[i];
        pt.life -= dt * (pt.screen ? 1.4 : 0.25);
        if (pt.screen) { pt.x += pt.vx * dt; pt.y += pt.vy * dt; }
        if (pt.life <= 0) arr.splice(i, 1);
      }
    }
  }

  function standings() {
    const all = [{ name: 'YOU', color: carColor(), car: race.player, me: true }];
    for (const r of race.rivals) all.push({ name: r.name, color: r.color, car: r.state, me: false });
    // Finished cars rank by finish time (earliest first); the rest by distance.
    // (A car that finished first must not lose its place to a later finisher
    // just because its z froze at the line while the other kept driving.)
    all.sort((a, b) => {
      const af = a.car.finished, bf = b.car.finished;
      if (af && bf) return a.car.finishTime - b.car.finishTime;
      if (af) return -1;
      if (bf) return 1;
      return b.car.z - a.car.z;
    });
    return all;
  }

  function finishRace() {
    const order = standings();
    const place = order.findIndex((o) => o.me) + 1;
    let credits = [300, 200, 150, 100, 60, 30][place - 1] || 30;
    const best = race.player.bestLap;
    if (best != null && best < race.def.par) credits += 50;
    credits += Math.floor((race.player._driftTotal || 0) * 2);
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
    if (place === 1) audio.win(); else audio.lose();

    const rows = order.map((o) => ({
      name: o.name, color: o.color, me: o.me,
      time: o.me ? fmtTime(race.player.finishTime) : (o.car.finished ? fmtTime(o.car.finishTime) : `+${((race.player.z - o.car.z) / 1000).toFixed(1)} km`),
    }));
    results = {
      title: isBoss ? (place === 1 ? 'BOSS DOWN!' : 'BOSS WINS') : (place === 1 ? 'VICTORY!' : 'RACE OVER'),
      sub: `${race.def.name} · ${race.mode === 'boss' ? 'BOSS DUEL' : race.mode === 'champ' ? 'CHAMPIONSHIP' : 'SINGLE RACE'} · You finished ${place}/${order.length}`,
      rows, credits,
      buttons: isBoss ? ['continue'] : race.mode === 'champ' ? ['next', 'garage', 'title'] : ['retry', 'garage', 'title'],
      place, mode: race.mode, _track: race.def.id,
    };
    screen = 'results';
    race = null;
  }

  // ------------------------------------------------------------- menus
  function backToTitle() { screen = 'title'; }

  function handleButton(id) {
    audio.unlock(); audio.click();
    if (id === 'champ') { screen = 'series'; return; }
    if (id === 'single') { screen = 'tracks'; return; }
    if (id === 'garage') { screen = 'garage'; return; }
    if (id === 'settings') { screen = 'settings'; return; }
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
      profile.car = cid; save(); screen = 'title'; return;
    }
    if (id.startsWith('up:')) {
      const uid = id.slice(3);
      const lv = profile.levels[uid] || 0;
      const u = UPGRADES.find((x) => x.id === uid);
      if (lv >= u.max || profile.credits < u.costs[lv]) return;
      profile.credits -= u.costs[lv];
      profile.levels[uid] = lv + 1;
      save(); return;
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
      save(); return;
    }
    if (id.startsWith('paint:')) {
      const [, slot, pid] = id.split(':');
      profile.colors[slot] = pid; save(); return;
    }
    if (id.startsWith('diff:')) { profile.settings.difficulty = id.slice(5); save(); return; }
    if (id.startsWith('quality:')) { profile.settings.quality = id.slice(8); save(); return; }
    if (id.startsWith('trans:')) { profile.settings.transmission = id.slice(6); save(); return; }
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
    if (id === 'resume') { screen = 'race'; return; }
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
        return;
      }
      backToTitle(); return;
    }
    if (id === 'retry') { if (results) startRace(results._track || 'coast', 'single'); return; }
    if (id === 'garage') { screen = 'garage'; return; }
    if (id === 'title') { backToTitle(); return; }
  }

  // ------------------------------------------------------------- input
  canvas.addEventListener('click', (e) => {
    audio.unlock();
    const rect = canvas.getBoundingClientRect();
    const cx = (e.clientX - rect.left) * (W / rect.width);
    const cy = (e.clientY - rect.top) * (H / rect.height);
    for (const b of buttons) {
      if (b.disabled) continue;
      if (cx >= b.x && cx <= b.x + b.w && cy >= b.y && cy <= b.y + b.h) {
        if (b.id.startsWith('vol:')) {
          const key = b.id.slice(4);
          const v = Math.max(0, Math.min(1, (cx - b.x) / b.w));
          profile.settings.volumes[key] = v;
          audio.setVolumes(profile.settings.volumes);
          save();
          return;
        }
        handleButton(b.id);
        return;
      }
    }
  });
  canvas.addEventListener('mousemove', (e) => {
    const rect = canvas.getBoundingClientRect();
    const cx = (e.clientX - rect.left) * (W / rect.width);
    const cy = (e.clientY - rect.top) * (H / rect.height);
    hover = null;
    for (const b of buttons) {
      if (cx >= b.x && cx <= b.x + b.w && cy >= b.y && cy <= b.y + b.h) { hover = b.id; break; }
    }
  });
  window.addEventListener('keydown', (e) => {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
    audio.unlock();
    keys[e.code] = true;
    if (e.code === 'KeyM') { audio.setMuted(!audio.isMuted()); }
    if (e.code === 'KeyC' && screen === 'race' && race) { race.cameraMode = race.cameraMode === 'high' ? 'chase' : 'high'; }
    if (e.code === 'KeyC' && screen === 'title') { screen = 'cars'; }
    if (e.code === 'KeyR' && screen === 'race' && race) {
      race.player.x = 0; race.player.speed *= 0.5; showMsg('RESET', 1);
    }
    if (e.code === 'KeyP' && screen === 'race') screen = 'pause';
    if (e.code === 'Escape' && screen === 'pause') screen = 'race';
    if (e.code === 'KeyE' && profile.settings.transmission === 'manual' && race) {
      race.player.gear = Math.min(5, (race.player.gear || 1) + 1);
    }
    if (e.code === 'KeyQ' && profile.settings.transmission === 'manual' && race) {
      race.player.gear = Math.max(1, (race.player.gear || 1) - 1);
    }
  });
  window.addEventListener('keyup', (e) => { keys[e.code] = false; });

  // --------------------------------------------------------- shot poses
  function setupShot() {
    if (shotMode === 'title') {
      screen = 'title';
      setTimeout(() => { window.__shotReady = true; }, 400);
    } else if (shotMode === 'start') {
      startRace('coast', 'single');
      race.countdown = 0.01;
      setTimeout(() => { window.__shotReady = true; }, 600);
    } else if (shotMode === 'race') {
      startRace('city', 'single');
      autopilot = true;
      race.countdown = 0;
      race.phase = 'racing';
      race.raceStart = 0; race.lapStart = 0;
      race.player.z = race.track.length * 1.4 + 4000;
      race.player.speed = 7800; race.player.x = 0.1;
      race.player.nos = 2;
      race.rivals.forEach((r, i) => {
        r.state.z = race.player.z + 1200 + i * 900;
        r.state.x = -0.6 + i * 0.3; r.state.speed = 7000 + i * 200;
      });
      race.player.lap = 2;
      setTimeout(() => { window.__shotReady = true; }, 600);
    } else if (shotMode === 'podium') {
      results = {
        title: 'VICTORY!', sub: 'Sunset Coast · SINGLE RACE · You finished 1/6',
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
      setTimeout(() => { window.__shotReady = true; }, 400);
    }
  }

  // -------------------------------------------------------------- loop
  function frame(ts) {
    requestAnimationFrame(frame);
    const dt = Math.min(0.05, (ts - lastTs) / 1000 || 0.016);
    lastTs = ts;
    time += dt;
    audio.setVolumes(profile.settings.volumes);

    if (screen === 'race' && race) {
      updateRace(dt);
      // finishRace() can set race=null mid-tick; only render if still racing.
      if (screen === 'race' && race) renderRace();
    } else if (screen === 'pause' && race) {
      renderRace();
      buttons = UI.drawPause(renderer.ctx, W, H);
    } else {
      renderMenu(dt);
    }
  }

  function renderRace() {
    const player = race.player;
    const order = standings();
    const place = order.findIndex((o) => o.me) + 1;
    const speed01 = Math.min(1, player.speed / player.topSpeed);
    renderer.render({
      track: race.track,
      player,
      rivals: race.rivals.map((r) => ({ ...r, x: r.state.x, z: r.state.z, finished: r.state.finished })),
      particles: [...race.particles, ...race.wparticles.map((p) => ({ ...p, screen: false }))],
      time: time * 1000,
      cameraMode: race.cameraMode || 'chase',
      fovKick: player.boosting ? 14 : speed01 > 0.92 ? 5 : 0,
      shake: race.shake || 0,
      quality: profile.settings.quality,
      playerCar: { color: carColor() },
      underglow: underglowColor(),
      steerVis: race.steerVis || 0,
      speed01,
    });
    const dots = [];
    const mm = race.minimap;
    const prog = (c) => ((c.z % race.track.length) / race.track.length);
    const pi = Math.floor(prog(player) * (mm.length - 1));
    dots.push({ x: mm[pi].x, y: mm[pi].y, color: '#ffd319', me: true });
    for (const r of race.rivals) {
      const i = Math.floor(prog(r.state) * (mm.length - 1));
      dots.push({ x: mm[i].x, y: mm[i].y, color: r.color, me: false });
    }
    if (race.phase === 'countdown') {
      UI.drawCountdown(renderer.ctx, W, H, Math.max(0, Math.ceil(race.countdown)));
    } else {
      UI.drawHUD(renderer.ctx, W, H, {
        place, total: order.length,
        lap: Math.min(race.def.laps, Math.floor(player.z / race.track.length) + 1),
        laps: race.def.laps,
        time: Math.max(0, race.time - race.raceStart),
        lastLap: player.lastLap, bestLap: player.bestLap,
        speedKmh: Math.round(player.speed * 0.045),
        rpm01: Math.max(0, Math.min(1, (player.gear ? (0.3 + (speed01 * 5 - (player.gear - 1)) * 0.7) : speed01))),
        nos01: player.nos / player.nosMax,
        boosting: player.boosting, drifting: player.drifting,
        driftTime: player.driftTime,
        relics: profile.equipped.map((id) => relicById(id).name),
        msg: race.msg, msgT: race.msgT,
        trackName: race.def.name,
        minimap: race.minimap, dots,
        finalLap: Math.floor(player.z / race.track.length) + 1 === race.def.laps,
        gear: player.gear || 1,
        manual: profile.settings.transmission === 'manual',
      });
    }
    buttons = [];
  }

  function renderMenu(dt) {
    // Attract mode: slow auto-drive on the coast track behind the menu.
    attractZ += dt * 2600;
    const fakePlayer = { z: attractZ, x: Math.sin(attractZ * 0.00004) * 0.4, speed: 5200, topSpeed: 8200, nosMax: 3, nos: 2, boosting: false, drifting: false, driftDir: 1, gear: 3 };
    renderer.render({
      track: attractTrack, player: fakePlayer, rivals: [], particles: [],
      time: time * 1000, cameraMode: 'chase', fovKick: 0, shake: 0,
      quality: profile.settings.quality,
      playerCar: { color: carColor() }, underglow: underglowColor(),
      steerVis: 0, speed01: 0.6,
    });
    renderer.ctx.fillStyle = 'rgba(5,5,18,0.45)';
    renderer.ctx.fillRect(0, 0, W, H);
    const ctx = renderer.ctx;
    const prof = { carName: curCar().name, credits: profile.credits, wins: profile.wins };
    if (screen === 'title') buttons = UI.drawTitle(ctx, W, H, prof);
    else if (screen === 'tracks') {
      buttons = UI.drawTrackSelect(ctx, W, H, TRACKS, TRACKS.map((t) => profile.unlockedTracks.includes(t.id)));
    } else if (screen === 'garage') {
      buttons = UI.drawGarage(ctx, W, H, {
        credits: profile.credits, levels: profile.levels, upgrades: UPGRADES,
        relics: RELICS, equipped: profile.equipped, ownedRelics: profile.ownedRelics,
        colors: profile.colors, palette: PALETTE, carName: curCar().name,
      });
    } else if (screen === 'settings') {
      buttons = UI.drawSettings(ctx, W, H, {
        difficulty: profile.settings.difficulty, quality: profile.settings.quality,
        transmission: profile.settings.transmission, volumes: profile.settings.volumes,
      });
    } else if (screen === 'series') {
      buttons = UI.drawSeries(ctx, W, H, SERIES.map((s) => ({
        tracks: s.tracks.map((id) => trackById(id).name),
        boss: bossById(s.boss).name,
      })), { series: profile.series, seriesDone: profile.seriesDone });
    } else if (screen === 'boss' && pendingBoss) {
      buttons = UI.drawBossIntro(ctx, W, H, bossById(pendingBoss));
    } else if (screen === 'results' && results) {
      buttons = UI.drawResults(ctx, W, H, results);
    } else if (screen === 'cars') {
      buttons = UI.drawCarSelect(ctx, W, H, CARS, profile.ownedCars, profile.credits, profile.car);
    }
  }

  if (shotMode) setupShot();
  requestAnimationFrame(frame);

  return {
    state() {
      return {
        screen,
        credits: profile.credits,
        player: race ? {
          lap: Math.floor(race.player.z / race.track.length) + 1,
          place: race ? standings().findIndex((o) => o.me) + 1 : null,
          speed: Math.round(race.player.speed),
          x: Number(race.player.x.toFixed(2)),
          z: Math.round(race.player.z),
          nos: Number(race.player.nos.toFixed(2)),
          finished: race.player.finished,
        } : null,
        raceTime: race ? Number(Math.max(0, race.time - race.raceStart).toFixed(1)) : null,
        rivals: race ? race.rivals.map((r) => ({ name: r.name, z: Math.round(r.state.z), speed: Math.round(r.state.speed) })) : [],
      };
    },
    setAutopilot(v) { autopilot = v; },
    debugStart(trackId) { startRace(trackId || 'coast', 'single'); },
    debugBoss(bossId) {
      const b = bossById(bossId || 'wraith');
      startRace(b.track, 'boss', b);
    },
  };
}
