// cars.js — cars, upgrades, relics, rivals, bosses, radio stations, nitro.
// Speeds are in 3D world units/sec: a lap is ~50-60s at top speed.
// All numbers tuned so a starter car can win Sunset Coast on Rookie and a
// fully tuned Phantom Hyper can challenge THE SOVEREIGN.

export const PALETTE = [
  { id: 'magenta', name: 'Cyber Magenta', hex: '#ff2e88' },
  { id: 'cyan', name: 'Electric Cyan', hex: '#00e5ff' },
  { id: 'orange', name: 'Sunset Orange', hex: '#ff7a2a' },
  { id: 'lime', name: 'Toxic Lime', hex: '#a6ff00' },
  { id: 'black', name: 'Midnight Black', hex: '#1a1a26' },
  { id: 'gold', name: 'Gold Chrome', hex: '#ffd319' },
];

// topSpeed in world units/sec, accel in units/sec^2, grip 0..1 (steering
// authority), nosPower multiplier while boosting, nosMax seconds of tank,
// mass (heavier = shoves rivals, slower accel), driftCharge (NOS per drift sec)
export const CARS = [
  {
    id: 'spectre', name: 'Spectre GT', tag: 'STARTER',
    desc: 'Classic 80s sports car. Balanced in speed, acceleration and handling.',
    color: '#ff2e88', topSpeed: 88, accel: 52, grip: 0.62, nosPower: 1.5,
    nosMax: 3.2, mass: 1.0, driftCharge: 0.5, price: 0,
  },
  {
    id: 'valkyrie', name: 'Valkyrie Drift', tag: 'DRIFT',
    desc: 'Light coupe with razor steering. Charges NOS twice as fast while drifting.',
    color: '#00e5ff', topSpeed: 92, accel: 58, grip: 0.78, nosPower: 1.55,
    nosMax: 3.4, mass: 0.85, driftCharge: 1.0, price: 800,
  },
  {
    id: 'titan', name: 'Titan Muscle', tag: 'POWER',
    desc: 'Heavy muscle car. Huge top speed and mass — shoves rivals aside.',
    color: '#ff7a2a', topSpeed: 98, accel: 46, grip: 0.5, nosPower: 1.45,
    nosMax: 3.0, mass: 1.5, driftCharge: 0.35, price: 1500,
  },
  {
    id: 'phantom', name: 'Phantom Hyper', tag: 'AERO',
    desc: 'Futuristic aero supercar. Extreme acceleration, almost no drag.',
    color: '#b45cff', topSpeed: 96, accel: 68, grip: 0.66, nosPower: 1.65,
    nosMax: 3.8, mass: 0.9, driftCharge: 0.55, price: 2600,
  },
  {
    id: 'omega', name: 'Omega Prototype', tag: 'BOSS REWARD',
    desc: 'Experimental plasma racer. Unlocked only by beating THE SOVEREIGN.',
    color: '#ffd319', topSpeed: 105, accel: 72, grip: 0.72, nosPower: 1.8,
    nosMax: 4.5, mass: 0.95, driftCharge: 0.7, price: 0, bossOnly: true,
  },
];

export function carById(id) {
  return CARS.find((c) => c.id === id) || CARS[0];
}

// ------------------------------------------------------------ upgrades
// 4 categories x 4 levels. cost in CR. Each level multiplies the stat.
export const UPGRADES = [
  { id: 'engine', name: 'Engine', desc: 'Top speed +6% per level', max: 4,
    costs: [200, 450, 900, 1600], apply: (s, lv) => { s.topSpeed *= 1 + 0.06 * lv; } },
  { id: 'turbo', name: 'Turbocharger', desc: 'Acceleration +8% per level', max: 4,
    costs: [200, 450, 900, 1600], apply: (s, lv) => { s.accel *= 1 + 0.08 * lv; } },
  { id: 'tires', name: 'Tires & Suspension', desc: 'Grip +7% and drift stability per level', max: 4,
    costs: [200, 450, 900, 1600], apply: (s, lv) => { s.grip = Math.min(0.92, s.grip * (1 + 0.07 * lv)); s.driftCharge *= 1 + 0.1 * lv; } },
  { id: 'nitrous', name: 'Nitrous System', desc: 'NOS tank +20% and boost power +5% per level', max: 4,
    costs: [250, 500, 1000, 1800], apply: (s, lv) => { s.nosMax *= 1 + 0.2 * lv; s.nosPower *= 1 + 0.05 * lv; } },
];

export function applyUpgrades(car, levels) {
  const s = { topSpeed: car.topSpeed, accel: car.accel, grip: car.grip,
    nosPower: car.nosPower, nosMax: car.nosMax, mass: car.mass, driftCharge: car.driftCharge };
  for (const u of UPGRADES) {
    const lv = levels[u.id] || 0;
    if (lv > 0) u.apply(s, lv);
  }
  return s;
}

export function upgradeCost(id, level) {
  const u = UPGRADES.find((x) => x.id === id);
  return u ? u.costs[level] : 0;
}

