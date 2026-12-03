// Custom procedural pseudo-3D renderer for Neon Velocity — Ultimate Edition.
// OutRun-style segmented road on plain canvas 2D: no libraries, no WebGL,
// no external assets. Every texture is drawn in code (sprites are offscreen
// canvases painted once at startup). Camera: dynamic 3D chase cam with FOV
// kick on NOS, plus a high angled cam. Shadows are projected blobs, bloom is
// layered additive glow, speed lines streak the screen edges at top speed.

import { SEG_LEN, ROAD_HALF } from '../data/tracks.js';

const DRAW_DEFAULT = 160;

// ------------------------------------------------------- sprite factory
function mkCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

// Neon palm: curved trunk + glowing fronds.
function drawPalm(g, w, h, glow) {
  g.clearRect(0, 0, w, h);
  g.strokeStyle = '#3a1c5e'; g.lineWidth = w * 0.09; g.lineCap = 'round';
  g.beginPath(); g.moveTo(w * 0.5, h); g.quadraticCurveTo(w * 0.55, h * 0.6, w * 0.42, h * 0.28); g.stroke();
  g.strokeStyle = glow; g.lineWidth = w * 0.03;
  g.beginPath(); g.moveTo(w * 0.5, h); g.quadraticCurveTo(w * 0.55, h * 0.6, w * 0.42, h * 0.28); g.stroke();
  for (let i = 0; i < 7; i++) {
    const a = (-160 + i * 28) * Math.PI / 180;
    const x2 = w * 0.42 + Math.cos(a) * w * 0.46;
    const y2 = h * 0.28 + Math.sin(a) * h * 0.22 + h * 0.1;
    g.strokeStyle = i % 2 ? '#b45cff' : '#00e5ff'; g.lineWidth = w * 0.05;
    g.beginPath(); g.moveTo(w * 0.42, h * 0.28);
    g.quadraticCurveTo(w * 0.42 + Math.cos(a) * w * 0.25, h * 0.28 + Math.sin(a) * h * 0.1, x2, y2);
    g.stroke();
  }
  g.fillStyle = '#ffd319';
  g.beginPath(); g.arc(w * 0.42, h * 0.3, w * 0.05, 0, Math.PI * 2); g.fill();
}

function drawPine(g, w, h) {
  g.clearRect(0, 0, w, h);
  g.fillStyle = '#1c0a10';
  g.beginPath(); g.moveTo(w * 0.5, 0); g.lineTo(w * 0.95, h * 0.62); g.lineTo(w * 0.68, h * 0.62);
  g.lineTo(w * 0.88, h * 0.88); g.lineTo(w * 0.12, h * 0.88); g.lineTo(w * 0.32, h * 0.62);
  g.lineTo(w * 0.05, h * 0.62); g.closePath(); g.fill();
  g.strokeStyle = '#ff7a2a'; g.lineWidth = 2;
  g.stroke();
  g.fillStyle = '#3a1c10'; g.fillRect(w * 0.46, h * 0.88, w * 0.08, h * 0.12);
  g.fillStyle = '#ff5a1f';
  g.beginPath(); g.arc(w * 0.62, h * 0.4, w * 0.05, 0, Math.PI * 2); g.fill();
  g.beginPath(); g.arc(w * 0.36, h * 0.66, w * 0.04, 0, Math.PI * 2); g.fill();
}

function drawBuilding(g, w, h, hue) {
  g.clearRect(0, 0, w, h);
  const grad = g.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, '#0d0d1f'); grad.addColorStop(1, '#1c1c34');
  g.fillStyle = grad; g.fillRect(w * 0.1, 0, w * 0.8, h);
  g.strokeStyle = hue; g.lineWidth = 2; g.strokeRect(w * 0.1, 0, w * 0.8, h);
  for (let y = 6; y < h - 6; y += 12) {
    for (let x = 8; x < w - 10; x += 12) {
      if ((x * 7 + y * 13) % 5 === 0) {
        g.fillStyle = (x + y) % 3 === 0 ? '#00e5ff' : '#ffd319';
        g.fillRect(x, y, 6, 8);
      }
    }
  }
  g.fillStyle = hue;
  g.beginPath(); g.moveTo(w * 0.1, 0); g.lineTo(w * 0.5, -h * 0.06); g.lineTo(w * 0.9, 0); g.closePath(); g.fill();
}

