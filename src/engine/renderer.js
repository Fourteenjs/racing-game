// renderer.js — custom raw-WebGL 3D renderer for Neon Velocity.
// No libraries, no textures, no external assets: every surface is a
// flat-shaded low-poly mesh built in code (MeshBuilder), lit by one
// directional light + fog, with a gradient sky dome, a retro sun disc,
// neon scenery and point-sprite particles. Chase / hood / high cameras,
// FOV kick and shake on NOS.
//
// ZERO OBSTACLES: this file draws no hazard of any kind. The only track
// items drawn are fun helpers — boost pads, nitro canisters, ramps.

import { GL, MeshBuilder, hexRgb } from './gl.js';
import { m4Identity, m4Multiply, m4Perspective, m4LookAt, m4Model, m4RotateZ,
  v3Norm, clamp, lerp, mulberry32 } from './math3.js';
import { ROAD_HALF, THEMES, TrackSpline, generateHelpers } from '../data/tracks.js';
import { CARS } from '../data/cars.js';

const CAR_LEN = 4.6, CAR_WID = 2.1;

function rgb(hex) { return hexRgb(hex); }

export function createRenderer(canvas) {
  const gl = new GL(canvas);
  let track = null;
  let spline = null;
  let helpers = [];
  let staticMeshes = [];   // {mesh, model} drawn every frame (fog on)
  let skyMesh = null, sunMesh = null, sunLinesMesh = null;
  let carMeshes = {};       // cache key -> mesh
  let flameMesh = null;
  let shadowMesh = null;
  let theme = null;
  let centroid = [0, 0, 0];

  // ---------------------------------------------------------- car mesh
  function buildCarMesh(def, bodyHex, underglowHex, isBoss) {
    const b = new MeshBuilder();
    const body = rgb(bodyHex);
    const dark = [0.08, 0.08, 0.12];
    const glass = [0.1, 0.15, 0.28];
    const glow = rgb(underglowHex);
    const scale = isBoss ? 1.3 : 1;
    // Main body: long low box with a sloped nose (second box, tilted).
    b.box(0, 0.75 * scale, 0, CAR_LEN * scale, 0.7 * scale, CAR_WID * scale, body, 0.05);
    b.box(0, 1.0 * scale, CAR_LEN * 0.28 * scale, CAR_LEN * 0.42 * scale, 0.42 * scale, CAR_WID * 0.94 * scale, body, 0.05);
    // Cabin (glass).
    b.box(0, 1.45 * scale, -CAR_LEN * 0.08 * scale, CAR_LEN * 0.42 * scale, 0.55 * scale, CAR_WID * 0.8 * scale, glass, 0.25);
    // Spoiler: thin wing on two struts.
    b.box(0, 1.55 * scale, -CAR_LEN * 0.46 * scale, 0.18 * scale, 0.08 * scale, CAR_WID * 1.05 * scale, dark, 0.15);
    b.box(-0.7 * scale, 1.3 * scale, -CAR_LEN * 0.46 * scale, 0.1 * scale, 0.5 * scale, 0.1 * scale, dark, 0.1);
    b.box(0.7 * scale, 1.3 * scale, -CAR_LEN * 0.46 * scale, 0.1 * scale, 0.5 * scale, 0.1 * scale, dark, 0.1);
    // Neon side skirts.
    b.box(0, 0.42 * scale, 0, CAR_LEN * 0.9 * scale, 0.1 * scale, CAR_WID * 1.02 * scale, glow, 0.9);
    // Headlights (front = +z in model space).
    b.box(-0.7 * scale, 0.85 * scale, CAR_LEN * 0.5 * scale, 0.5 * scale, 0.18 * scale, 0.08 * scale, [1, 1, 0.85], 1);
    b.box(0.7 * scale, 0.85 * scale, CAR_LEN * 0.5 * scale, 0.5 * scale, 0.18 * scale, 0.08 * scale, [1, 1, 0.85], 1);
    // Taillights.
    b.box(0, 0.9 * scale, -CAR_LEN * 0.5 * scale, CAR_WID * 0.8 * scale, 0.16 * scale, 0.08 * scale, [1, 0.15, 0.2], 1);
    // Wheels.
    const wy = 0.55 * scale, wr = 0.55 * scale;
    for (const [wx, wz] of [[-1.05, 1.5], [1.05, 1.5], [-1.05, -1.5], [1.05, -1.5]]) {
      b.wheel(wx * scale, wy, wz * scale, wr, 0.5 * scale, [0.05, 0.05, 0.07], 0);
      // hubcap glow ring
      b.wheel(wx * scale + (wx < 0 ? -0.26 : 0.26) * scale, wy, wz * scale, wr * 0.55, 0.06 * scale, glow, 0.8);
    }
    // Underglow quad (flat, just above the road).
    b.quad([-1.6 * scale, 0.06, -2.2 * scale], [1.6 * scale, 0.06, -2.2 * scale],
      [1.6 * scale, 0.06, 2.2 * scale], [-1.6 * scale, 0.06, 2.2 * scale], glow, 1);
    if (isBoss) {
      // Dark aura spikes on the roof.
      b.cone(0, 1.9 * scale, 0, 0.5 * scale, 1.1 * scale, 4, [0.5, 0.05, 0.6], 0.9);
      b.cone(-0.8 * scale, 1.7 * scale, -0.6 * scale, 0.35 * scale, 0.8 * scale, 4, [0.5, 0.05, 0.6], 0.9);
      b.cone(0.8 * scale, 1.7 * scale, -0.6 * scale, 0.35 * scale, 0.8 * scale, 4, [0.5, 0.05, 0.6], 0.9);
    }
    return b.build(gl.gl);
  }

  function getCarMesh(def, bodyHex, underglowHex, isBoss) {
    const key = `${def.id}|${bodyHex}|${underglowHex}|${isBoss ? 'boss' : ''}`;
    if (!carMeshes[key]) carMeshes[key] = buildCarMesh(def, bodyHex, underglowHex, isBoss);
    return carMeshes[key];
  }

  function buildCommonMeshes() {
    // Exhaust flame: a small pyramid pointing backward (-z), emissive blue.
    const fb = new MeshBuilder();
    const fc = [0.3, 0.7, 1];
    const apex = [0, 0.7, -3.6];
    const b0 = [-0.3, 0.45, -2.2], b1 = [0.3, 0.45, -2.2], b2 = [0.3, 0.95, -2.2], b3 = [-0.3, 0.95, -2.2];
    fb.tri(b0, b1, apex, fc, 1);
    fb.tri(b1, b2, apex, fc, 1);
    fb.tri(b2, b3, apex, fc, 1);
    fb.tri(b3, b0, apex, fc, 1);
    fb.quad(b0, b1, b2, b3, fc, 1);
    flameMesh = fb.build(gl.gl);
    const sb = new MeshBuilder();
    sb.disc(0, 0, 0, 2.6, 12, [0, 0, 0], 0);
    shadowMesh = sb.build(gl.gl);
  }

  // ---------------------------------------------------------- track build
  function buildSky(th) {
    // Gradient dome: rings from horizon to zenith, vertex-colored.
    const b = new MeshBuilder();
    const R = 1500;
    const top = rgb(th.skyTop), mid = rgb(th.skyMid), low = rgb(th.skyLow);
    const rings = 7, segs = 24;
    const ringY = (i) => Math.sin((i / rings) * Math.PI * 0.5) * R * 0.9 - 40;
    const ringR = (i) => Math.cos((i / rings) * Math.PI * 0.5) * R;
    const ringC = (i) => {
      const t = Math.pow(i / rings, 0.65);
      if (t < 0.5) return [lerp(low[0], mid[0], t * 2), lerp(low[1], mid[1], t * 2), lerp(low[2], mid[2], t * 2)];
      return [lerp(mid[0], top[0], (t - 0.5) * 2), lerp(mid[1], top[1], (t - 0.5) * 2), lerp(mid[2], top[2], (t - 0.5) * 2)];
    };
    for (let i = 0; i < rings; i++) {
      for (let j = 0; j < segs; j++) {
        const a0 = (j / segs) * Math.PI * 2, a1 = ((j + 1) / segs) * Math.PI * 2;
        const p = (ring, a) => [Math.cos(a) * ringR(ring), ringY(ring), Math.sin(a) * ringR(ring)];
        b.quad(p(i, a0), p(i, a1), p(i + 1, a1), p(i + 1, a0), ringC(i), 1);
      }
    }
    skyMesh = b.build(gl.gl);
    // Sun disc + retro horizontal slats, billboarded toward the camera.
    // Built in the XY plane (facing +z) so the Y-rotation billboard works.
    const s = new MeshBuilder();
    const sunC = rgb(th.sun[0]);
    const sunC2 = rgb(th.sun[1]);
    s.discZ(0, 0, 0, 130, 28, sunC, 1);
    s.discZ(0, 0, 0.5, 95, 28, sunC2, 1);
    sunMesh = s.build(gl.gl);
    const sl = new MeshBuilder();
    for (let i = 0; i < 4; i++) {
      const y = -60 + i * 30;
      const w = 2 * Math.sqrt(Math.max(1, 130 * 130 - y * y));
      sl.box(0, y, 1, w, 7, 1, [0.05, 0.02, 0.12], 1);
    }
    sunLinesMesh = sl.build(gl.gl);
  }

  function buildTrackMeshes(tr) {
    const th = THEMES[tr.theme];
    theme = th;
    spline = new TrackSpline(tr);
    helpers = generateHelpers(tr);
    staticMeshes = [];
    // Track centroid for ground / mountains.
    let cx = 0, cz = 0, minY = 1e9;
    for (const p of tr.points) { cx += p[0]; cz += p[2]; minY = Math.min(minY, p[1]); }
    centroid = [cx / tr.points.length, minY, cz / tr.points.length];

    // --- ground plane
    {
      const b = new MeshBuilder();
      const g = rgb(th.ground);
      const S = 3200;
      b.quad([centroid[0] - S, minY - 3, centroid[2] - S], [centroid[0] + S, minY - 3, centroid[2] - S],
        [centroid[0] + S, minY - 3, centroid[2] + S], [centroid[0] - S, minY - 3, centroid[2] + S], g, 0);
      staticMeshes.push({ mesh: b.build(gl.gl), model: m4Identity() });
    }

    // --- road ribbon + kerbs + lane dashes + guardrails
    {
      const N = spline.samples.length;
      const step = 2; // one quad per 2 samples (~16 units)
      const road = new MeshBuilder();
      const kerb = new MeshBuilder();
      const rail = new MeshBuilder();
      const railC = rgb(th.guardrail);
      const roadA = rgb(th.roadA), roadB = rgb(th.roadB);
      const kerbA = rgb(th.kerbA), kerbB = rgb(th.kerbB);
      const laneC = rgb(th.lane);
      for (let i = 0; i < N; i += step) {
        const a = spline.samples[i];
        const j = (i + step) % N;
        const b2 = spline.samples[j];
        const edge = (smp, d) => {
          const y = smp.pos[1] + Math.sin(smp.bank) * d;
          return [smp.pos[0] + smp.nor[0] * d, y, smp.pos[2] + smp.nor[2] * d];
        };
        const col = (Math.floor(i / step) % 2 === 0) ? roadA : roadB;
        road.quad(edge(a, -ROAD_HALF), edge(a, ROAD_HALF), edge(b2, ROAD_HALF), edge(b2, -ROAD_HALF), col, 0);
        const kc = (Math.floor(i / step) % 2 === 0) ? kerbA : kerbB;
        kerb.quad(edge(a, -ROAD_HALF - 1.1), edge(a, -ROAD_HALF), edge(b2, -ROAD_HALF), edge(b2, -ROAD_HALF - 1.1), kc, 0.4);
        kerb.quad(edge(a, ROAD_HALF), edge(a, ROAD_HALF + 1.1), edge(b2, ROAD_HALF + 1.1), edge(b2, ROAD_HALF), kc, 0.4);
        // Lane dashes down the middle.
        if ((Math.floor(i / step) % 3) === 0) {
          road.quad(edge(a, -0.25), edge(a, 0.25), edge(b2, 0.25), edge(b2, -0.25), laneC, 0.7);
        }
        // Guardrail posts every ~5 quads + a continuous rail strip.
        if ((Math.floor(i / step) % 5) === 0) {
          for (const side of [-1, 1]) {
            const p = edge(a, side * (ROAD_HALF + 1.7));
            rail.box(p[0], p[1] + 0.6, p[2], 0.3, 1.2, 0.3, railC, 0.5);
          }
        }
        for (const side of [-1, 1]) {
          const p0 = edge(a, side * (ROAD_HALF + 1.7));
          const p1 = edge(b2, side * (ROAD_HALF + 1.7));
          rail.quad([p0[0], p0[1] + 1.15, p0[2]], [p1[0], p1[1] + 1.15, p1[2]],
            [p1[0], p1[1] + 0.95, p1[2]], [p0[0], p0[1] + 0.95, p0[2]], railC, 0.6);
        }
      }
      staticMeshes.push({ mesh: road.build(gl.gl), model: m4Identity() });
      staticMeshes.push({ mesh: kerb.build(gl.gl), model: m4Identity() });
      staticMeshes.push({ mesh: rail.build(gl.gl), model: m4Identity() });
    }

    // --- mountains (low-poly cones on the horizon)
    {
      const b = new MeshBuilder();
      const rng = mulberry32(tr.seed + 5);
      const cols = [rgb('#3b1d5e'), rgb('#2a1445'), rgb('#1c2450')];
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2 + rng() * 0.4;
        const r = 1050 + rng() * 350;
        const x = centroid[0] + Math.cos(a) * r;
        const z = centroid[2] + Math.sin(a) * r;
        const h = 220 + rng() * 260;
        b.cone(x, minY - 10, z, 220 + rng() * 180, h, 5, cols[i % 3], 0.15);
      }
      staticMeshes.push({ mesh: b.build(gl.gl), model: m4Identity() });
    }

    // --- scenery by theme
    buildScenery(tr, th, minY);

    // --- start gantry (checkered beam over the start line)
    {
      const b = new MeshBuilder();
      const p0 = spline.pointAt(0, -ROAD_HALF - 1.5);
      const p1 = spline.pointAt(0, ROAD_HALF + 1.5);
      const yaw = spline.yawAt(0);
      const mid = [(p0[0] + p1[0]) / 2, p0[1], (p0[2] + p1[2]) / 2];
      b.box(-ROAD_HALF - 1.2, 3, 0, 0.8, 6, 0.8, [0.1, 0.1, 0.14], 0.2);
      b.box(ROAD_HALF + 1.2, 3, 0, 0.8, 6, 0.8, [0.1, 0.1, 0.14], 0.2);
      for (let i = 0; i < 8; i++) {
        const x = -ROAD_HALF - 0.8 + i * (2 * (ROAD_HALF + 0.8)) / 8;
        b.box(x + ((2 * (ROAD_HALF + 0.8)) / 8) / 2, 6.2, 0, (2 * (ROAD_HALF + 0.8)) / 8, 0.9, 0.9,
          i % 2 ? [0.05, 0.05, 0.05] : [0.95, 0.95, 0.95], 0.3);
      }
      const model = m4Model(mid[0], mid[1], mid[2], yaw);
      staticMeshes.push({ mesh: b.build(gl.gl), model });
    }

    // --- fun helpers: boost pads, nitro canisters, ramps (rewards only)
    buildHelperMeshes(tr);
    buildSky(th);
    buildCommonMeshes();
  }

  function buildScenery(tr, th, minY) {
    const rng = mulberry32(tr.seed + 21);
    const b = new MeshBuilder();
    const N = spline.samples.length;
    const kinds = th.scenery;
    const placeEvery = 7; // every 7th sample (~56 units), one side
    for (let i = 10; i < N - 10; i += placeEvery) {
      if (rng() < 0.35) continue;
      const sm = spline.samples[i];
      const side = rng() < 0.5 ? -1 : 1;
      const dist = ROAD_HALF + 7 + rng() * 38;
      const x = sm.pos[0] + sm.nor[0] * side * dist;
      const z = sm.pos[2] + sm.nor[2] * side * dist;
      const y = sm.pos[1];
      const sc = 0.8 + rng() * 0.9;
      if (kinds === 'palm') {
        // Trunk + 5 neon fronds + glowing coconut.
        b.prism(x, y + 5 * sc, z, 0.5 * sc, 10 * sc, 6, [0.23, 0.11, 0.37], 0);
        for (let f = 0; f < 5; f++) {
          const a = (f / 5) * Math.PI * 2 + rng();
          const fx = x + Math.cos(a) * 3.2 * sc, fz = z + Math.sin(a) * 3.2 * sc;
          b.quad([x, y + 10 * sc, z], [fx, y + 8.6 * sc, fz], [fx, y + 8.2 * sc, fz], [x, y + 9.6 * sc, z],
            f % 2 ? rgb('#b45cff') : rgb('#00e5ff'), 0.8);
        }
        b.disc(x, y + 10.2 * sc, z, 0.5 * sc, 8, rgb('#ffd319'), 1);
      } else if (kinds === 'city') {
        const h = (14 + rng() * 30) * sc;
        const w = (6 + rng() * 6) * sc;
        const d = (6 + rng() * 6) * sc;
        const hue = rng() < 0.5 ? rgb('#00e5ff') : rgb('#ff2e88');
        b.box(x, y + h / 2, z, w, h, d, [0.05, 0.05, 0.12], 0.1,
          { top: [0.08, 0.08, 0.18] });
        // Lit windows: emissive strips on the face toward the road.
        for (let wy = 3; wy < h - 2; wy += 4) {
          if (rng() < 0.5) {
            b.box(x - Math.sign(sm.nor[0]) * (w / 2 + 0.05) * side, y + wy, z, 0.1, 1.2, w * 0.5, hue, 0.9);
          }
        }
        if (rng() < 0.3) {
          // Hologram billboard on the roof.
          b.box(x, y + h + 2.5 * sc, z, w * 0.9, 4.5 * sc, 0.4, hue, 1);
        }
      } else if (kinds === 'volcano') {
        if (rng() < 0.55) {
          // Burnt pine: stacked cones + lava dots.
          b.prism(x, y + 1 * sc, z, 0.4 * sc, 2 * sc, 5, [0.23, 0.11, 0.06], 0);
          b.cone(x, y + 2 * sc, z, 3.2 * sc, 6 * sc, 6, [0.11, 0.04, 0.06], 0.1);
          b.cone(x, y + 6 * sc, z, 2.2 * sc, 5 * sc, 6, [0.11, 0.04, 0.06], 0.1);
          b.disc(x + 1.2 * sc, y + 4.5 * sc, z, 0.4 * sc, 6, rgb('#ff5a1f'), 1);
        } else {
          // Lava pool glow on the ground.
          b.disc(x, y + 0.15, z, (2 + rng() * 2.5) * sc, 10, rgb('#ff5a1f'), 1);
        }
      } else if (kinds === 'dock') {
        if (rng() < 0.6) {
          const cols = [rgb('#ff7a2a'), rgb('#00e5ff'), rgb('#ffd319'), rgb('#ff2e88')];
          b.box(x, y + 1.6 * sc, z, (5 + rng() * 3) * sc, 3.2 * sc, 2.6 * sc, cols[(rng() * 4) | 0], 0.15);
        } else {
          // Crane: mast + jib.
          b.box(x, y + 12 * sc, z, 1.2 * sc, 24 * sc, 1.2 * sc, [0.12, 0.12, 0.16], 0.2);
          b.box(x + 6 * sc, y + 22 * sc, z, 14 * sc, 1 * sc, 1 * sc, rgb('#ffd319'), 0.5);
        }
      } else if (kinds === 'cavern') {
        // Crystal: two cones base-to-base, glowing.
        const c = rng() < 0.5 ? rgb('#b45cff') : rgb('#00e5ff');
        b.cone(x, y, z, 1.6 * sc, 5 * sc, 5, c, 0.85);
        b.cone(x, y + 5 * sc, z, 1.2 * sc, 3 * sc, 5, c, 0.85);
        if (rng() < 0.4) b.cone(x + 4 * sc, y + 12 * sc, z + 2 * sc, 1 * sc, -4 * sc, 5, c, 0.6);
      } else if (kinds === 'orbital') {
        // Floating pylon + star shards.
        b.box(x, y + 6 * sc, z, 1 * sc, 12 * sc, 1 * sc, [0.08, 0.1, 0.2], 0.3);
        b.disc(x, y + 12.5 * sc, z, 0.9 * sc, 8, rgb('#7df9ff'), 1);
        b.cone(x + 6 * sc, y + 2 * sc, z - 4 * sc, 0.8 * sc, 2.5 * sc, 4, rgb('#ff2975'), 0.9);
      }
    }
    staticMeshes.push({ mesh: b.build(gl.gl), model: m4Identity() });
  }

  function buildHelperMeshes(tr) {
    // Boost pads (cyan chevron arrows), nitro canisters (blue tubes) and
    // ramps (yellow wedges). All rewards — none of them can hurt the player.
    for (const it of helpers) {
      const p = spline.pointAt(it.s, it.d);
      const yaw = spline.yawAt(it.s);
      const m = m4Model(p[0], p[1], p[2], yaw);
      if (it.kind === 'pad') {
        const pb = new MeshBuilder();
        pb.quad([-2.2, 0.12, -1.6], [2.2, 0.12, -1.6], [0, 0.12, 2.4], [-2.2, 0.12, -1.6], rgb('#00e5ff'), 1);
        pb.quad([-2.2, 0.12, -1.6], [0, 0.12, 2.4], [2.2, 0.12, -1.6], [2.2, 0.12, -1.6], rgb('#00e5ff'), 1);
        staticMeshes.push({ mesh: pb.build(gl.gl), model: m });
      } else if (it.kind === 'canister') {
        const cb = new MeshBuilder();
        cb.prism(0, 0.9, 0, 0.7, 1.8, 8, rgb('#2a7fff'), 0.7);
        cb.prism(0, 1.9, 0, 0.35, 0.5, 8, rgb('#7df9ff'), 1);
        staticMeshes.push({ mesh: cb.build(gl.gl), model: m });
      } else if (it.kind === 'ramp') {
        const rb = new MeshBuilder();
        // Wedge: low at the front, high at the back.
        rb.quad([-5, 0.1, -3], [5, 0.1, -3], [5, 2.6, 3], [-5, 2.6, 3], rgb('#ffd319'), 0.5);
        rb.quad([-5, 0.1, 3], [5, 0.1, 3], [5, 2.6, 3], [-5, 2.6, 3], rgb('#ff7a2a'), 0.7);
        staticMeshes.push({ mesh: rb.build(gl.gl), model: m });
      }
    }
  }

  // ------------------------------------------------------------ render
  function render(state) {
    const th = theme;
    const canvas = gl.gl.canvas;
    gl.resize(canvas.width, canvas.height);
    const player = state.player;
    const yaw = spline.yawAt(player.s) + player.yaw;
    const forward = [Math.sin(yaw), 0, Math.cos(yaw)];
    const ppos = spline.pointAt(player.s, player.d, player.y);
    const up = [0, 1, 0];

    // Camera.
    const fovBase = 62;
    const fov = fovBase + (state.fovKick || 0) + (player.boosting ? 8 : 0);
    const aspect = canvas.width / canvas.height;
    const proj = m4Perspective((fov * Math.PI) / 180, aspect, 0.5, 4000);
    let eye, center;
    if (state.cameraMode === 'hood') {
      eye = [ppos[0] + forward[0] * 1.5, ppos[1] + 1.7, ppos[2] + forward[2] * 1.5];
      center = [ppos[0] + forward[0] * 40, ppos[1] + 0.5, ppos[2] + forward[2] * 40];
    } else if (state.cameraMode === 'high') {
      eye = [ppos[0] - forward[0] * 20, ppos[1] + 13, ppos[2] - forward[2] * 20];
      center = [ppos[0] + forward[0] * 10, ppos[1], ppos[2] + forward[2] * 10];
    } else {
      eye = [ppos[0] - forward[0] * 11.5, ppos[1] + 4.4, ppos[2] - forward[2] * 11.5];
      center = [ppos[0] + forward[0] * 14, ppos[1] + 1.0, ppos[2] + forward[2] * 14];
    }
    if (state.shake) {
      const s = state.shake;
      eye[0] += (Math.random() - 0.5) * s * 0.3;
      eye[1] += (Math.random() - 0.5) * s * 0.2;
      eye[2] += (Math.random() - 0.5) * s * 0.3;
    }
    const view = m4LookAt(eye, center, up);
    const vp = m4Multiply(proj, view);

    gl.fogColor = th.fog;
    gl.fogRange = [th.fogNear, th.fogFar];
    gl.lightDir = v3Norm([0.4, 0.85, 0.35]);
    gl.beginFrame(vp, [th.fog[0] * 0.6, th.fog[1] * 0.6, th.fog[2] * 0.6]);

    // --- sky dome + sun (fog off, drawn first, depth write off)
    gl.fogOn = 0;
    gl.gl.depthMask(false);
    const skyModel = m4Model(eye[0], eye[1] - 30, eye[2], 0);
    gl.drawMesh(skyMesh, skyModel);
    // Sun billboard: face the camera. The sun sits just ahead-right of the
    // chase view (arcade sunset trick) so it is always in frame.
    const sunAz = yaw + 0.4, sunEl = 0.32;
    const sunDir = [Math.sin(sunAz) * Math.cos(sunEl), Math.sin(sunEl), Math.cos(sunAz) * Math.cos(sunEl)];
    const sunPos = [eye[0] + sunDir[0] * 1250, eye[1] + sunDir[1] * 1250, eye[2] + sunDir[2] * 1250];
    const sunYaw = Math.atan2(eye[0] - sunPos[0], eye[2] - sunPos[2]);
    const sunModel = m4Model(sunPos[0], sunPos[1], sunPos[2], sunYaw);
    gl.drawMesh(sunMesh, sunModel);
    // Retro slats across the sun (same billboard).
    gl.drawMesh(sunLinesMesh, sunModel);
    gl.gl.depthMask(true);
    gl.fogOn = 1;

    // --- static world
    for (const item of staticMeshes) gl.drawMesh(item.mesh, item.model);

    // --- cars (rivals first, player last so it draws on top)
    for (const r of state.rivals) drawCar(r, state.time);
    drawCar(player, state.time, true);

    // --- particles (world space points)
    if (state.particles && state.particles.length) {
      const arr = new Float32Array(state.particles.length * 8);
      state.particles.forEach((p, i) => {
        arr[i * 8] = p.x; arr[i * 8 + 1] = p.y; arr[i * 8 + 2] = p.z;
        arr[i * 8 + 3] = p.size; arr[i * 8 + 4] = p.r; arr[i * 8 + 5] = p.g;
        arr[i * 8 + 6] = p.b; arr[i * 8 + 7] = p.a;
      });
      gl.drawPoints(arr);
    }
  }

  function drawCar(car, timeMs, isPlayer = false) {
    const sm = spline.at(car.s);
    const spinYaw = car.spinT > 0 ? (car.spinYaw || 0) : 0;
    const yaw = spline.yawAt(car.s) + car.yaw + spinYaw;
    const pos = spline.pointAt(car.s, car.d, car.y);
    const bank = sm.bank;
    let model = m4Model(pos[0], pos[1], pos[2], yaw);
    // Roll with the road banking (rotation about the car's forward axis).
    model = m4Multiply(model, m4RotateZ(bank));
    const mesh = getCarMesh(car.def || CARS[0], car.color, car.underglow, !!car.boss);
    gl.drawMesh(mesh, model);
    // Shadow blob on the road.
    const shScale = Math.max(0.4, 1 - car.y * 0.06);
    const sh = m4Model(pos[0], sm.pos[1] + 0.08, pos[2], yaw);
    const sc = m4Identity();
    sc[0] = shScale; sc[10] = shScale;
    gl.drawMesh(shadowMesh, m4Multiply(sh, sc));
    // Exhaust flames when boosting (blue) or drifting (orange).
    if (car.boosting || car.drifting) {
      const flick = 0.8 + Math.sin(timeMs * 0.05) * 0.25;
      const fl = car.boosting ? (car.nosLevel >= 3 ? 1.6 : 1.1) : 0.7;
      const flameScale = fl * flick;
      const fModel = m4Multiply(model, m4Model(0, 0, 0, 0, 0, 0, flameScale, flameScale, flameScale));
      gl.drawMesh(flameMesh, fModel);
    }
    void isPlayer;
  }

  return {
    render,
    setTrack(tr) {
      buildTrackMeshes(tr);
      return { spline, helpers, theme };
    },
    getSpline() { return spline; },
    getHelpers() { return helpers; },
    getTheme() { return theme; },
    gl,
  };
}