// --------------------------------------------------------------- relics
// 12 passive perks. Equip at most 3 at once. Each has a CR price.
export const RELICS = [
  { id: 'driftking', name: 'Drift King', cost: 600,
    desc: 'NOS fills 2x faster while drifting.' },
  { id: 'spikes', name: 'Bumper Spikes', cost: 500,
    desc: 'Hitting a rival costs you no speed.' },
  { id: 'saver', name: 'Nitro Saver', cost: 450,
    desc: 'NOS drains 25% slower.' },
  { id: 'slipmaster', name: 'Slipstream Master', cost: 550,
    desc: 'Big speed boost when tailing a rival.' },
  { id: 'launch', name: 'Starting Boost', cost: 400,
    desc: 'Launch hard the instant the light goes green.' },
  { id: 'aero', name: 'Aero Tune', cost: 500,
    desc: '+4% top speed while NOS is not active.' },
  { id: 'light', name: 'Lightweight Frame', cost: 650,
    desc: 'Acceleration +6%, top speed -2%.' },
  { id: 'recycler', name: 'Nitro Recycler', cost: 450,
    desc: 'Nitro canisters refill +50% instead of +35%.' },
  { id: 'corner', name: 'Cornering Pro', cost: 550,
    desc: 'Steering +10% at high speed.' },
  { id: 'guard', name: 'Crash Guard', cost: 400,
    desc: 'Wall scrape penalty halved.' },
  { id: 'lucky', name: 'Lucky Draft', cost: 350,
    desc: 'Slipstream range doubled.' },
  { id: 'fury', name: 'Final Lap Fury', cost: 700,
    desc: '+8% top speed on the final lap.' },
];

export function relicById(id) {
  return RELICS.find((r) => r.id === id);
}

// --------------------------------------------------------------- rivals
// 5 regular rivals with distinct driving personalities. skill 0..1 scales
// their top speed and cornering; style changes aggression and line choice.
export const RIVALS = [
  { id: 'vex', name: 'VEX', color: '#ff3b30', skill: 0.86, style: 'rammer',
    desc: 'Aggressive rammer. Will shove you off your line.' },
  { id: 'nova', name: 'NOVA', color: '#00e5ff', skill: 0.9, style: 'technical',
    desc: 'Clean technical driver. Perfect in corners, weak on straights.' },
  { id: 'orion', name: 'ORION', color: '#ffd319', skill: 0.88, style: 'straight',
    desc: 'Straight-line specialist. Untouchable on long sweepers.' },
  { id: 'luna', name: 'LUNA', color: '#b45cff', skill: 0.84, style: 'steady',
    desc: 'Steady and mistake-free. Never spins, never crashes.' },
  { id: 'blaze', name: 'BLAZE', color: '#ff7a2a', skill: 0.92, style: 'rammer',
    desc: 'The fastest rival. Aggressive, fearless, always hunting you.' },
];

// --------------------------------------------------------------- bosses
// 3 mini-bosses (1v1 duels after each 2-track series) + THE SOVEREIGN.
export const BOSSES = [
  { id: 'wraith', name: 'WRAITH', color: '#8a2be2', skill: 0.94, track: 'city', style: 'technical',
    desc: 'Mini-boss I. A ghost in the neon fog. Untouchable in the tunnels.' },
  { id: 'nightmare', name: 'NIGHTMARE', color: '#ff2e63', skill: 0.96, track: 'dock', style: 'rammer',
    desc: 'Mini-boss II. A nightmare of steel that blocks the shortcut.' },
  { id: 'eclipse', name: 'ECLIPSE', color: '#1a1a26', skill: 0.97, track: 'cavern', style: 'technical',
    desc: 'Mini-boss III. Total darkness — only its underglow gives it away.' },
  { id: 'sovereign', name: 'THE SOVEREIGN', color: '#0a0a0a', skill: 1.0, track: 'orbital', style: 'technical',
    desc: 'FINAL BOSS. A giant dark-aura car with perfect lines and blistering speed. Beat it to unlock the Omega Prototype and the champion crown (+2,500 CR).' },
];

export function bossById(id) {
  return BOSSES.find((b) => b.id === id);
}

// Championship series: every 2 tracks, then a boss duel.
export const SERIES = [
  { tracks: ['coast', 'city'], boss: 'wraith' },
  { tracks: ['dock', 'volcano'], boss: 'nightmare' },
  { tracks: ['cavern', 'orbital'], boss: 'eclipse' },
];
export const FINAL_BOSS = 'sovereign';

// --------------------------------------------------------- nitro (Asphalt)
// 3 levels: tap = short L1 burst, medium hold = L2, full hold = L3 burn.
// Activating while the tank is in the green zone = PERFECT NITRO bonus.
export const NITRO = {
  greenLow: 0.6, greenHigh: 0.9, // green zone on the NOS bar
  levels: [
    { power: 1.3, drain: 0.55, minHold: 0.0, name: 'NITRO L1' },
    { power: 1.45, drain: 0.8, minHold: 0.25, name: 'NITRO L2' },
    { power: 1.6, drain: 1.15, minHold: 0.6, name: 'NITRO L3' },
  ],
  perfectPower: 1.85,
  perfectSecs: 1.0,
  takedownReward: 200,
  nearMissReward: 50,
  airTimeReward: 100,
};

// --------------------------------------------------------------- rewind
export const REWIND = {
  seconds: 4,      // how far back a rewind reaches
  usesPerRace: 3,  // limited uses per race
  rate: 30,        // snapshots per second
};

// -------------------------------------------------------- radio stations
// 3 procedural synthwave stations (Forza Horizon radio feel). Keys 1/2/3.
export const RADIO = [
  { id: 'neon', name: 'NEON FM', tag: 'Synthwave Drive', bpm: 112, root: 55, minor: true, wave: 'sawtooth' },
  { id: 'midnight', name: 'MIDNIGHT FM', tag: 'Bass Pulse', bpm: 128, root: 49, minor: true, wave: 'square' },
  { id: 'sunset', name: 'SUNSET FM', tag: 'Retro Cruise', bpm: 96, root: 65.41, minor: false, wave: 'triangle' },
];