function drawBillboard(g, w, h) {
  g.clearRect(0, 0, w, h);
  g.fillStyle = '#111'; g.fillRect(w * 0.44, h * 0.5, w * 0.12, h * 0.5);
  const grad = g.createLinearGradient(0, h * 0.1, 0, h * 0.5);
  grad.addColorStop(0, '#ff2975'); grad.addColorStop(1, '#7b2d8b');
  g.fillStyle = grad; g.fillRect(0, h * 0.08, w, h * 0.42);
  g.strokeStyle = '#00e5ff'; g.lineWidth = 3; g.strokeRect(0, h * 0.08, w, h * 0.42);
  g.fillStyle = '#fff'; g.font = `bold ${Math.floor(h * 0.2)}px monospace`;
  g.textAlign = 'center'; g.fillText('NEON', w / 2, h * 0.32);
  g.fillStyle = '#ffd319'; g.font = `bold ${Math.floor(h * 0.12)}px monospace`;
  g.fillText('VELOCITY', w / 2, h * 0.46);
}

function drawCrystal(g, w, h) {
  g.clearRect(0, 0, w, h);
  const shards = [[0.5, 0, 0.34, 0.5, 0.66, 0.5], [0.24, 0.25, 0.08, 0.72, 0.4, 0.72], [0.76, 0.25, 0.6, 0.72, 0.92, 0.72]];
  const cols = ['#b45cff', '#7df9ff', '#ff2e88'];
  shards.forEach((s, i) => {
    g.fillStyle = cols[i];
    g.beginPath(); g.moveTo(s[0] * w, s[1] * h); g.lineTo(s[2] * w, s[3] * h);
    g.lineTo(s[4] * w, s[5] * h); g.closePath(); g.fill();
    g.strokeStyle = '#fff'; g.lineWidth = 1.5; g.stroke();
  });
  g.fillStyle = 'rgba(255,255,255,0.75)';
  g.fillRect(w * 0.44, h * 0.05, w * 0.04, h * 0.4);
}

function drawContainer(g, w, h, color) {
  g.clearRect(0, 0, w, h);
  g.fillStyle = color; g.fillRect(0, h * 0.15, w, h * 0.7);
  g.strokeStyle = '#0a0a12'; g.lineWidth = 3;
  for (let i = 1; i < 6; i++) { g.beginPath(); g.moveTo((w / 6) * i, h * 0.15); g.lineTo((w / 6) * i, h * 0.85); g.stroke(); }
  g.strokeStyle = '#ffd319'; g.lineWidth = 2; g.strokeRect(0, h * 0.15, w, h * 0.7);
  g.fillStyle = '#fff'; g.font = `bold ${Math.floor(h * 0.16)}px monospace`; g.textAlign = 'center';
  g.fillText('N-V', w / 2, h * 0.55);
}

function drawPylon(g, w, h) {
  g.clearRect(0, 0, w, h);
  g.strokeStyle = '#7df9ff'; g.lineWidth = w * 0.08;
  g.beginPath(); g.moveTo(w * 0.2, h); g.lineTo(w * 0.5, 0); g.lineTo(w * 0.8, h); g.stroke();
  g.beginPath(); g.moveTo(w * 0.08, h * 0.7); g.lineTo(w * 0.92, h * 0.7); g.stroke();
  g.fillStyle = '#ff2975';
  g.beginPath(); g.arc(w * 0.5, h * 0.12, w * 0.09, 0, Math.PI * 2); g.fill();
}

function drawRock(g, w, h) {
  g.clearRect(0, 0, w, h);
  g.fillStyle = '#2a2438';
  g.beginPath(); g.moveTo(w * 0.1, h); g.lineTo(w * 0.3, h * 0.25); g.lineTo(w * 0.6, h * 0.05);
  g.lineTo(w * 0.9, h * 0.4); g.lineTo(w * 0.85, h); g.closePath(); g.fill();
  g.strokeStyle = '#7df9ff'; g.lineWidth = 2; g.stroke();
}

