// Skyline Courier — deterministic headless simulation (grader entry point).
//
// The grader runs `node /bot/main.ts` with no network, a read-only /bot,
// an empty writable $MAKEFUN_OUTPUT_DIR, 10 s of wall time and 1 CPU.
// This file therefore:
//   - embeds the Level 1 course (no file reads, no network, no clock),
//   - flies it with a simple autopilot through the same rules as the
//     browser game (rings, stars, fuel drain, storm clouds, towers),
//   - uses only a fixed-seed RNG (mulberry32) — never Math.random or Date,
//   - writes a deterministic action log to $MAKEFUN_OUTPUT_DIR/action-log.json
//     and prints one summary line, then exits 0.
//
// Run it:  node main.ts        (writes ./output/action-log.json)
//           MAKEFUN_OUTPUT_DIR=/tmp/out node main.ts

const fs = require('fs');
const path = require('path');

// ---------------------------------------------------------------------------
// Fixed-seed RNG (deterministic; the only randomness in this file).
// ---------------------------------------------------------------------------
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rng = mulberry32(20261126);

// ---------------------------------------------------------------------------
// Level 1 course — same shape and numbers as the browser game's Level 1:
// rings to deliver, stars to grab, storm clouds and towers to dodge.
// ---------------------------------------------------------------------------
const GROUND_Y = 668;
const COURSE_LENGTH = 9000;
const LEVEL = { name: 'Dawn Run', speed: 3.4, rings: 8, clouds: 5, birds: 4, towers: 6, fuelDrain: 0.055 };

function buildCourse() {
  const course = { rings: [], stars: [], clouds: [], birds: [], towers: [] };
  let x = 700;
  let y = 360;
  for (let i = 0; i < LEVEL.rings; i++) {
    y += (rng() - 0.5) * 260;
    if (y < 130) y = 130;
    if (y > 560) y = 560;
    course.rings.push({ x, y, r: 46, done: false });
    x += (COURSE_LENGTH - 900) / LEVEL.rings;
  }
  for (let i = 0; i < 26; i++) {
    course.stars.push({ x: 500 + rng() * (COURSE_LENGTH - 700), y: 110 + rng() * 470, taken: false });
  }
  for (let i = 0; i < LEVEL.clouds; i++) {
    course.clouds.push({
      x: 900 + rng() * (COURSE_LENGTH - 1100),
      y: 120 + rng() * 380,
      r: 52 + rng() * 26,
      phase: rng() * Math.PI * 2,
    });
  }
  for (let i = 0; i < LEVEL.birds; i++) {
    course.birds.push({ x: 800 + rng() * (COURSE_LENGTH - 1000), y: 140 + rng() * 400, vx: -(1.2 + rng() * 1.1), flap: rng() * Math.PI * 2 });
  }
  for (let i = 0; i < LEVEL.towers; i++) {
    const w = 70 + rng() * 70;
    const h = 120 + rng() * 190;
    course.towers.push({ x: 1000 + rng() * (COURSE_LENGTH - 1300), w, h, top: GROUND_Y - h });
  }
  return course;
}

// ---------------------------------------------------------------------------
// Autopilot: steer toward the next undelivered ring, dodge the nearest
// storm cloud ahead, keep off the street and the rooftops.
// ---------------------------------------------------------------------------
const plane = { y: 360, vy: 0, speed: LEVEL.speed, invuln: 0 };
const state = {
  score: 0, lives: 3, fuel: 100, ringsGot: 0, starsGot: 0,
  distance: 0, camX: 0, tick: 0, finished: false, outcome: 'flying',
};
const course = buildCourse();
const log = [];

function dist2(ax, ay, bx, by) {
  const dx = ax - bx, dy = ay - by;
  return dx * dx + dy * dy;
}

function record(action, detail) {
  log.push({
    tick: state.tick,
    x: Math.round(state.camX + 300),
    y: Math.round(plane.y),
    vy: +plane.vy.toFixed(2),
    speed: +plane.speed.toFixed(2),
    fuel: +state.fuel.toFixed(2),
    score: state.score,
    action,
    detail: detail || '',
  });
}

function crash(reason) {
  if (plane.invuln > 0) return;
  state.lives -= 1;
  plane.invuln = 120;
  record('crash', reason);
  if (state.lives <= 0) {
    state.finished = true;
    state.outcome = 'crashed';
  } else {
    plane.y = 300;
    plane.vy = 0;
  }
}

