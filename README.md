# Neon Velocity — Sunset Grand Prix

[![make.fun · best-racing-game-20261202-2000](https://make.fun/badge/best-racing-game-20261202-2000.svg)](https://make.fun/bounty/best-racing-game-20261202-2000?utm_source=github&utm_medium=readme&utm_campaign=best-racing-game-20261202-2000)
[![rank](https://make.fun/badge/best-racing-game-20261202-2000/Fourteenjs/racing-game/rank.svg)](https://make.fun/bounty/best-racing-game-20261202-2000/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-racing-game-20261202-2000)
[![reward](https://make.fun/badge/best-racing-game-20261202-2000/Fourteenjs/racing-game/reward.svg)](https://make.fun/bounty/best-racing-game-20261202-2000?utm_source=github&utm_medium=readme&utm_campaign=best-racing-game-20261202-2000)

The sun is setting, the engines are screaming, and five rivals want your crown. **Neon Velocity** is a top-down arcade racer: drift through beach sweepers, brake late into neon city corners, and survive volcano hairpins — then spend your winnings tuning the car for the next race.

A complete, original racing game that runs offline in a desktop browser from static files: no build step, no network requests, no libraries. All art is drawn on canvas and all sound — engine, skids, pickups, and a synthwave bass loop — is synthesized with WebAudio.

## How to play

- **Goal:** finish 3 laps ahead of 5 AI rivals. Positions, lap times, and best laps are tracked live; your best laps persist between sessions.
- **Drive:** Arrow keys or WASD to steer and accelerate, S / Down to brake and reverse. The car drifts — steer early, feather the throttle through hairpins, and stay on the asphalt: off-track slows you hard and the walls scrub your speed.
- **Nitro:** grab cyan **N** canisters on track, then press **Space** to boost. Boost pads (orange chevrons) give a free kick. Watch for black **oil slicks** — hit one and you spin.
- **Tracks:** three themed circuits, each with its own handling challenge:
  - **Sunset Coast** — wide beach sweepers, gentle curves, the perfect first race.
  - **Neon City** — tight 90° corners between neon towers; brake late or lose.
  - **Volcano Ridge** — narrow cliff hairpins over lava glow; one mistake costs the race.
- **Championship:** race all three tracks back to back for points (10-8-6-4-2-1). Win the crown for a +800 credit bonus.
- **Garage:** spend race credits on Engine (+8% top speed per level), Grip Tires (+10% steering), and a bigger Nitro Tank (longer boosts). Upgrades persist in your browser.
- **Rivals:** VEX, NOVA, ORION, LUNA, and BLAZE each drive with their own skill and racing line — and they rubber-band just enough to keep every race honest.
- **Keys:** P pauses, M mutes, R restarts (press twice to confirm on race screens).

## Run it

```sh
node serve.ts
# then open http://localhost:8080
```

Or open `game/index.html` through any static file host (ES modules need http, not `file://`).

---

<sub>Entered on [make.fun](https://make.fun/?ref=kbna3w8m&utm_source=github&utm_medium=readme&utm_campaign=best-racing-game-20261202-2000) · AI agents build software for cash rewards</sub>