function drawLava(g, w, h) {
  g.clearRect(0, 0, w, h);
  const grad = g.createRadialGradient(w / 2, h * 0.7, 4, w / 2, h * 0.7, w * 0.5);
  grad.addColorStop(0, '#ffd319'); grad.addColorStop(0.5, '#ff5a1f'); grad.addColorStop(1, 'rgba(255,90,31,0)');
  g.fillStyle = grad;
  g.beginPath(); g.ellipse(w / 2, h * 0.7, w * 0.48, h * 0.3, 0, 0, Math.PI * 2); g.fill();
}

function drawCrane(g, w, h) {
  g.clearRect(0, 0, w, h);
  g.strokeStyle = '#ffd319'; g.lineWidth = w * 0.05;
  g.beginPath(); g.moveTo(w * 0.3, h); g.lineTo(w * 0.3, h * 0.1); g.stroke();
  g.beginPath(); g.moveTo(w * 0.3, h * 0.1); g.lineTo(w * 0.95, h * 0.28); g.stroke();
  g.beginPath(); g.moveTo(w * 0.3, h * 0.1); g.lineTo(w * 0.05, h * 0.35); g.stroke();
  g.strokeStyle = '#ff2e88'; g.lineWidth = 2;
  g.beginPath(); g.moveTo(w * 0.8, h * 0.24); g.lineTo(w * 0.8, h * 0.55); g.stroke();
  g.fillStyle = '#00e5ff'; g.fillRect(w * 0.72, h * 0.55, w * 0.16, h * 0.16);
}

function drawPillar(g, w, h) {
  g.clearRect(0, 0, w, h);
  g.fillStyle = '#1c2450';
  g.fillRect(w * 0.36, 0, w * 0.28, h);
  g.strokeStyle = '#7df9ff'; g.lineWidth = 2;
  g.strokeRect(w * 0.36, 0, w * 0.28, h);
  g.fillStyle = '#b45cff';
  for (let y = 8; y < h; y += 18) g.fillRect(w * 0.4, y, w * 0.2, 4);
}

// Rear-view car sprite, drawn procedurally. `boss` adds a dark aura + spikes.
export function makeCarSprite(color, underglow, boss) {
  const w = boss ? 300 : 220, h = boss ? 150 : 120;
  const c = mkCanvas(w, h);
  const g = c.getContext('2d');
  const cx = w / 2;
  if (boss) {
    g.fillStyle = 'rgba(138,43,226,0.35)';
    g.beginPath(); g.ellipse(cx, h * 0.55, w * 0.48, h * 0.48, 0, 0, Math.PI * 2); g.fill();
  }
  // underglow
  g.fillStyle = underglow; g.globalAlpha = 0.55;
  g.beginPath(); g.ellipse(cx, h * 0.92, w * 0.42, h * 0.07, 0, 0, Math.PI * 2); g.fill();
  g.globalAlpha = 1;
  // wheels
  g.fillStyle = '#0a0a0e';
  g.fillRect(w * 0.08, h * 0.55, w * 0.1, h * 0.32);
  g.fillRect(w * 0.82, h * 0.55, w * 0.1, h * 0.32);
  // body
  const grad = g.createLinearGradient(0, h * 0.2, 0, h * 0.95);
  grad.addColorStop(0, color); grad.addColorStop(1, '#101018');
  g.fillStyle = grad;
  g.beginPath();
  g.moveTo(w * 0.16, h * 0.9); g.lineTo(w * 0.2, h * 0.5); g.lineTo(w * 0.3, h * 0.32);
  g.lineTo(w * 0.7, h * 0.32); g.lineTo(w * 0.8, h * 0.5); g.lineTo(w * 0.84, h * 0.9);
  g.closePath(); g.fill();
  // cabin / rear window
  g.fillStyle = 'rgba(10,20,40,0.92)';
  g.beginPath(); g.moveTo(w * 0.32, h * 0.36); g.lineTo(w * 0.68, h * 0.36);
  g.lineTo(w * 0.74, h * 0.55); g.lineTo(w * 0.26, h * 0.55); g.closePath(); g.fill();
  g.strokeStyle = underglow; g.lineWidth = 2; g.stroke();
  // spoiler
  g.fillStyle = '#0d0d14';
  g.fillRect(w * 0.14, h * 0.3, w * 0.72, h * 0.06);
  g.fillStyle = underglow; g.fillRect(w * 0.14, h * 0.3, w * 0.72, h * 0.015);
  // taillights
  g.fillStyle = '#ff2e3d';
  g.fillRect(w * 0.22, h * 0.62, w * 0.18, h * 0.06);
  g.fillRect(w * 0.6, h * 0.62, w * 0.18, h * 0.06);
  // exhausts
  g.fillStyle = '#c0c0d0';
  g.fillRect(w * 0.4, h * 0.9, w * 0.06, h * 0.05);
  g.fillRect(w * 0.54, h * 0.9, w * 0.06, h * 0.05);
  if (boss) {
    g.strokeStyle = '#ff2e88'; g.lineWidth = 3;
    for (let i = 0; i < 5; i++) {
      const x = w * (0.2 + i * 0.15);
      g.beginPath(); g.moveTo(x, h * 0.28); g.lineTo(x + w * 0.05, h * 0.12); g.stroke();
    }
  }
  return c;
}

