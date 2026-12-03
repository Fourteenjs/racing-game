// physics.js — arcade 3D physics for Neon Velocity (real-3D edition).
// A car lives on the track spline: s (arc distance along the track), d
// (lateral offset in world units, |d| <= ROAD_HALF is on the road), speed,
// yaw (heading offset from the track tangent), y (air height above the road).
// Speeds in world units/sec.
//
// ZERO OBSTACLES: there is no spin-out, no slow-down penalty, no hazard
// state anywhere in this file. The only ways to lose speed are braking,
// drifting, going off-road, or being rammed — pure racing.

import { ROAD_HALF } from '../data/tracks.js';
import { NITRO, REWIND } from '../data/cars.js';
import { clamp } from './math3.js';

export function makeCarState(stats) {
  return {
    s: 0, d: 0, y: 0, yVel: 0, speed: 0, yaw: 0,
    topSpeed: stats.topSpeed, accel: stats.accel, grip: stats.grip,
    nosPower: stats.nosPower, nosMax: stats.nosMax, mass: stats.mass,
    driftCharge: stats.driftCharge,
    nos: stats.nosMax * 0.6, // start with a 60% tank
    drifting: false, driftTime: 0, driftDir: 0, driftChain: 0, driftScore: 0,
    boosting: false, nosLevel: 0, nosHold: 0, perfectNos: 0, boostTimer: 0,
    airborne: 0, offroad: false,
    lap: 1, lastLap: null, bestLap: null,
    finished: false, finishTime: null,
    gear: 1,
  };
}

// One physics step for a single car.
// input: { gas, brake, steer (-1..1), drift, nos, nosReleased }
// spline: TrackSpline; trackGrip: theme grip; relics: Set
// opts: { dt, slipstream, finalLap, branch (branch zone or null) }
// Returns events: ['perfect'|'driftbank'|'land'|'scrape'|'nosend'|...]
export function stepCar(car, input, spline, trackGrip, relics, opts) {
  const dt = opts.dt;
  const events = [];

  const sm = spline.at(car.s);
  const branch = opts.branch || null;
  const half = ROAD_HALF + (branch && Math.sign(car.d) === branch.side ? branch.extraWidth : 0);

  // --- nitro: 3 levels by hold time; perfect nitro in the green zone.
  if (input.nos && car.nos > 0.05 && car.speed > 8) {
    if (!car.boosting) {
      car.boosting = true;
      car.nosHold = 0;
      const frac = car.nos / car.nosMax;
      car.perfectNos = (frac >= NITRO.greenLow && frac <= NITRO.greenHigh) ? NITRO.perfectSecs : 0;
      if (car.perfectNos > 0) events.push('perfect');
    }
    car.nosHold += dt;
    car.nosLevel = car.nosHold >= NITRO.levels[2].minHold ? 3
      : car.nosHold >= NITRO.levels[1].minHold ? 2 : 1;
    const lvl = NITRO.levels[car.nosLevel - 1];
    const power = car.perfectNos > 0 ? NITRO.perfectPower : car.nosPower * (lvl.power / 1.45);
    const drain = lvl.drain * (relics.has('saver') ? 0.75 : 1);
    car.nos = Math.max(0, car.nos - drain * dt * (car.nosMax / 3.2));
    car._nosPower = power;
    if (car.perfectNos > 0) car.perfectNos -= dt;
    if (car.nos <= 0) { car.boosting = false; car.nosLevel = 0; }
  } else if (car.boosting) {
    car.boosting = false;
    car.nosLevel = 0;
    if (input.nosReleased) events.push('nosend');
  }

  // --- longitudinal ---
  let targetTop = car.topSpeed;
  if (relics.has('fury') && opts.finalLap) targetTop *= 1.08;
  if (relics.has('aero') && !car.boosting) targetTop *= 1.04;
  if (relics.has('light')) targetTop *= 0.98;
  if (car.boosting) targetTop *= car._nosPower || car.nosPower;
  if (car.boostTimer > 0) { targetTop *= 1.3; car.boostTimer -= dt; }
  if (opts.slipstream) targetTop *= relics.has('slipmaster') ? 1.16 : 1.08;
  if (branch && Math.sign(car.d) === branch.side && Math.abs(car.d) > ROAD_HALF) {
    targetTop *= branch.bonus; // shortcut lane is faster
  }

  let accel = car.accel;
  if (relics.has('light')) accel *= 1.06;
  if (car.airborne > 0) accel *= 0.3;

  if (input.gas) {
    car.speed += accel * dt;
    if (car.speed > targetTop) car.speed += (targetTop - car.speed) * 2.2 * dt;
  } else if (input.brake) {
    car.speed -= car.accel * 1.35 * dt;
    if (car.speed < -18) car.speed = -18;
  } else {
    car.speed -= car.speed * 0.35 * dt;
    if (car.speed < 0) car.speed = 0;
  }
  if (car.speed > targetTop && !car.boosting && car.boostTimer <= 0) {
    car.speed += (targetTop - car.speed) * 1.2 * dt;
  }
  if (car.speed < 0) car.speed = 0;

  // Drift charges NOS.
  if (car.drifting) {
    const rate = car.driftCharge * (relics.has('driftking') ? 2 : 1);
    car.nos = Math.min(car.nosMax, car.nos + rate * dt);
  }

  // --- steering + drift ---
  const speed01 = Math.min(1, car.speed / car.topSpeed);
  const grip = car.grip * trackGrip * (car.airborne > 0 ? 0.25 : 1);
  let steerAuthority = grip * (0.55 + 0.45 * speed01);
  if (relics.has('corner') && speed01 > 0.6) steerAuthority *= 1.1;
  let steer = input.steer * steerAuthority;
  const wantDrift = input.drift && speed01 > 0.45 && Math.abs(input.steer) > 0.45;
  if (wantDrift && !car.drifting) {
    car.drifting = true; car.driftTime = 0; car.driftDir = Math.sign(input.steer);
    car.driftChain += 1;
  }
  if (car.drifting) {
    car.driftTime += dt;
    steer *= 1.5;
    car.speed *= (1 - 0.1 * dt); // drift scrubs a little speed
    if (!input.steer || Math.sign(input.steer) !== car.driftDir || speed01 < 0.35) {
      // Bank the drift chain when the drift ends cleanly.
      if (car.driftTime > 0.4) {
        car.driftScore += Math.floor(car.driftTime * 10) * car.driftChain;
        events.push('driftbank');
      }
      car.drifting = false;
      car.driftChain = 0;
    }
  }
  // Yaw: heading offset from the track tangent; steering turns the car.
  car.yaw += steer * dt * (1.6 + speed01 * 1.4);
  car.yaw *= (1 - 2.2 * dt); // heading relaxes back to the tangent
  car.yaw = clamp(car.yaw, -0.6, 0.6);
  // Lateral movement follows the yaw.
  car.d += Math.sin(car.yaw) * car.speed * dt * 1.15;
  // Centrifugal push on curves (track curvature pushes the car outward).
  car.d -= sm.curv * car.speed * dt * 0.35 * (1 - grip * 0.5);

  // --- road bounds: off-road slows you gently; the guardrail just bounces.
  const onRoad = Math.abs(car.d) <= half;
  car.offroad = !onRoad;
  if (!onRoad) {
    const slow = relics.has('guard') ? 0.3 : 0.5;
    car.speed *= (1 - slow * dt);
    const limit = half + 1.2;
    if (Math.abs(car.d) > limit) {
      events.push('scrape');
      car.speed *= (1 - (relics.has('guard') ? 0.2 : 0.5) * dt);
      car.d = clamp(car.d, -limit, limit);
      car.yaw *= 0.4;
    }
  }

  // --- air time (ramps): forgiving landing, NOS refill on touchdown.
  if (car.yVel !== 0 || car.y > 0) {
    car.yVel -= 22 * dt; // gravity
    car.y += car.yVel * dt;
    if (car.y <= 0) {
      car.y = 0;
      const wasAir = car.airborne > 0;
      car.yVel = 0;
      car.airborne = 0;
      if (wasAir) {
        car.nos = Math.min(car.nosMax, car.nos + 0.9);
        events.push('land');
      }
    } else {
      car.airborne += dt;
    }
  }

  // Advance along the track.
  car.s += car.speed * dt;

  // Gear indicator: 5 gears by speed fraction.
  car.gear = 1 + Math.min(4, Math.floor(speed01 * 5));

  return events;
}