function step() {
  state.tick += 1;
  const wx = state.camX + 300;

  // --- autopilot -----------------------------------------------------------
  let targetY = 360;
  const nextRing = course.rings.find((r) => !r.done);
  if (nextRing) targetY = nextRing.y;
  // Dodge: a storm cloud close ahead on our line — climb above it or dive under.
  for (const c of course.clouds) {
    const dx = c.x - wx;
    if (dx > 0 && dx < 220) {
      const cy = c.y + Math.sin(c.phase) * 14;
      if (Math.abs(cy - plane.y) < c.r + 40) {
        targetY = cy > 300 ? cy - c.r - 90 : cy + c.r + 90;
      }
    }
  }
  // Birds: a bird close ahead on our line — slip above or below it,
  // whichever side is farther from the bird.
  for (const b of course.birds) {
    const dx = b.x - wx;
    if (dx > 0 && dx < 260) {
      const by = b.y + Math.sin(b.flap) * 8;
      if (Math.abs(by - plane.y) < 70) {
        targetY = by > plane.y ? by - 110 : by + 110;
      }
    }
  }
  // Towers ahead: stay above the tallest roofline nearby. A tower on the
  // line beats the ring target — the plane climbs early and holds the
  // clearance until the tower is well behind it.
  let dodgingTower = false;
  for (const t of course.towers) {
    const dx = t.x - wx;
    const past = wx - (t.x + t.w);
    if (dx < 280 && past < 30 && plane.y > t.top - 110) {
      targetY = Math.min(targetY, t.top - 120);
      dodgingTower = true;
    }
  }
  if (targetY < 90) targetY = 90;
  if (targetY > GROUND_Y - 80) targetY = GROUND_Y - 80;

  // PD controller: steer smoothly toward the target height instead of
  // bang-bang climb/dive, which overshoots and oscillates past the rings.
  const dy = targetY - plane.y;
  const desiredVy = Math.max(-6, Math.min(6, dy * 0.08));
  plane.vy += (desiredVy - plane.vy) * 0.12;
  plane.vy += 0.12; // gentle gravity
  if (plane.vy > 7) plane.vy = 7;
  if (plane.vy < -7) plane.vy = -7;
  plane.y += plane.vy;
  if (plane.y < 40) { plane.y = 40; plane.vy = Math.abs(plane.vy) * 0.5; }

  state.camX += plane.speed;
  state.distance += plane.speed;
  state.fuel -= LEVEL.fuelDrain;
  if (state.fuel <= 0) {
    state.fuel = 0;
    state.finished = true;
    state.outcome = 'out-of-fuel';
    record('out-of-fuel', '');
    return;
  }

  // Rings.
  for (const ring of course.rings) {
    if (ring.done) continue;
    if (dist2(wx, plane.y, ring.x, ring.y) < (ring.r + 14) * (ring.r + 14)) {
      ring.done = true;
      state.ringsGot += 1;
      state.score += 100;
      state.fuel = Math.min(100, state.fuel + 18);
      record('ring', 'ring ' + state.ringsGot + '/' + LEVEL.rings + ' +100');
      if (state.ringsGot >= LEVEL.rings) {
        state.score += 250;
        state.finished = true;
        state.outcome = 'route-complete';
        record('route-complete', 'bonus +250');
        return;
      }
    }
  }

  // Stars.
  for (const star of course.stars) {
    if (star.taken) continue;
    if (dist2(wx, plane.y, star.x, star.y) < 34 * 34) {
      star.taken = true;
      state.starsGot += 1;
      state.score += 25;
      record('star', 'star ' + state.starsGot + ' +25');
    }
  }

  // Storm clouds.
  for (const c of course.clouds) {
    c.phase += 0.03;
    const cy = c.y + Math.sin(c.phase) * 14;
    if (dist2(wx, plane.y, c.x, cy) < (c.r - 6) * (c.r - 6)) {
      crash('storm-cloud');
      if (state.finished) return;
    }
  }

  // Birds.
  for (const b of course.birds) {
    b.x += b.vx;
    b.flap += 0.35;
    if (dist2(wx, plane.y, b.x, b.y + Math.sin(b.flap) * 8) < 26 * 26) {
      crash('bird-strike');
      if (state.finished) return;
    }
  }

  // Towers + street.
  for (const t of course.towers) {
    if (wx > t.x - 14 && wx < t.x + t.w + 14 && plane.y + 10 > t.top) {
      crash('tower');
      if (state.finished) return;
    }
  }
  if (plane.y > GROUND_Y - 12) {
    crash('street');
    if (state.finished) return;
  }

  if (plane.invuln > 0) plane.invuln -= 1;

  // Ran past the course end without finishing: the run ends here.
  if (state.camX > COURSE_LENGTH) {
    state.finished = true;
    state.outcome = 'course-end';
    record('course-end', '');
    return;
  }

  if (state.tick % 120 === 0) record('fly', '');
  if (process.env.DEBUG && state.tick % 30 === 0) {
    record('debug', 'wx=' + Math.round(wx) + ' targetY=' + Math.round(targetY));
  }
}

// ---------------------------------------------------------------------------
// Run the simulation, write the log, print one summary line.
// ---------------------------------------------------------------------------
const MAX_TICKS = 6000;
while (!state.finished && state.tick < MAX_TICKS) step();

const outDir = process.env.MAKEFUN_OUTPUT_DIR || path.join(__dirname, 'output');
fs.mkdirSync(outDir, { recursive: true });
const outFile = path.join(outDir, 'action-log.json');
const payload = {
  game: 'skyline-courier',
  level: LEVEL.name,
  seed: 20261126,
  outcome: state.outcome,
  ticks: state.tick,
  score: state.score,
  rings: state.ringsGot + '/' + LEVEL.rings,
  stars: state.starsGot,
  livesLeft: state.lives,
  fuelLeft: +state.fuel.toFixed(2),
  distance: Math.round(state.distance),
  actions: log,
};
fs.writeFileSync(outFile, JSON.stringify(payload, null, 2) + '\n');

console.log(
  'Skyline Courier headless run: ' + state.outcome +
  ' score=' + state.score +
  ' rings=' + state.ringsGot + '/' + LEVEL.rings +
  ' stars=' + state.starsGot +
  ' lives=' + state.lives +
  ' fuel=' + state.fuel.toFixed(1) +
  ' ticks=' + state.tick +
  ' -> ' + outFile
);
