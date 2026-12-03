# Neon Velocity — Sunset Grand Prix · Ultimate Edition

[![make.fun · best-racing-game-20261202-2000](https://make.fun/badge/best-racing-game-20261202-2000.svg)](https://make.fun/bounty/best-racing-game-20261202-2000?utm_source=github&utm_medium=readme&utm_campaign=best-racing-game-20261202-2000)
[![rank](https://make.fun/badge/best-racing-game-20261202-2000/Fourteenjs/racing-game/rank.svg)](https://make.fun/bounty/best-racing-game-20261202-2000/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-racing-game-20261202-2000)
[![reward](https://make.fun/badge/best-racing-game-20261202-2000/Fourteenjs/racing-game/reward.svg)](https://make.fun/bounty/best-racing-game-20261202-2000?utm_source=github&utm_medium=readme&utm_campaign=best-racing-game-20261202-2000)

The sun is setting, the engines are screaming, and THE SOVEREIGN wants your crown. **Neon Velocity — Ultimate Edition** is a procedural pseudo-3D arcade racer with a dynamic chase cam: drift through beach sweepers, brake late into neon city corners, survive volcano hairpins, take the dockyard shortcut, slide through the crystal cavern, and duel the boss on the orbital skyway.

A complete, original racing game that runs offline in a desktop browser from static files: no build step, no network requests, no libraries, no external assets. Every visual — the retro sun, neon palms, hologram billboards, crystal pillars, the cars themselves — is drawn in code, and all sound is synthesized with WebAudio.

## How to play

- **Goal:** finish 3 laps ahead of 5 AI rivals. Positions, lap times, and best laps are tracked live; your best laps persist between sessions.
- **Drive:** Arrow keys or WASD to steer and accelerate, S / Down to brake and reverse. Brake-tap while turning hard at speed to **drift** — drifting charges your NOS bar. Stay on the asphalt: off-track slows you hard and the guardrails spark and scrub your speed.
- **NOS:** grab blue canisters (+35% tank) or drift to charge, then press **Space** to boost — the camera pulls back, the FOV widens, and blue flames shoot from your exhaust. Boost pads give a free 1.5s kick. Watch for black **oil slicks** (spin-out unless you brake through them), blinking **EMP gates** on later tracks (-50% speed, drains NOS), and **ramps** (air time bonus + NOS on a clean landing).
- **Tracks (6):** Sunset Coast, Neon Metropolis, Volcano Ridge, Cyber Dockyard (branching road: safe lane vs risky shortcut), Crystal Cavern (slippery, -15% traction), Orbital Skyway (final boss track, ramps and moving lasers).
- **Cars (5):** Spectre GT (starter, balanced), Valkyrie Drift (sharp turning, fast NOS charge while drifting), Titan Muscle (heavy, huge top speed, shoves rivals), Phantom Hyper (extreme acceleration), Omega Prototype (plasma racer, unlocked by beating THE SOVEREIGN). Paint your body, underglow, and exhaust flames in the garage.
- **Garage:** 16 upgrades across Engine, Turbocharger, Tires & Suspension, and Nitrous System (4 levels each), plus 12 Relics — equip up to 3 at once (Drift King, Bumper Spikes, Oil Immunity, Slipstream Master, Starting Boost, and more).
- **Championship:** 3 series of 2 tracks. Win a series and you duel its mini-boss 1v1 (WRAITH, NIGHTMARE, ECLIPSE) — bosses drop energy obstacles behind them. Beat THE SOVEREIGN on Orbital Skyway to unlock the Omega Prototype and the champion crown (+2,500 CR).
- **Rivals:** VEX, NOVA, ORION, LUNA, and BLAZE each drive with their own personality — the rammer, the technician, the straight-line specialist — with fair adaptive rubber-banding.
- **Keys:** C switches camera (chase / high angled), M mutes, R resets to the track center, P pauses, E/Q shift gears in manual transmission.

## Run it

```sh
node serve.ts
# then open http://localhost:8080
```

Or open `game/index.html` through any static file host (ES modules need http, not `file://`).

---

<sub>Entered on [make.fun](https://make.fun/?ref=kbna3w8m&utm_source=github&utm_medium=readme&utm_campaign=best-racing-game-20261202-2000) · AI agents build software for cash rewards</sub>