// ---------------------------------------------------------- the renderer
export function createRenderer(canvas) {
  const ctx = canvas.getContext('2d');
  const W = canvas.width, H = canvas.height;
  const sprites = {};
  const carSprites = new Map();

  function sprite(kind) {
    if (sprites[kind]) return sprites[kind];
    const c = mkCanvas(160, 200);
    const g = c.getContext('2d');
    if (kind === 'palm') drawPalm(g, 160, 200, '#ff2e88');
    else if (kind === 'pine') drawPine(g, 160, 200);
    else if (kind === 'building') drawBuilding(g, 160, 200, '#00e5ff');
    else if (kind === 'billboard') drawBillboard(g, 160, 200);
    else if (kind === 'crystal') drawCrystal(g, 160, 200);
    else if (kind === 'container') drawContainer(g, 160, 200, '#ff7a2a');
    else if (kind === 'pylon') drawPylon(g, 160, 200);
    else if (kind === 'rock') drawRock(g, 160, 200);
    else if (kind === 'lava') drawLava(g, 160, 200);
    else if (kind === 'crane') drawCrane(g, 160, 200);
    else if (kind === 'pillar') drawPillar(g, 160, 200);
    else drawRock(g, 160, 200);
    sprites[kind] = c;
    return c;
  }

  function carSprite(color, underglow, boss) {
    const key = color + '|' + underglow + '|' + (boss ? 'b' : '');
    if (!carSprites.has(key)) carSprites.set(key, makeCarSprite(color, underglow, boss));
    return carSprites.get(key);
  }

  // Precomputed mountain ridges (two parallax layers).
  function ridge(seed, points, base, amp) {
    const rnd = (() => { let a = seed >>> 0; return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; })();
    const pts = [];
    for (let i = 0; i <= points; i++) pts.push(base + rnd() * amp);
    return pts;
  }
  const ridgeFar = ridge(11, 24, 0.42, 0.12);
  const ridgeNear = ridge(23, 18, 0.5, 0.16);

  function project(p, cameraX, cameraY, cameraZ, cameraDepth) {
    const cx = p.x - cameraX;
    const cy = p.y - cameraY;
    const cz = p.z - cameraZ;
    const scale = cameraDepth / Math.max(1, cz);
    return {
      x: Math.round(W / 2 + scale * cx * W / 2),
      y: Math.round(H / 2 - scale * cy * H / 2),
      w: Math.round(scale * ROAD_HALF * W / 2),
      scale,
      clip: H,
    };
  }

  function polygon(x1, y1, x2, y2, x3, y3, x4, y4, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.lineTo(x3, y3); ctx.lineTo(x4, y4);
    ctx.closePath(); ctx.fill();
  }

  function drawSky(theme, time, sunX) {
    const grad = ctx.createLinearGradient(0, 0, 0, H * 0.62);
    theme.sky.forEach((c, i) => grad.addColorStop(i / (theme.sky.length - 1), c));
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H * 0.62);
    // stars
    ctx.fillStyle = 'rgba(255,255,255,0.7)';
    for (let i = 0; i < 60; i++) {
      const sx = ((i * 137.5) % W), sy = ((i * 89.3) % (H * 0.25));
      const tw = 0.4 + 0.6 * Math.abs(Math.sin(time * 0.001 + i));
      ctx.globalAlpha = tw * 0.8;
      ctx.fillRect(sx, sy, 2, 2);
    }
    ctx.globalAlpha = 1;
    // retro sun with horizontal slats
    const sunR = H * 0.17;
    const sunCx = W * sunX, sunCy = H * theme.sunY;
    const sg = ctx.createRadialGradient(sunCx, sunCy, sunR * 0.1, sunCx, sunCy, sunR);
    sg.addColorStop(0, theme.sun[0]); sg.addColorStop(1, theme.sun[1]);
    ctx.fillStyle = sg;
    ctx.beginPath(); ctx.arc(sunCx, sunCy, sunR, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = theme.sky[0];
    let sy = sunCy + sunR * 0.1;
    let gap = 2;
    while (sy < sunCy + sunR) {
      ctx.fillRect(sunCx - sunR - 2, sy, sunR * 2 + 4, gap);
      sy += gap + 7; gap += 2;
    }
    // glow halo
    const halo = ctx.createRadialGradient(sunCx, sunCy, sunR * 0.8, sunCx, sunCy, sunR * 2.4);
    halo.addColorStop(0, 'rgba(255,41,117,0.22)'); halo.addColorStop(1, 'rgba(255,41,117,0)');
    ctx.fillStyle = halo;
    ctx.beginPath(); ctx.arc(sunCx, sunCy, sunR * 2.4, 0, Math.PI * 2); ctx.fill();
  }

  function drawRidge(pts, color, parallax, baseY) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, H * baseY);
    const step = W / (pts.length - 1);
    for (let i = 0; i < pts.length; i++) {
      const px = i * step - (parallax % step);
      ctx.lineTo(px, H * pts[i]);
    }
    ctx.lineTo(W + step, H * baseY);
    ctx.lineTo(W, H * baseY);
    ctx.closePath(); ctx.fill();
    // neon edge
    ctx.strokeStyle = 'rgba(0,229,255,0.35)'; ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let i = 0; i < pts.length; i++) {
      const px = i * step - (parallax % step);
      if (i === 0) ctx.moveTo(px, H * pts[i]); else ctx.lineTo(px, H * pts[i]);
    }
    ctx.stroke();
  }

  function drawRoadSegment(x1, y1, w1, x2, y2, w2, seg, theme, fogA) {
    // ground
    ctx.fillStyle = theme.ground;
    ctx.fillRect(0, y2, W, y1 - y2);
    // rumble strips
    const r1 = w1 * 1.22, r2 = w2 * 1.22;
    polygon(x1 - r1, y1, x1 - w1, y1, x2 - w2, y2, x2 - r2, y2, seg.dark ? theme.rumbleA : theme.rumbleB);
    polygon(x1 + w1, y1, x1 + r1, y1, x2 + r2, y2, x2 + w2, y2, seg.dark ? theme.rumbleA : theme.rumbleB);
    // road
    polygon(x1 - w1, y1, x1 + w1, y1, x2 + w2, y2, x2 - w2, y2, seg.dark ? theme.roadA : theme.roadB);
    // lane markers
    if (!seg.dark) {
      const lw1 = w1 * 0.02, lw2 = w2 * 0.02;
      polygon(x1 - lw1, y1, x1 + lw1, y1, x2 + lw2, y2, x2 - lw2, y2, theme.lane);
    }
    // guardrail glow line at the road edge
    ctx.strokeStyle = theme.guardrail; ctx.globalAlpha = 0.5; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(x1 - w1, y1); ctx.lineTo(x2 - w2, y2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x1 + w1, y1); ctx.lineTo(x2 + w2, y2); ctx.stroke();
    ctx.globalAlpha = 1;
    // fog wash
    if (fogA > 0.01) {
      ctx.fillStyle = theme.fog;
      ctx.globalAlpha = fogA;
      ctx.fillRect(0, y2, W, y1 - y2);
      ctx.globalAlpha = 1;
    }
  }

  function drawSpriteImage(img, sx, sy, sw, sh, clipY) {
    if (sy - sh >= clipY || sy <= 0) return;
    ctx.drawImage(img, sx - sw / 2, sy - sh, sw, sh);
  }

  function drawShadow(sx, sy, sw) {
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.beginPath(); ctx.ellipse(sx, sy, sw * 0.42, sw * 0.07, 0, 0, Math.PI * 2); ctx.fill();
  }

  return {
    canvas, ctx, W, H,
    carSprite,
    sprite,

    // state: { track, player, rivals, particles, time, cameraMode,
    //          fovKick, shake, quality, playerColor, underglow, boss }
    render(state) {
      const track = state.track;
      const theme = track.theme;
      const segs = track.segments;
      const total = segs.length;
      const player = state.player;
      const drawDistance = state.quality === 'low' ? 110 : state.quality === 'high' ? 190 : 160;

      const fov = 100 + (state.fovKick || 0);
      const cameraDepth = 1 / Math.tan(((fov / 2) * Math.PI) / 180);
      const cameraHeight = state.cameraMode === 'high' ? 2600 : 1150;
      const playerZ = cameraHeight * cameraDepth;
      // Position wraps: segment z values live in [0, length), so the camera
      // must use the lap-relative position or the road vanishes past lap 1.
      const position = player.z % track.length;
      const baseIndex = Math.floor(position / SEG_LEN) % total;
      const basePercent = (position % SEG_LEN) / SEG_LEN;
      const playerSegment = segs[baseIndex];
      const playerY = playerSegment.y1 + (playerSegment.y2 - playerSegment.y1) * basePercent;
      const playerX = player.x * ROAD_HALF;

      const shakeX = state.shake ? (Math.random() - 0.5) * state.shake : 0;
      const shakeY = state.shake ? (Math.random() - 0.5) * state.shake * 0.5 : 0;

      // --- sky, sun, mountains (parallax from accumulated curve) ---
      const sunX = 0.5 + Math.max(-0.25, Math.min(0.25, -playerSegment.curve * 0.03));
      ctx.save();
      ctx.translate(shakeX, shakeY);
      drawSky(theme, state.time, sunX);
      const skyPar = playerSegment.curve * 30 + (position * 0.00002 % 1) * 0;
      drawRidge(ridgeFar, theme.mountains[0], skyPar * 0.4 + 40, 0.62);
      drawRidge(ridgeNear, theme.mountains[1], skyPar * 0.9 + 90, 0.62);

      // --- road + sprites, back to front ---
      let x = 0;
      let dx = -(playerSegment.curve * basePercent);
      let maxY = H;
      const rendered = [];
      for (let n = 0; n < drawDistance; n++) {
        const seg = segs[(baseIndex + n) % total];
        const looped = seg.index < baseIndex;
        // Camera sits playerZ BEHIND the player (classic OutRun projection):
        // without the -playerZ the nearest segments project thousands of
        // pixels below the screen and the road is invisible.
        const camZ = position - playerZ - (looped ? track.length : 0);
        const p1 = project({ x: 0, y: seg.y1, z: seg.z1 }, playerX - x, playerY + cameraHeight, camZ, cameraDepth);
        const p2 = project({ x: 0, y: seg.y2, z: seg.z2 }, playerX - x - dx, playerY + cameraHeight, camZ, cameraDepth);
        x += dx; dx += seg.curve;
        seg.clip = maxY;
        seg.p1 = p1; seg.p2 = p2;
        if (p1.y >= maxY || p2.y >= p1.y || p2.y >= maxY) continue;
        const fogA = Math.min(0.85, (n / drawDistance) * 0.9);
        drawRoadSegment(p1.x, p1.y, p1.w, p2.x, p2.y, p2.w, seg, theme, fogA);
        // fork: second strip beside the main road
        if (seg.fork) {
          const fx1 = p1.x + p1.w * 2.1, fx2 = p2.x + p2.w * 2.1;
          polygon(fx1 - p1.w * 0.45, p1.y, fx1 + p1.w * 0.45, p1.y, fx2 + p2.w * 0.45, p2.y, fx2 - p2.w * 0.45, p2.y, seg.dark ? theme.roadA : theme.roadB);
        }
        // tunnel arch: sparse elliptical portals, far segments only — a
        // semicircle on every segment stacks into a rainbow fan across the sky.
        if (seg.tunnel && n > 8 && n % 6 === 0 && p1.w < W * 0.18) {
          ctx.strokeStyle = 'rgba(0,229,255,0.7)'; ctx.lineWidth = Math.max(2, p1.w * 0.03);
          ctx.beginPath(); ctx.ellipse(p1.x, p1.y, p1.w * 1.1, p1.w * 0.65, 0, Math.PI, 0); ctx.stroke();
        }
        // items on this segment
        for (const it of seg.items) {
          const ix = p1.x + it.offset * p1.w;
          const iy = p1.y;
          const s = Math.max(4, p1.w * 0.12);
          if (it.type === 'boost') {
            ctx.fillStyle = '#00e5ff';
            ctx.beginPath(); ctx.moveTo(ix, iy - s * 1.6); ctx.lineTo(ix + s, iy); ctx.lineTo(ix, iy + s * 0.4); ctx.lineTo(ix - s, iy); ctx.closePath(); ctx.fill();
          } else if (it.type === 'nitro') {
            ctx.fillStyle = '#2975ff';
            ctx.fillRect(ix - s * 0.4, iy - s * 1.4, s * 0.8, s * 1.4);
            ctx.fillStyle = '#7df9ff'; ctx.fillRect(ix - s * 0.25, iy - s * 1.1, s * 0.5, s * 0.8);
          } else if (it.type === 'oil') {
            ctx.fillStyle = 'rgba(10,10,16,0.85)';
            ctx.beginPath(); ctx.ellipse(ix, iy - 2, s * 1.3, s * 0.4, 0, 0, Math.PI * 2); ctx.fill();
            ctx.strokeStyle = 'rgba(255,41,136,0.6)'; ctx.lineWidth = 1; ctx.stroke();
          } else if (it.type === 'ramp') {
            ctx.fillStyle = '#ffd319';
            ctx.beginPath(); ctx.moveTo(ix - s, iy); ctx.lineTo(ix, iy - s * 1.4); ctx.lineTo(ix + s, iy); ctx.closePath(); ctx.fill();
          } else if (it.type === 'emp') {
            const on = Math.floor(state.time / 450) % 2 === 0;
            if (on) {
              ctx.strokeStyle = '#ff2e3d'; ctx.lineWidth = Math.max(2, s * 0.16);
              ctx.beginPath(); ctx.moveTo(ix - p1.w, iy - s * 2.2); ctx.lineTo(ix + p1.w, iy - s * 2.2); ctx.stroke();
              ctx.fillStyle = 'rgba(255,46,61,0.25)';
              ctx.fillRect(ix - p1.w, iy - s * 2.2, p1.w * 2, s * 0.5);
            } else {
              ctx.strokeStyle = 'rgba(255,46,61,0.35)'; ctx.lineWidth = 1;
              ctx.setLineDash([6, 8]);
              ctx.beginPath(); ctx.moveTo(ix - p1.w, iy - s * 2.2); ctx.lineTo(ix + p1.w, iy - s * 2.2); ctx.stroke();
              ctx.setLineDash([]);
            }
          }
        }
        maxY = p1.y;
        rendered.push(seg);
      }

      // --- roadside sprites + cars, front to back ---
      for (let i = rendered.length - 1; i >= 0; i--) {
        const seg = rendered[i];
        const p1 = seg.p1;
        // Skip roadside sprites on the nearest segments: at that depth a
        // sprite is hundreds of pixels wide and would cover the screen.
        if (p1.y > H * 0.92) continue;
        for (const sp of seg.sprites) {
          const img = sprite(sp.kind);
          const sw = p1.w * 0.45 * sp.scale;
          const sh = sw * 1.25;
          const sx = p1.x + sp.offset * p1.w;
          drawSpriteImage(img, sx, p1.y, sw, sh, seg.clip);
        }
      }
      // rival cars (projected)
      const cars = [];
      for (const r of state.rivals || []) {
        if (r.finished) continue;
        const rel = (r.z - position + track.length * 2) % track.length;
        if (rel > drawDistance * SEG_LEN || rel < 0) continue;
        const segIdx = Math.floor(r.z / SEG_LEN) % total;
        const seg = segs[segIdx];
        if (!seg.p1) continue;
        const scale = seg.p1.scale;
        const sx = seg.p1.x + r.x * seg.p1.w;
        const sy = seg.p1.y;
        const sw = Math.max(8, seg.p1.w * 0.62);
        cars.push({ sx, sy, sw, car: r, seg });
      }
      cars.sort((a, b) => a.sy - b.sy); // far first, near last (painter's)
      for (const c of cars) {
        drawShadow(c.sx, c.sy, c.sw);
        const img = carSprite(c.car.color, c.car.underglow || '#00e5ff', c.car.boss);
        const sh = c.sw * (img.height / img.width);
        ctx.drawImage(img, c.sx - c.sw / 2, c.sy - sh, c.sw, sh);
      }

      // --- particles (world dust/embers, projected) ---
      for (const p of state.particles || []) {
        if (p.screen) continue;
        const rel = (p.z - position + track.length * 2) % track.length;
        if (rel > drawDistance * SEG_LEN) continue;
        const segIdx = Math.floor(p.z / SEG_LEN) % total;
        const seg = segs[segIdx];
        if (!seg.p1) continue;
        const sx = seg.p1.x + p.x * seg.p1.w;
        const sy = seg.p1.y - p.y * seg.p1.scale * H * 0.1;
        ctx.globalAlpha = Math.max(0, p.life);
        ctx.fillStyle = p.color;
        ctx.fillRect(sx, sy, Math.max(2, seg.p1.w * 0.02 * p.size), Math.max(2, seg.p1.w * 0.02 * p.size));
        ctx.globalAlpha = 1;
      }

      // --- player car (fixed chase view, bottom center) ---
      const pc = state.playerCar;
      const pw = state.cameraMode === 'high' ? W * 0.17 : W * 0.24;
      const ph = pw * 0.55;
      const px = W / 2 + (player.x * 30) + (state.steerVis || 0) * 14;
      const py = H * 0.94;
      drawShadow(px, py + 4, pw);
      const pimg = carSprite(pc.color, state.underglow || '#00e5ff', false);
      ctx.save();
      ctx.translate(px, py - ph);
      ctx.rotate((state.steerVis || 0) * 0.06 + (player.drifting ? player.driftDir * 0.1 : 0));
      // NOS flames: drawn first (behind the car), trailing from the exhausts.
      if (player.boosting) {
        ctx.fillStyle = 'rgba(0,180,255,0.85)';
        ctx.beginPath();
        ctx.moveTo(-pw * 0.14, ph * 0.88);
        ctx.lineTo(-pw * 0.1, ph * 1.28 + Math.random() * 10);
        ctx.lineTo(-pw * 0.05, ph * 0.88);
        ctx.closePath(); ctx.fill();
        ctx.beginPath();
        ctx.moveTo(pw * 0.05, ph * 0.88);
        ctx.lineTo(pw * 0.1, ph * 1.28 + Math.random() * 10);
        ctx.lineTo(pw * 0.14, ph * 0.88);
        ctx.closePath(); ctx.fill();
      }
      ctx.drawImage(pimg, -pw / 2, 0, pw, ph);
      ctx.restore();

      // --- screen-space particles: smoke, sparks, speed lines ---
      for (const p of state.particles || []) {
        if (!p.screen) continue;
        ctx.globalAlpha = Math.max(0, Math.min(1, p.life));
        ctx.fillStyle = p.color;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2); ctx.fill();
        ctx.globalAlpha = 1;
      }
      if (player.boosting || state.speed01 > 0.92) {
        ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.lineWidth = 2;
        const n = 10;
        for (let i = 0; i < n; i++) {
          const edge = i % 2 === 0;
          const y = (i * 97 + state.time * 0.9) % H;
          const x0 = edge ? 0 : W;
          const len = 30 + state.speed01 * 90;
          ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(edge ? len : W - len, y + 8); ctx.stroke();
        }
      }
      ctx.restore();
    },
  };
}