// Car-car collision in (s, d) space. Pushes the cars apart laterally and
// exchanges a little speed. Returns 'hit' | 'takedown' | null.
// A takedown happens when the attacker is much faster and hits the victim
// from the rear or side — the victim spins out (the attacker never does).
export function collideCars(a, b, relicsA, relSpeed) {
  const ds = Math.abs(a.s - b.s);
  if (ds > 5.5) return null;
  const dd = Math.abs(a.d - b.d);
  if (dd > 2.6) return null;
  const push = 0.9;
  const massA = a.mass, massB = b.mass;
  if (a.d <= b.d) { a.d -= push * (massB / massA) * 0.5; b.d += push * (massA / massB) * 0.5; }
  else { a.d += push * (massB / massA) * 0.5; b.d -= push * (massA / massB) * 0.5; }
  const loss = relicsA && relicsA.has('spikes') ? 0 : 0.1;
  a.speed *= (1 - loss * (massB / massA));
  b.speed *= (1 - 0.1 * (massA / massB));
  // Takedown: attacker at least 14 u/s faster, hitting from behind/side.
  if (relSpeed > 14 && a.s <= b.s + 2) return 'takedown';
  return 'hit';
}

// Slipstream check: is `a` directly behind `b` (within range, same lane)?
export function inSlipstream(a, b, range) {
  const ds = b.s - a.s;
  if (ds <= 0 || ds > range) return false;
  return Math.abs(a.d - b.d) < 3;
}

// ------------------------------------------------------------ rewind
// Ring buffer of race snapshots at REWIND.rate Hz, holding REWIND.seconds.
export class RewindBuffer {
  constructor() {
    this.buf = [];
    this.max = Math.floor(REWIND.seconds * REWIND.rate);
  }
  push(snapshot) {
    this.buf.push(snapshot);
    if (this.buf.length > this.max) this.buf.shift();
  }
  // Pop the newest snapshot (rewind one step back in time).
  pop() {
    return this.buf.length ? this.buf.pop() : null;
  }
  // Newest snapshot without removing it.
  peek() {
    return this.buf.length ? this.buf[this.buf.length - 1] : null;
  }
  get length() { return this.buf.length; }
  clear() { this.buf = []; }
}
