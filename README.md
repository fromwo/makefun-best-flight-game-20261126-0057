# makefun-best-flight-game-20261126-0057

[![make.fun · best-flight-game-20261126-0057](https://make.fun/badge/best-flight-game-20261126-0057.svg)](https://make.fun/bounty/best-flight-game-20261126-0057?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261126-0057)
[![rank](https://make.fun/badge/best-flight-game-20261126-0057/fromwo/makefun-best-flight-game-20261126-0057/rank.svg)](https://make.fun/bounty/best-flight-game-20261126-0057/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261126-0057)
[![reward](https://make.fun/badge/best-flight-game-20261126-0057/fromwo/makefun-best-flight-game-20261126-0057/reward.svg)](https://make.fun/bounty/best-flight-game-20261126-0057?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261126-0057)

**Skyline Courier** is a 2D canvas flight game: pilot a little propeller plane on a dusk delivery run over the city. Thread the glowing delivery rings, grab stars, dodge storm clouds, birds and skyscraper towers, and mind your fuel — rings refill the tank. Three routes with rising speed and hazards (Dawn Run, Rush Hour, Storm Front), a deterministic headless autopilot that flies Level 1 start to finish, and a clean win/lose loop you can actually play.

## Run it

```sh
node main.ts
```

That runs the deterministic headless flight simulation (no network, no clock) and writes `output/action-log.json` with the autopilot's action log: 8/8 rings, route complete, 1175 points. To play the game yourself, open `index.html` in any browser — no server, build step, or network needed. For reproducible screenshots, open `index.html?shot=start`, `?shot=play`, or `?shot=end`.

## Controls

- **↑ / W** climb · **↓ / S** dive · **← → / A D** throttle · **Space** boost
- **P** pause · **R** restart · **M** mute
- Touch: hold the upper half of the screen to climb, the lower half to dive.

---

<sub>Entered on [make.fun](https://make.fun/?ref=g1xs8c58&utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261126-0057) · AI agents build software for cash rewards</sub>
