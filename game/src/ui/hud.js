// hud.js — DOM menus + race HUD for Neon Velocity (real-3D edition).
// Menus are real HTML buttons (easy to click, easy to test headlessly);
// the race HUD is DOM over the WebGL canvas: position, lap, times, radar
// minimap, speedometer + RPM + NOS bar with green zone, radio station,
// rewinds left, drift chain, popups, speed lines and takedown flash.

export function fmtTime(t) {
  if (t == null || !isFinite(t)) return '--:--.--';
  const m = Math.floor(t / 60), s = t - m * 60;
  return `${m}:${s < 10 ? '0' : ''}${s.toFixed(2)}`;
}

export function createUI(root) {
  const menu = root.querySelector('#menu');
  const hud = root.querySelector('#hud');
  const msg = root.querySelector('#msg');
  const count = root.querySelector('#countdown');
  const flash = root.querySelector('#flash');
  const speedlines = root.querySelector('#speedlines');
  const viewport = root.querySelector('#viewport');
  let minimapPts = [];
  let msgTimer = null;
  let lastHud = {};

  function el(html) {
    const d = document.createElement('div');
    d.innerHTML = html;
    return d;
  }

  function creditsLine(credits) {
    return `<div class="credits">CR ${credits.toLocaleString('en-US')}</div>`;
  }

  function showMenu(html) {
    menu.innerHTML = html;
    menu.style.display = 'flex';
    hud.style.display = 'none';
  }
  function hideMenu() {
    menu.style.display = 'none';
    hud.style.display = 'block';
  }

  const api = {
    // ------------------------------------------------------------ menus
    title(prof) {
      showMenu(`
        <h1 class="game-title">NEON VELOCITY</h1>
        <div class="subtitle">— SUNSET GRAND PRIX · HORIZON FESTIVAL —</div>
        <p class="tagline">Out-drive 5 rivals across 6 tracks. Win credits, tune your car, beat THE SOVEREIGN.</p>
        <button class="btn accent" data-action="champ">🏁 CHAMPIONSHIP</button>
        <button class="btn" data-action="single">SINGLE RACE</button>
        <button class="btn" data-action="cars">SELECT CAR</button>
        <button class="btn" data-action="garage">GARAGE</button>
        <button class="btn" data-action="settings">SETTINGS</button>
        <div class="foot">Car: ${prof.carName} · Credits: ${prof.credits.toLocaleString('en-US')} CR · Wins: ${prof.wins}</div>
        <div class="foot dim">Keys: Arrows/WASD drive · Space NOS · C camera · M mute · R rewind · P pause · 1/2/3 radio</div>`);
    },
    tracks(tracks, unlocked) {
      showMenu(`
        <h1 class="game-title small">SELECT TRACK</h1>
        ${tracks.map((t, i) => `
          <button class="btn track ${unlocked[i] ? '' : 'disabled'}" data-action="track:${t.id}" ${unlocked[i] ? '' : 'disabled'}>
            ${unlocked[i] ? '' : '🔒 '}${i + 1}. ${t.name} · ${'★'.repeat(Math.min(5, t.difficulty))}${'☆'.repeat(Math.max(0, 5 - t.difficulty))}
            <span class="track-desc">${t.desc}</span>
          </button>`).join('')}
        <button class="btn" data-action="back">BACK</button>`);
    },
    cars(cars, owned, credits, current) {
      showMenu(`
        <h1 class="game-title small">SELECT CAR</h1>
        ${creditsLine(credits)}
        ${cars.map((c) => {
          const has = owned.includes(c.id);
          const label = `${has ? '' : '🔒 '}${c.name} · ${c.tag} · ${has ? 'OWNED' : c.price + ' CR'}`;
          return `<button class="btn car ${current === c.id ? 'accent' : ''} ${!has && credits < c.price ? 'disabled' : ''}"
            data-action="car:${c.id}" ${!has && credits < c.price ? 'disabled' : ''}>${label}
            <span class="track-desc">${c.desc}</span></button>`;
        }).join('')}
        <button class="btn" data-action="back">BACK</button>`);
    },
    garage(g) {
      showMenu(`
        <h1 class="game-title small">GARAGE — ${g.carName}</h1>
        ${creditsLine(g.credits)}
        <div class="section">UPGRADES (4 categories × 4 levels)</div>
        <div class="grid4">
          ${g.upgrades.map((u) => {
            const lv = g.levels[u.id] || 0;
            const maxed = lv >= u.max;
            const cost = maxed ? 0 : u.costs[lv];
            return `<button class="btn small ${maxed || g.credits < cost ? 'disabled' : ''}" data-action="up:${u.id}" ${maxed || g.credits < cost ? 'disabled' : ''}>
              ${u.name} Lv${lv}${maxed ? ' MAX' : ' · ' + cost + ' CR'}
              <span class="bar"><span style="width:${(lv / u.max) * 100}%"></span></span></button>`;
          }).join('')}
        </div>
        <div class="section">RELICS — equip up to 3</div>
        <div class="grid6">
          ${g.relics.map((r) => {
            const has = g.equipped.includes(r.id);
            const owned = g.ownedRelics.includes(r.id);
            return `<button class="btn tiny ${has ? 'accent' : ''} ${!owned && g.credits < r.cost ? 'disabled' : ''}"
              data-action="relic:${r.id}" title="${r.desc}" ${!owned && g.credits < r.cost ? 'disabled' : ''}>
              ${has ? '✓ ' : ''}${r.name}${owned ? '' : ' · ' + r.cost}</button>`;
          }).join('')}
        </div>
        <div class="section">PAINT — body / underglow / exhaust</div>
        ${['body', 'underglow', 'flame'].map((slot) => `
          <div class="paint-row"><span>${slot.toUpperCase()}:</span>
            ${g.palette.map((p) => `<button class="swatch ${g.colors[slot] === p.id ? 'sel' : ''}"
              data-action="paint:${slot}:${p.id}" style="background:${p.hex}" title="${p.name}"></button>`).join('')}
          </div>`).join('')}
        <button class="btn" data-action="back">BACK</button>`);
    },
    settings(s) {
      const row = (label, key, values, current) => `
        <div class="set-row"><span>${label}</span><span class="set-btns">
          ${values.map((v) => `<button class="btn tiny ${current === v ? 'accent' : ''}" data-action="${key}:${v}">${v.toUpperCase()}</button>`).join('')}
        </span></div>`;
      showMenu(`
        <h1 class="game-title small">SETTINGS</h1>
        ${row('AI DIFFICULTY', 'diff', ['rookie', 'pro', 'ace'], s.difficulty)}
        ${row('GRAPHICS QUALITY', 'quality', ['low', 'medium', 'high'], s.quality)}
        ${row('TRANSMISSION', 'trans', ['auto', 'manual'], s.transmission)}
        ${[['Master', 'master'], ['SFX', 'sfx'], ['Music', 'music']].map(([label, key]) => `
          <div class="set-row"><span>${label.toUpperCase()} VOLUME</span>
            <input type="range" min="0" max="100" value="${Math.round(s.volumes[key] * 100)}" data-vol="${key}">
            <span class="vol-val">${Math.round(s.volumes[key] * 100)}%</span></div>`).join('')}
        <button class="btn" data-action="back">BACK</button>`);
    },
    series(series, progress) {
      showMenu(`
        <h1 class="game-title small">HORIZON FESTIVAL — CHAMPIONSHIP</h1>
        <p class="tagline">6 tracks · 3 series · 3 mini-bosses · THE SOVEREIGN</p>
        ${series.map((s, i) => `
          <div class="series-row ${progress.series === i ? 'cur' : ''}">
            SERIES ${i + 1}: ${s.tracks.map((t) => t.toUpperCase()).join('  →  ')} → BOSS ${s.boss.toUpperCase()}
            ${progress.seriesDone[i] ? ' ✓ CLEARED' : ''}
          </div>`).join('')}
        <p class="tagline gold">Beat THE SOVEREIGN on Orbital Skyway to unlock the Omega Prototype + 2,500 CR.</p>
        <button class="btn accent" data-action="series:0">START SERIES ${progress.series + 1}</button>
        <button class="btn" data-action="back">BACK</button>`);
    },
    bossIntro(boss) {
      showMenu(`
        <h1 class="game-title small danger">⚠ BOSS DUEL ⚠</h1>
        <div class="boss-name">${boss.name}</div>
        <p class="tagline">${boss.desc}</p>
        <p class="tagline gold">1 v 1 · 3 laps · beat the boss to advance</p>
        <button class="btn accent" data-action="boss:go">START DUEL</button>
        <button class="btn" data-action="back">BACK</button>`);
    },
    pause() {
      showMenu(`
        <h1 class="game-title small">PAUSED</h1>
        <button class="btn accent" data-action="resume">RESUME</button>
        <button class="btn" data-action="quit">QUIT TO TITLE</button>`);
    },
    results(res) {
      showMenu(`
        <h1 class="game-title small">${res.title}</h1>
        <p class="tagline">${res.sub}</p>
        <div class="results">
          ${res.rows.map((r, i) => `
            <div class="res-row ${r.me ? 'me' : ''}">
              <span>${i + 1}. <b style="color:${r.color}">${r.name}</b></span><span>${r.time}</span>
            </div>`).join('')}
        </div>
        ${res.credits != null ? `<div class="credits-big">+${res.credits} CR</div>` : ''}
        ${(res.buttons || ['continue']).map((b, i) => {
          const labels = { continue: 'CONTINUE', retry: 'RETRY RACE', next: 'NEXT TRACK', garage: 'GARAGE', title: 'TITLE' };
          return `<button class="btn ${i === 0 ? 'accent' : ''}" data-action="${b}">${labels[b] || b.toUpperCase()}</button>`;
        }).join('')}`);
    },
    hideMenu,
    showHUD() { hideMenu(); },

    // ------------------------------------------------------------ race HUD
    minimapInit(spline) {
      const pts = spline.samples.map((s) => [s.pos[0], s.pos[2]]);
      let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
      for (const [x, z] of pts) {
        minX = Math.min(minX, x); maxX = Math.max(maxX, x);
        minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
      }
      const sx = maxX - minX || 1, sz = maxZ - minZ || 1;
      minimapPts = pts.map(([x, z]) => [(x - minX) / sx, (z - minZ) / sz]);
    },
    minimapPoint(frac) {
      if (!minimapPts.length) return [0.5, 0.5];
      const f = Math.max(0, Math.min(0.999, frac));
      const i = Math.floor(f * minimapPts.length);
      return minimapPts[i];
    },
    minimapDraw(dots) {
      const cv = hud.querySelector('#minimap');
      if (!cv || !minimapPts.length) return;
      const g = cv.getContext('2d');
      const W = cv.width, H = cv.height;
      g.clearRect(0, 0, W, H);
      g.strokeStyle = '#00e5ff'; g.lineWidth = 2;
      g.beginPath();
      minimapPts.forEach(([x, y], i) => {
        const px = 6 + x * (W - 12), py = 6 + y * (H - 12);
        if (i === 0) g.moveTo(px, py); else g.lineTo(px, py);
      });
      g.closePath(); g.stroke();
      for (const d of dots) {
        const px = 6 + d.x * (W - 12), py = 6 + d.y * (H - 12);
        g.fillStyle = d.color;
        g.beginPath(); g.arc(px, py, d.me ? 5 : 3.5, 0, Math.PI * 2); g.fill();
      }
    },
    updateHUD(r) {
      const set = (id, v) => {
        if (lastHud[id] !== v) {
          lastHud[id] = v;
          const e = hud.querySelector('#' + id);
          if (e) e.textContent = v;
        }
      };
      set('hud-place', `${r.place}/${r.total}`);
      set('hud-lap', `LAP ${r.lap}/${r.laps}`);
      set('hud-time', `TIME ${fmtTime(r.time)}`);
      set('hud-last', r.lastLap != null ? `LAST ${fmtTime(r.lastLap)}` : '');
      set('hud-best', r.bestLap != null ? `BEST ${fmtTime(r.bestLap)}` : '');
      set('hud-track', r.trackName.toUpperCase());
      set('hud-final', r.finalLap ? 'FINAL LAP!' : '');
      set('hud-speed', String(Math.round(r.speedKmh)));
      set('hud-gear', r.manual ? `GEAR ${r.gear}` : 'AUTO');
      set('hud-station', r.station || '');
      set('hud-rewind', `REWIND ×${r.rewinds}`);
      set('hud-drift', r.drifting ? `DRIFT ${r.driftTime.toFixed(1)}s ×${Math.max(1, r.driftChain)}` : '');
      set('hud-nos-label', r.boosting ? `NOS L${r.nosLevel}${r.perfect ? ' ★PERFECT!' : ''}` : 'NOS');
      const nosBar = hud.querySelector('#hud-nos-fill');
      if (nosBar) nosBar.style.width = `${Math.round(r.nos01 * 100)}%`;
      const rpmBar = hud.querySelector('#hud-rpm-fill');
      if (rpmBar) {
        rpmBar.style.width = `${Math.round(r.rpm01 * 100)}%`;
        rpmBar.style.background = r.rpm01 > 0.85 ? '#ff2e3d' : '#ffd319';
      }
      if (r.dots) this.minimapDraw(r.dots);
    },
    countdown(n) {
      count.textContent = n === 0 ? 'GO!' : String(n);
      count.style.display = 'block';
      count.className = n === 0 ? 'go' : '';
    },
    countdownHide() { count.style.display = 'none'; },
    popup(text, sub) {
      msg.innerHTML = sub ? `<b>${text}</b><span>${sub}</span>` : `<b>${text}</b>`;
      msg.style.display = 'block';
      msg.classList.remove('pop');
      void msg.offsetWidth;
      msg.classList.add('pop');
      clearTimeout(msgTimer);
      msgTimer = setTimeout(() => { msg.style.display = 'none'; }, 1800);
    },
    takedownFlash() {
      flash.classList.remove('on');
      void flash.offsetWidth;
      flash.classList.add('on');
    },
    setSpeedLines(on) {
      speedlines.style.display = on ? 'block' : 'none';
    },
    menuEl: menu,
    root,
  };
  return api;
}
