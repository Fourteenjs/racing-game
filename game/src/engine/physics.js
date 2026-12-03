// Arcade physics for Neon Velocity — Ultimate Edition.
// A car has: z (distance along the track), x (lateral offset in road
// half-widths, -1..1 is on the road), speed, plus drift/NOS/air state.
// All units: z in world units, speed in world units/sec, dt in seconds.
// Physics is pure functions + a small per-car state object; no DOM, no audio
// here (the game layer wires sound effects to the events returned).

export const MAX_CENTRIFUGAL = 0.31;

export function makeCarState(stats) {
  return {
    z: 0, x: 0, speed: 0,
    // stats (already upgraded)
    topSpeed: stats.topSpeed, accel: stats.accel, grip: stats.grip,
    nosPower: stats.nosPower, nosMax: stats.nosMax, mass: stats.mass,
    driftCharge: stats.driftCharge,
    nos: stats.nosMax * 0.6, // start with a 60% tank
    drifting: false, driftTime: 0, driftDir: 0,
    boosting: false, boostTimer: 0, // boost-pad timer
    airborne: 0, // seconds left in the air after a ramp
    spin: 0, // seconds left spinning after oil
    slowTimer: 0, slowFactor: 1, // EMP penalty
    offroad: false,
    lap: 1, lapStart: 0, lastLap: null, bestLap: null,
    finished: false, finishTime: null,
    gear: 1,
  };
}

