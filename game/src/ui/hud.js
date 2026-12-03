// Canvas-drawn UI for Neon Velocity — Ultimate Edition: menus, garage,
// settings, race HUD (position, lap, times, radar minimap, speedometer,
// NOS bar), results and podium. Every draw function returns the list of
// clickable buttons {id, x, y, w, h} for the game layer to hit-test.

function btn(ctx, list, id, x, y, w, h, label, opts) {
  const o = opts || {};
  const hover = o.hover === id;
  ctx.fillStyle = o.disabled ? '#2a2a3a' : hover ? '#ff2e88' : (o.accent ? '#ff2e88' : '#1c1c34');
  ctx.strokeStyle = o.disabled ? '#444' : (o.accent ? '#ffd319' : '#00e5ff');
  ctx.lineWidth = 2;
  roundRect(ctx, x, y, w, h, 8);
  ctx.fill(); ctx.stroke();
  ctx.fillStyle = o.disabled ? '#777' : '#fff';
  ctx.font = `bold ${o.font || 20}px monospace`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(label, x + w / 2, y + h / 2 + 1);
  list.push({ id, x, y, w, h, disabled: !!o.disabled });
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y); ctx.arcTo(x + w, y, x + w, y + r, r);
  ctx.lineTo(x + w, y + h - r); ctx.arcTo(x + w, y + h, x + w - r, y + h, r);
  ctx.lineTo(x + r, y + h); ctx.arcTo(x, y + h, x, y + h - r, r);
  ctx.lineTo(x, y + r); ctx.arcTo(x, y, x + r, y, r);
  ctx.closePath();
}

function panel(ctx, x, y, w, h) {
  ctx.fillStyle = 'rgba(10,10,26,0.82)';
  roundRect(ctx, x, y, w, h, 12); ctx.fill();
  ctx.strokeStyle = 'rgba(0,229,255,0.6)'; ctx.lineWidth = 2; ctx.stroke();
}

function title(ctx, W, H, text, sub) {
  ctx.fillStyle = '#ffd319';
  ctx.font = `bold ${Math.floor(H * 0.075)}px monospace`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.shadowColor = '#ff2e88'; ctx.shadowBlur = 18;
  ctx.fillText(text, W / 2, H * 0.14);
  ctx.shadowBlur = 0;
  if (sub) {
    ctx.fillStyle = '#7df9ff';
    ctx.font = `bold ${Math.floor(H * 0.03)}px monospace`;
    ctx.fillText(sub, W / 2, H * 0.14 + H * 0.06);
  }
}

function creditsLine(ctx, W, credits) {
  ctx.fillStyle = '#ffd319';
  ctx.font = 'bold 20px monospace';
  ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
  ctx.fillText(`CR ${credits.toLocaleString('en-US')}`, W - 24, 26);
}

// Minimap: integrate the curve into a winding offset (like the road's own
// x accumulation) so the shape reads as a circuit, then normalize into the box.
export function minimapPoints(track) {
  const pts = [];
  let mx = 0, dx = 0, my = 0;
  for (const s of track.segments) { dx += s.curve; mx += dx; my += 1; pts.push({ x: mx, y: my }); }
  let minX = Infinity, maxX = -Infinity;
  for (const p of pts) { minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); }
  const spanX = Math.max(1, maxX - minX), spanY = my || 1;
  return pts.map((p) => ({ x: (p.x - minX) / spanX, y: p.y / spanY }));
}