// One physics step for a single car.
// input: { gas, brake, steer (-1..1), nos }
// seg: the segment under the car { curve, grip }
// opts: { dt, relics:Set, fork:{active, dx, half} , trackGrip }
// Returns events: ['scrape'|'oil'|'boost'|'nitro'|'emp'|'ramp'|'land'|...]
export function stepCar(car, input, seg, opts) {
  const dt = opts.dt;
  const events = [];
  const relics = opts.relics || new Set();
  const trackGrip = opts.trackGrip ?? 1;

  if (car.spin > 0) {
    car.spin -= dt;
    car.speed *= (1 - 2.2 * dt);
    if (car.speed < 0) car.speed = 0;
    return events;
  }

  const onFork = opts.fork && opts.fork.active;
  const forkDx = onFork ? opts.fork.dx : 0;
  const forkHalf = onFork ? opts.fork.half : 0;

  // --- longitudinal ---
  const boosting = input.nos && car.nos > 0 && car.speed > 500;
  car.boosting = boosting;
  let targetTop = car.topSpeed * car.slowFactor;
  if (relics.has('fury') && opts.finalLap) targetTop *= 1.08;
  if (relics.has('aero') && !boosting) targetTop *= 1.04;
  if (relics.has('light')) targetTop *= 0.98;
  if (boosting) targetTop *= car.nosPower;
  if (car.boostTimer > 0) { targetTop *= 1.35; car.boostTimer -= dt; }
  if (opts.slipstream) targetTop *= relics.has('slipmaster') ? 1.16 : 1.08;

  let accel = car.accel;
  if (relics.has('light')) accel *= 1.06;
  if (car.airborne > 0) accel *= 0.3;

  if (input.gas) {
    car.speed += accel * dt;
    if (car.speed > targetTop) car.speed += (targetTop - car.speed) * 2.2 * dt;
  } else if (input.brake) {
    car.speed -= car.accel * 1.35 * dt;
    if (car.speed < -1800) car.speed = -1800;
  } else {
    // natural drag
    car.speed -= car.speed * 0.35 * dt;
    if (car.speed < 0) car.speed = 0;
  }
  if (car.speed > targetTop && !boosting && car.boostTimer <= 0) {
    car.speed += (targetTop - car.speed) * 1.2 * dt;
  }
  if (car.speed < 0) car.speed = 0;

  // NOS drain / drift charge.
  if (boosting) car.nos = Math.max(0, car.nos - dt);
  if (car.drifting) {
    const rate = car.driftCharge * (relics.has('driftking') ? 2 : 1);
    car.nos = Math.min(car.nosMax, car.nos + rate * dt);
  }

  // --- steering + drift ---
  const speed01 = Math.min(1, car.speed / car.topSpeed);
  const steerAuthority = car.grip * trackGrip * (0.55 + 0.45 * speed01);
  let steer = input.steer * steerAuthority;
  if (relics.has('corner') && speed01 > 0.6) steer *= 1.1;
  // Drift: hard steer while fast and (brake tap or lift) — game layer sets
  // input.drift when the player holds a turn at speed with brake.
  const wantDrift = input.drift && speed01 > 0.55 && Math.abs(input.steer) > 0.6;
  if (wantDrift && !car.drifting) { car.drifting = true; car.driftTime = 0; car.driftDir = Math.sign(input.steer); }
  if (car.drifting) {
    car.driftTime += dt;
    steer *= 1.45;
    car.speed *= (1 - 0.12 * dt); // drift scrubs a little speed
    if (!input.steer || Math.sign(input.steer) !== car.driftDir || speed01 < 0.4) {
      car.drifting = false;
    }
  }
  const dx = dt * 2.4 * speed01;
  car.x += dx * steer;

  // Centrifugal push on curves.
  car.x -= dx * speed01 * seg.curve * MAX_CENTRIFUGAL;

  // --- road bounds / fork ---
  const onMain = Math.abs(car.x) <= 1.0;
  const onForkRoad = onFork && Math.abs(car.x - forkDx) <= forkHalf;
  const onRoad = onMain || onForkRoad;
  car.offroad = !onRoad;
  if (!onRoad) {
    const slow = relics.has('guard') ? 0.35 : 0.55;
    car.speed *= (1 - slow * dt);
    if (Math.abs(car.x) > 1.25 && !onForkRoad) {
      // guardrail scrape
      events.push('scrape');
      car.speed *= (1 - (relics.has('guard') ? 0.25 : 0.6) * dt);
      if (car.x > 0) car.x = Math.max(car.x - 0.6 * dt, 1.25);
      else car.x = Math.min(car.x + 0.6 * dt, -1.25);
      car.x = Math.max(-1.35, Math.min(1.35, car.x));
    }
  }

  // --- air time ---
  if (car.airborne > 0) {
    car.airborne -= dt;
    if (car.airborne <= 0) { events.push('land'); car.nos = Math.min(car.nosMax, car.nos + 0.8); }
  }

  // --- slow timer (EMP) ---
  if (car.slowTimer > 0) {
    car.slowTimer -= dt;
    car.slowFactor = 0.5;
    if (car.slowTimer <= 0) car.slowFactor = 1;
  }

  // Advance along the track.
  car.z += car.speed * dt;

  // Gear indicator (manual/auto flavour): 5 gears by speed fraction.
  car.gear = 1 + Math.min(4, Math.floor(speed01 * 5));

  return events;
}

// Car-car collision: push the two cars apart laterally, exchange a little
// speed. Returns true if a hit happened. Heavier car wins the shove.
export function collideCars(a, b, relicsA) {
  const dz = Math.abs(a.z - b.z);
  if (dz > 450) return false;
  const dx = Math.abs(a.x - b.x);
  if (dx > 0.28) return false;
  const push = 0.22;
  if (a.x <= b.x) { a.x -= push * (b.mass / a.mass) * 0.5; b.x += push * (a.mass / b.mass) * 0.5; }
  else { a.x += push * (b.mass / a.mass) * 0.5; b.x -= push * (a.mass / b.mass) * 0.5; }
  const loss = relicsA && relicsA.has('spikes') ? 0 : 0.12;
  a.speed *= (1 - loss * (b.mass / a.mass));
  b.speed *= (1 - 0.12 * (a.mass / b.mass));
  return true;
}

// Slipstream check: is `a` directly behind `b` (within range, same lane)?
export function inSlipstream(a, b, range) {
  const dz = b.z - a.z;
  if (dz <= 0 || dz > range) return false;
  return Math.abs(a.x - b.x) < 0.35;
}