export const UI = {
  drawTitle(ctx, W, H, profile) {
    const list = [];
    title(ctx, W, H, 'NEON VELOCITY', '— SUNSET GRAND PRIX · ULTIMATE EDITION —');
    ctx.fillStyle = '#e8e8f0'; ctx.font = '16px monospace'; ctx.textAlign = 'center';
    ctx.fillText('Out-drive 5 rivals across 6 tracks. Win credits, tune your car, beat THE SOVEREIGN.', W / 2, H * 0.26);
    const bw = 300, bh = 52, bx = W / 2 - bw / 2;
    let y = H * 0.36;
    btn(ctx, list, 'champ', bx, y, bw, bh, 'CHAMPIONSHIP', { accent: true }); y += 66;
    btn(ctx, list, 'single', bx, y, bw, bh, 'SINGLE RACE'); y += 66;
    btn(ctx, list, 'garage', bx, y, bw, bh, 'GARAGE'); y += 66;
    btn(ctx, list, 'settings', bx, y, bw, bh, 'SETTINGS'); y += 66;
    ctx.fillStyle = '#7df9ff'; ctx.font = '15px monospace';
    ctx.fillText(`Car: ${profile.carName}  ·  Credits: ${profile.credits.toLocaleString('en-US')} CR  ·  Wins: ${profile.wins}`, W / 2, y + 8);
    ctx.fillStyle = '#888'; ctx.font = '13px monospace';
    ctx.fillText('Keys: Arrows/WASD drive · Space NOS · C camera · M mute · R reset · P pause', W / 2, H - 22);
    return list;
  },

  drawTrackSelect(ctx, W, H, tracks, unlocked) {
    const list = [];
    title(ctx, W, H, 'SELECT TRACK', '');
    const bw = 420, bh = 52, bx = W / 2 - bw / 2;
    let y = H * 0.26;
    tracks.forEach((t, i) => {
      const ok = unlocked[i];
      btn(ctx, list, 'track:' + t.id, bx, y, bw, bh,
        `${ok ? '' : '🔒 '}${i + 1}. ${t.name}  ·  ${'★'.repeat(t.difficulty)}${'☆'.repeat(5 - t.difficulty)}`,
        { disabled: !ok, font: 18 });
      y += 62;
    });
    btn(ctx, list, 'back', W / 2 - 110, y + 4, 220, 44, 'BACK');
    return list;
  },

  drawCarSelect(ctx, W, H, cars, owned, credits, current) {
    const list = [];
    title(ctx, W, H, 'SELECT CAR', '');
    creditsLine(ctx, W, credits);
    const bw = 460, bh = 54, bx = W / 2 - bw / 2;
    let y = H * 0.26;
    cars.forEach((c) => {
      const has = owned.includes(c.id);
      const label = `${has ? '' : '🔒 '}${c.name}  ·  ${c.tag}  ·  ${has ? 'OWNED' : c.price + ' CR'}`;
      btn(ctx, list, 'car:' + c.id, bx, y, bw, bh, label,
        { disabled: !has && credits < c.price, accent: current === c.id, font: 17 });
      y += 66;
    });
    btn(ctx, list, 'back', W / 2 - 110, y + 2, 220, 44, 'BACK');
    return list;
  },

  drawGarage(ctx, W, H, g) {
    // g: { credits, levels, upgrades, relics, equipped, colors, palette, carName }
    // Compact layout that fits the 960x600 canvas: upgrades in one row of 4
    // cards, relics 6x2, paint 3 rows, BACK at the bottom with no overlaps.
    const list = [];
    title(ctx, W, H, 'GARAGE — ' + g.carName, '');
    creditsLine(ctx, W, g.credits);
    ctx.fillStyle = '#e8e8f0'; ctx.font = 'bold 16px monospace'; ctx.textAlign = 'left';
    ctx.fillText('UPGRADES (4 categories × 4 levels)', 60, 118);
    g.upgrades.forEach((u, i) => {
      const lv = g.levels[u.id] || 0;
      const maxed = lv >= u.max;
      const cost = maxed ? 0 : u.costs[lv];
      const x = 60 + i * 220;
      btn(ctx, list, 'up:' + u.id, x, 130, 200, 52,
        maxed ? `${u.name} MAX` : `${u.name} Lv${lv} · ${cost} CR`,
        { disabled: maxed || g.credits < cost, font: 13 });
      ctx.fillStyle = 'rgba(255,255,255,0.15)';
      ctx.fillRect(x, 188, 200, 5);
      ctx.fillStyle = '#00e5ff';
      ctx.fillRect(x, 188, 200 * (lv / u.max), 5);
    });
    ctx.fillStyle = '#e8e8f0'; ctx.font = 'bold 16px monospace';
    ctx.fillText('RELICS — equip up to 3', 60, 222);
    g.relics.forEach((r, i) => {
      const has = g.equipped.includes(r.id);
      const owned = g.ownedRelics.includes(r.id);
      const x = 60 + (i % 6) * 145;
      const yy = 236 + Math.floor(i / 6) * 40;
      const label = `${has ? '✓ ' : ''}${r.name}${owned ? '' : ' · ' + r.cost}`;
      btn(ctx, list, 'relic:' + r.id, x, yy, 135, 32, label,
        { accent: has, disabled: !owned && g.credits < r.cost, font: 12 });
    });
    ctx.fillStyle = '#e8e8f0'; ctx.font = 'bold 16px monospace';
    ctx.fillText('PAINT — body / underglow / exhaust', 60, 338);
    ['body', 'underglow', 'flame'].forEach((slot, s) => {
      const y = 352 + s * 38;
      ctx.fillStyle = '#fff'; ctx.font = '15px monospace';
      ctx.fillText(slot.toUpperCase() + ':', 60, y + 14);
      g.palette.forEach((p, i) => {
        const x = 180 + i * 42;
        ctx.fillStyle = p.hex;
        ctx.beginPath(); ctx.arc(x, y + 10, g.colors[slot] === p.id ? 15 : 11, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = g.colors[slot] === p.id ? '#fff' : '#555'; ctx.lineWidth = 2; ctx.stroke();
        list.push({ id: `paint:${slot}:${p.id}`, x: x - 16, y: y - 6, w: 32, h: 32 });
      });
    });
    btn(ctx, list, 'back', W / 2 - 110, H - 64, 220, 44, 'BACK');
    return list;
  },

  drawSettings(ctx, W, H, s) {
    const list = [];
    title(ctx, W, H, 'SETTINGS', '');
    const bx = W / 2 - 260;
    let y = H * 0.28;
    ctx.fillStyle = '#fff'; ctx.font = 'bold 17px monospace'; ctx.textAlign = 'left';
    ctx.fillText('AI DIFFICULTY', bx, y);
    ['rookie', 'pro', 'ace'].forEach((d, i) => {
      btn(ctx, list, 'diff:' + d, bx + 220 + i * 110, y - 18, 100, 34, d.toUpperCase(),
        { accent: s.difficulty === d, font: 14 });
    });
    y += 56;
    ctx.fillText('GRAPHICS QUALITY', bx, y);
    ['low', 'medium', 'high'].forEach((q, i) => {
      btn(ctx, list, 'quality:' + q, bx + 220 + i * 110, y - 18, 100, 34, q.toUpperCase(),
        { accent: s.quality === q, font: 14 });
    });
    y += 56;
    ctx.fillText('TRANSMISSION', bx, y);
    ['auto', 'manual'].forEach((t, i) => {
      btn(ctx, list, 'trans:' + t, bx + 220 + i * 110, y - 18, 100, 34, t.toUpperCase(),
        { accent: s.transmission === t, font: 14 });
    });
    y += 56;
    [['Master', 'master'], ['SFX', 'sfx'], ['Music', 'music']].forEach(([label, key]) => {
      ctx.fillStyle = '#fff'; ctx.font = 'bold 17px monospace';
      ctx.fillText(label.toUpperCase() + ' VOLUME', bx, y);
      const v = s.volumes[key];
      ctx.fillStyle = '#222'; roundRect(ctx, bx + 220, y - 12, 300, 14, 7); ctx.fill();
      ctx.fillStyle = '#00e5ff'; roundRect(ctx, bx + 220, y - 12, 300 * v, 14, 7); ctx.fill();
      list.push({ id: 'vol:' + key, x: bx + 220, y: y - 16, w: 300, h: 22 });
      ctx.fillStyle = '#ffd319'; ctx.font = '14px monospace'; ctx.textAlign = 'left';
      ctx.fillText(Math.round(v * 100) + '%', bx + 530, y);
      y += 44;
    });
    btn(ctx, list, 'back', W / 2 - 110, y + 10, 220, 44, 'BACK');
    return list;
  },

  drawSeries(ctx, W, H, series, progress) {
    const list = [];
    title(ctx, W, H, 'CHAMPIONSHIP', '6 tracks · 3 series · 3 mini-bosses · THE SOVEREIGN');
    let y = H * 0.3;
    series.forEach((s, i) => {
      const done = progress.seriesDone[i];
      const cur = progress.series === i;
      ctx.fillStyle = cur ? '#ffd319' : '#e8e8f0';
      ctx.font = 'bold 19px monospace'; ctx.textAlign = 'left';
      ctx.fillText(`SERIES ${i + 1}: ${s.tracks.map((t) => t.toUpperCase()).join('  →  ')}  →  BOSS ${s.boss.toUpperCase()}${done ? '  ✓ CLEARED' : ''}`,
        W / 2 - 330, y);
      y += 46;
    });
    y += 10;
    ctx.fillStyle = '#ff2e88'; ctx.font = 'bold 17px monospace'; ctx.textAlign = 'center';
    ctx.fillText('Beat THE SOVEREIGN on Orbital Skyway to unlock the Omega Prototype + 2,500 CR.', W / 2, y);
    btn(ctx, list, 'series:0', W / 2 - 160, y + 30, 320, 52, 'START SERIES ' + (progress.series + 1), { accent: true });
    btn(ctx, list, 'back', W / 2 - 110, y + 96, 220, 44, 'BACK');
    return list;
  },

  drawPause(ctx, W, H) {
    const list = [];
    ctx.fillStyle = 'rgba(5,5,15,0.72)'; ctx.fillRect(0, 0, W, H);
    title(ctx, W, H, 'PAUSED', '');
    btn(ctx, list, 'resume', W / 2 - 150, H * 0.36, 300, 52, 'RESUME', { accent: true });
    btn(ctx, list, 'quit', W / 2 - 150, H * 0.36 + 66, 300, 52, 'QUIT TO TITLE');
    return list;
  },

  drawBossIntro(ctx, W, H, boss) {
    const list = [];
    ctx.fillStyle = 'rgba(5,0,10,0.78)'; ctx.fillRect(0, 0, W, H);
    title(ctx, W, H, '⚠ BOSS DUEL ⚠', '');
    ctx.fillStyle = '#ff2e3d'; ctx.font = 'bold 34px monospace'; ctx.textAlign = 'center';
    ctx.fillText(boss.name, W / 2, H * 0.36);
    ctx.fillStyle = '#e8e8f0'; ctx.font = '17px monospace';
    ctx.fillText(boss.desc, W / 2, H * 0.44, W * 0.7);
    ctx.fillStyle = '#ffd319'; ctx.font = 'bold 18px monospace';
    ctx.fillText('1 v 1 · 3 laps · beat the boss to advance', W / 2, H * 0.52);
    btn(ctx, list, 'boss:go', W / 2 - 160, H * 0.6, 320, 56, 'START DUEL', { accent: true });
    btn(ctx, list, 'back', W / 2 - 110, H * 0.6 + 70, 220, 44, 'BACK');
    return list;
  },

  // ------------------------------------------------------------ race HUD
  drawHUD(ctx, W, H, r) {
    // r: { place, total, lap, laps, time, lastLap, bestLap, speedKmh, rpm01,
    //      nos01, boosting, drifting, driftTime, relics, msg, msgT, trackName,
    //      minimap, dots, finalLap, gear, manual }
    ctx.textBaseline = 'middle';
    // position
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 44px monospace'; ctx.textAlign = 'left';
    ctx.shadowColor = '#ff2e88'; ctx.shadowBlur = 12;
    ctx.fillText(`${r.place}/${r.total}`, 22, 44);
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#7df9ff'; ctx.font = 'bold 20px monospace';
    ctx.fillText(`LAP ${r.lap}/${r.laps}`, 22, 82);
    ctx.fillStyle = '#e8e8f0'; ctx.font = '16px monospace';
    ctx.fillText(`TIME ${fmtTime(r.time)}`, 22, 108);
    if (r.lastLap != null) ctx.fillText(`LAST ${fmtTime(r.lastLap)}`, 22, 130);
    if (r.bestLap != null) ctx.fillText(`BEST ${fmtTime(r.bestLap)}`, 22, 152);
    ctx.fillStyle = '#ffd319'; ctx.font = 'bold 16px monospace';
    ctx.fillText(r.trackName.toUpperCase(), 22, 178);
    if (r.finalLap) {
      ctx.fillStyle = '#ff2e3d'; ctx.font = 'bold 22px monospace';
      ctx.fillText('FINAL LAP!', 22, 204);
    }
    // minimap (top right)
    const mw = 170, mh = 110, mx = W - mw - 18, my = 14;
    panel(ctx, mx - 6, my - 6, mw + 12, mh + 12);
    ctx.strokeStyle = '#00e5ff'; ctx.lineWidth = 2;
    ctx.beginPath();
    r.minimap.forEach((p, i) => {
      const x = mx + 8 + p.x * (mw - 16), y = my + 8 + p.y * (mh - 16);
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    });
    ctx.closePath(); ctx.stroke();
    for (const d of r.dots) {
      const x = mx + 8 + d.x * (mw - 16), y = my + 8 + d.y * (mh - 16);
      ctx.fillStyle = d.color;
      ctx.beginPath(); ctx.arc(x, y, d.me ? 5 : 3.5, 0, Math.PI * 2); ctx.fill();
    }
    // speedometer (bottom right)
    const sx = W - 210, sy = H - 118;
    panel(ctx, sx, sy, 192, 100);
    ctx.fillStyle = '#fff'; ctx.font = 'bold 40px monospace'; ctx.textAlign = 'right';
    ctx.fillText(String(Math.round(r.speedKmh)), sx + 118, sy + 42);
    ctx.fillStyle = '#7df9ff'; ctx.font = 'bold 15px monospace'; ctx.textAlign = 'left';
    ctx.fillText('km/h', sx + 124, sy + 44);
    // RPM bar
    ctx.fillStyle = '#222'; roundRect(ctx, sx + 12, sy + 66, 168, 10, 5); ctx.fill();
    ctx.fillStyle = r.rpm01 > 0.85 ? '#ff2e3d' : '#ffd319';
    roundRect(ctx, sx + 12, sy + 66, 168 * r.rpm01, 10, 5); ctx.fill();
    ctx.fillStyle = '#e8e8f0'; ctx.font = 'bold 13px monospace'; ctx.textAlign = 'left';
    ctx.fillText(r.manual ? `GEAR ${r.gear}` : 'AUTO', sx + 12, sy + 90);
    // NOS bar (bottom left)
    const nx = 22, ny = H - 64;
    ctx.fillStyle = '#fff'; ctx.font = 'bold 16px monospace';
    ctx.fillText('NOS', nx, ny - 16);
    ctx.fillStyle = '#111a2a'; roundRect(ctx, nx, ny, 220, 18, 9); ctx.fill();
    const nosGrad = ctx.createLinearGradient(nx, ny, nx + 220, ny);
    nosGrad.addColorStop(0, '#00b4ff'); nosGrad.addColorStop(1, '#00e5ff');
    ctx.fillStyle = nosGrad;
    if (r.nos01 > 0) { roundRect(ctx, nx, ny, 220 * r.nos01, 18, 9); ctx.fill(); }
    if (r.boosting) {
      ctx.fillStyle = '#fff'; ctx.font = 'bold 15px monospace';
      ctx.fillText('BOOST!', nx + 232, ny + 9);
    }
    // drift indicator (top-center, clear of the player car sprite)
    if (r.drifting) {
      ctx.fillStyle = '#ffb35c'; ctx.font = 'bold 22px monospace'; ctx.textAlign = 'center';
      ctx.fillText(`DRIFT ${r.driftTime.toFixed(1)}s  +NOS`, W / 2, H * 0.38);
    }
    // relic icons
    ctx.textAlign = 'left';
    r.relics.forEach((name, i) => {
      ctx.fillStyle = '#b45cff'; ctx.font = 'bold 13px monospace';
      ctx.fillText('◆ ' + name, 22, H - 96 - i * 18);
    });
    // transient message
    if (r.msg && r.msgT > 0) {
      ctx.fillStyle = '#ffd319'; ctx.font = 'bold 26px monospace'; ctx.textAlign = 'center';
      ctx.shadowColor = '#000'; ctx.shadowBlur = 6;
      ctx.fillText(r.msg, W / 2, H * 0.3);
      ctx.shadowBlur = 0;
    }
    return [];
  },

  drawCountdown(ctx, W, H, n) {
    ctx.fillStyle = n === 0 ? '#00e5ff' : '#ffd319';
    ctx.font = 'bold 110px monospace'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.shadowColor = '#ff2e88'; ctx.shadowBlur = 30;
    ctx.fillText(n === 0 ? 'GO!' : String(n), W / 2, H * 0.42);
    ctx.shadowBlur = 0;
    return [];
  },

  drawResults(ctx, W, H, res) {
    // res: { rows: [{name, color, time, me}], title, sub, credits, buttons }
    const list = [];
    title(ctx, W, H, res.title, res.sub);
    const bw = 520, bx = W / 2 - bw / 2;
    let y = H * 0.28;
    panel(ctx, bx, y, bw, res.rows.length * 34 + 24);
    res.rows.forEach((r, i) => {
      ctx.fillStyle = r.me ? '#ffd319' : '#e8e8f0';
      ctx.font = 'bold 18px monospace'; ctx.textAlign = 'left';
      ctx.fillText(`${i + 1}. ${r.name}`, bx + 18, y + 30 + i * 34);
      ctx.textAlign = 'right';
      ctx.fillText(r.time, bx + bw - 18, y + 30 + i * 34);
      ctx.textAlign = 'left';
    });
    y += res.rows.length * 34 + 44;
    if (res.credits != null) {
      ctx.fillStyle = '#ffd319'; ctx.font = 'bold 22px monospace'; ctx.textAlign = 'center';
      ctx.fillText(`+${res.credits} CR`, W / 2, y);
      y += 34;
    }
    (res.buttons || ['continue']).forEach((b, i) => {
      const labels = { continue: 'CONTINUE', retry: 'RETRY RACE', next: 'NEXT TRACK', garage: 'GARAGE', title: 'TITLE' };
      btn(ctx, list, b, W / 2 - 150, y + i * 62, 300, 50, labels[b] || b.toUpperCase(), { accent: i === 0 });
    });
    return list;
  },
};

export function fmtTime(t) {
  if (t == null || !isFinite(t)) return '--:--.--';
  const m = Math.floor(t / 60), s = t - m * 60;
  return `${m}:${s < 10 ? '0' : ''}${s.toFixed(2)}`;
}
