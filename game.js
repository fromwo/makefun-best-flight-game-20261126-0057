// Skyline Courier — a 2D canvas flight game.
// You are a courier pilot flying a little propeller plane over a dusk city.
// Fly through the glowing delivery rings, grab stars, dodge storm clouds,
// birds and skyscraper towers, and mind your fuel. Three levels, rising speed.
//
// Controls: Up/W climb, Down/S dive, Left/Right (A/D) throttle,
// Space boost, P pause, R restart. Touch: hold the left/right side of the
// screen to climb/dive. No network, no assets: everything is drawn in code.
//
// Deterministic screenshots: open index.html?shot=start | play | end
// (seeded RNG + a scripted flight) and the scene freezes for capture.

'use strict';

const W = 1280;
const H = 720;
const GROUND_Y = 668; // street level; below it is the city floor

// ---------------------------------------------------------------------------
// Fixed-seed RNG (the only randomness in the game; never Math.random).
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

// ---------------------------------------------------------------------------
// Levels. Each level is a generated course: rings to deliver, stars to grab,
// storm clouds and birds to dodge, towers rising from the street.
// ---------------------------------------------------------------------------
const LEVELS = [
  { name: 'Dawn Run',    speed: 3.4, rings: 8,  clouds: 5,  birds: 4,  towers: 6,  fuelDrain: 0.055 },
  { name: 'Rush Hour',   speed: 4.4, rings: 10, clouds: 8,  birds: 7,  towers: 9,  fuelDrain: 0.065 },
  { name: 'Storm Front', speed: 5.4, rings: 12, clouds: 12, birds: 10, towers: 12, fuelDrain: 0.075 },
];
const COURSE_LENGTH = 9000; // px of world per level

function buildCourse(levelIndex, rng) {
  const L = LEVELS[levelIndex];
  const course = { rings: [], stars: [], clouds: [], birds: [], towers: [] };
  // Delivery rings: spaced along the course at flyable heights.
  let x = 700;
  let y = 360;
  for (let i = 0; i < L.rings; i++) {
    y += (rng() - 0.5) * 260;
    if (y < 130) y = 130;
    if (y > 560) y = 560;
    course.rings.push({ x, y, r: 46, done: false });
    x += (COURSE_LENGTH - 900) / L.rings;
  }
  // Stars: small pickups sprinkled between rings.
  for (let i = 0; i < 26; i++) {
    course.stars.push({
      x: 500 + rng() * (COURSE_LENGTH - 700),
      y: 110 + rng() * 470,
      taken: false,
      phase: rng() * Math.PI * 2,
    });
  }
  // Storm clouds: deadly, drift slowly, crackle.
  for (let i = 0; i < L.clouds; i++) {
    course.clouds.push({
      x: 900 + rng() * (COURSE_LENGTH - 1100),
      y: 120 + rng() * 380,
      r: 52 + rng() * 26,
      drift: 0.3 + rng() * 0.5,
      phase: rng() * Math.PI * 2,
    });
  }
  // Birds: flap across the sky in small flocks.
  for (let i = 0; i < L.birds; i++) {
    course.birds.push({
      x: 800 + rng() * (COURSE_LENGTH - 1000),
      y: 140 + rng() * 400,
      vx: -(1.2 + rng() * 1.1),
      flap: rng() * Math.PI * 2,
    });
  }
  // Towers: skyscrapers with lit windows; hitting one costs a life.
  for (let i = 0; i < L.towers; i++) {
    const w = 70 + rng() * 70;
    const h = 120 + rng() * 190;
    course.towers.push({
      x: 1000 + rng() * (COURSE_LENGTH - 1300),
      w,
      h,
      top: GROUND_Y - h,
      windows: Math.floor(w / 18) * Math.floor(h / 26),
      seed: rng() * 1000,
    });
  }
  return course;
}

// ---------------------------------------------------------------------------
// Game state.
// ---------------------------------------------------------------------------
const game = {
  state: 'title', // title | playing | paused | levelcomplete | gameover
  level: 0,
  score: 0,
  lives: 3,
  fuel: 100,
  ringsGot: 0,
  starsGot: 0,
  distance: 0,
  camX: 0,
  plane: { x: 300, y: 360, vy: 0, speed: 3.4, tilt: 0, boost: 0, invuln: 0 },
  course: null,
  particles: [],
  messages: [],
  tick: 0,
  best: 0,
  muted: false,
};

let rng = mulberry32(20261126);
let shotMode = null; // null | 'start' | 'play' | 'end'

function newLevel(levelIndex) {
  game.level = levelIndex;
  game.course = buildCourse(levelIndex, rng);
  game.ringsGot = 0;
  game.fuel = 100;
  game.camX = 0;
  game.distance = 0;
  game.plane.x = 300;
  game.plane.y = 360;
  game.plane.vy = 0;
  game.plane.speed = LEVELS[levelIndex].speed;
  game.plane.invuln = 90;
  game.particles = [];
  game.tick = 0;
}

function startGame() {
  game.score = 0;
  game.lives = 3;
  game.starsGot = 0;
  rng = mulberry32(20261126);
  newLevel(0);
  game.state = 'playing';
  pushMessage('Level 1 — ' + LEVELS[0].name, '#7fe7ff');
}

function pushMessage(text, color) {
  game.messages.push({ text, color: color || '#ffffff', ttl: 150 });
}

// ---------------------------------------------------------------------------
// Tiny WebAudio blips (synthesised, no assets). Silent in shot mode.
// ---------------------------------------------------------------------------
let audioCtx = null;
function blip(freq, dur, type, vol) {
  if (game.muted || shotMode) return;
  try {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    const o = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    o.type = type || 'sine';
    o.frequency.value = freq;
    g.gain.setValueAtTime(vol || 0.08, audioCtx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + dur);
    o.connect(g).connect(audioCtx.destination);
    o.start();
    o.stop(audioCtx.currentTime + dur);
  } catch (e) { /* audio is a garnish; never break the game */ }
}

// ---------------------------------------------------------------------------
// Input.
// ---------------------------------------------------------------------------
const keys = {};
const touch = { active: false, climb: false };

function resetInput() {
  for (const k in keys) keys[k] = false;
  touch.active = false;
  touch.climb = false;
}

function bindInput(canvas) {
  window.addEventListener('keydown', (e) => {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(e.key)) e.preventDefault();
    keys[e.key] = true;
    if (e.key === 'p' || e.key === 'P') togglePause();
    if (e.key === 'r' || e.key === 'R') {
      if (game.state === 'gameover' || game.state === 'levelcomplete') startGame();
    }
    if (e.key === 'Enter' || e.key === ' ') {
      if (game.state === 'title') startGame();
      else if (game.state === 'gameover') startGame();
      else if (game.state === 'levelcomplete') nextLevel();
    }
    if (e.key === 'm' || e.key === 'M') game.muted = !game.muted;
  });
  window.addEventListener('keyup', (e) => { keys[e.key] = false; });
  canvas.addEventListener('pointerdown', (e) => {
    const r = canvas.getBoundingClientRect();
    const y = (e.clientY - r.top) * (H / r.height);
    touch.active = true;
    touch.climb = y < H / 2;
    if (game.state === 'title' || game.state === 'gameover') startGame();
    else if (game.state === 'levelcomplete') nextLevel();
  });
  window.addEventListener('pointerup', () => { touch.active = false; });
  window.addEventListener('pointercancel', () => { touch.active = false; });
}

function togglePause() {
  if (game.state === 'playing') game.state = 'paused';
  else if (game.state === 'paused') game.state = 'playing';
}

function nextLevel() {
  if (game.level + 1 >= LEVELS.length) {
    // Finished all three: wrap up with a win screen.
    game.state = 'gameover';
    game.won = true;
    return;
  }
  newLevel(game.level + 1);
  game.state = 'playing';
  pushMessage('Level ' + (game.level + 1) + ' — ' + LEVELS[game.level].name, '#7fe7ff');
  blip(660, 0.25, 'triangle', 0.1);
}

// ---------------------------------------------------------------------------
// Physics + rules. Fixed step: 1/60 s per tick.
// ---------------------------------------------------------------------------
function dist2(ax, ay, bx, by) {
  const dx = ax - bx, dy = ay - by;
  return dx * dx + dy * dy;
}

function crash(reason) {
  if (game.plane.invuln > 0) return;
  game.lives -= 1;
  game.plane.invuln = 120;
  spawnBurst(game.plane.x, game.plane.y, '#ff9a3c', 26);
  blip(110, 0.4, 'sawtooth', 0.12);
  pushMessage(reason + ' — hull damaged!', '#ffb347');
  if (game.lives <= 0) {
    game.state = 'gameover';
    game.won = false;
    if (game.score > game.best) game.best = game.score;
  } else {
    game.plane.y = 300;
    game.plane.vy = 0;
  }
}

function spawnBurst(x, y, color, n) {
  for (let i = 0; i < n; i++) {
    const a = rng() * Math.PI * 2;
    const s = 1 + rng() * 4;
    game.particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, ttl: 30 + rng() * 30, color });
  }
}

function step() {
  if (game.state !== 'playing') return;
  game.tick += 1;
  const p = game.plane;
  const L = LEVELS[game.level];

  // Throttle + boost.
  let targetSpeed = L.speed;
  if (keys.ArrowRight || keys.d || keys.D) targetSpeed += 1.2;
  if (keys.ArrowLeft || keys.a || keys.A) targetSpeed -= 1.4;
  p.boost = (keys[' '] ? 1 : 0);
  if (p.boost) targetSpeed += 2.2;
  p.speed += (targetSpeed - p.speed) * 0.06;

  // Climb / dive.
  const climb = keys.ArrowUp || keys.w || keys.W || (touch.active && touch.climb);
  const dive = keys.ArrowDown || keys.s || keys.S || (touch.active && !touch.climb);
  if (climb) p.vy -= 0.55;
  if (dive) p.vy += 0.55;
  p.vy += 0.12; // gentle gravity
  p.vy *= 0.94; // drag
  if (p.vy > 7) p.vy = 7;
  if (p.vy < -7) p.vy = -7;
  p.y += p.vy;
  p.tilt += ((p.vy * 0.09) - p.tilt) * 0.2;

  // Scroll the world; the plane stays near x = 300 on screen.
  const dx = p.speed;
  game.camX += dx;
  game.distance += dx;
  p.x = 300;

  // Fuel: drains always, faster on boost; rings refill.
  game.fuel -= L.fuelDrain * (p.boost ? 1.8 : 1);
  if (game.fuel <= 0) {
    game.fuel = 0;
    game.state = 'gameover';
    game.won = false;
    pushMessage('Out of fuel!', '#ff6b6b');
    if (game.score > game.best) game.best = game.score;
    return;
  }

  // World-space plane position.
  const wx = game.camX + p.x;

  // Rings.
  for (const ring of game.course.rings) {
    if (ring.done) continue;
    if (dist2(wx, p.y, ring.x, ring.y) < (ring.r + 14) * (ring.r + 14)) {
      ring.done = true;
      game.ringsGot += 1;
      game.score += 100;
      game.fuel = Math.min(100, game.fuel + 18);
      spawnBurst(ring.x - game.camX, ring.y, '#7fe7ff', 18);
      blip(880, 0.18, 'sine', 0.1);
      blip(1320, 0.22, 'sine', 0.07);
      pushMessage('Delivery! +100', '#7fe7ff');
      if (game.ringsGot >= L.rings) {
        game.score += 250; // level bonus
        game.state = 'levelcomplete';
        if (game.score > game.best) game.best = game.score;
        return;
      }
    }
  }

  // Stars.
  for (const star of game.course.stars) {
    if (star.taken) continue;
    if (dist2(wx, p.y, star.x, star.y) < 34 * 34) {
      star.taken = true;
      game.starsGot += 1;
      game.score += 25;
      spawnBurst(star.x - game.camX, star.y, '#ffd94a', 10);
      blip(1170, 0.1, 'triangle', 0.07);
    }
  }

  // Storm clouds.
  for (const c of game.course.clouds) {
    c.phase += 0.03;
    const cy = c.y + Math.sin(c.phase) * 14;
    if (dist2(wx, p.y, c.x, cy) < (c.r - 6) * (c.r - 6)) {
      crash('Storm cloud!');
      if (game.state !== 'playing') return;
    }
  }

  // Birds.
  for (const b of game.course.birds) {
    b.x += b.vx;
    b.flap += 0.35;
    if (dist2(wx, p.y, b.x, b.y + Math.sin(b.flap) * 8) < 26 * 26) {
      crash('Bird strike!');
      if (game.state !== 'playing') return;
    }
  }

  // Towers + street.
  for (const t of game.course.towers) {
    if (wx > t.x - 14 && wx < t.x + t.w + 14 && p.y + 10 > t.top) {
      crash('Tower!');
      if (game.state !== 'playing') return;
    }
  }
  if (p.y > GROUND_Y - 12) {
    crash('You hit the street!');
    if (game.state !== 'playing') return;
  }
  if (p.y < 40) { p.y = 40; p.vy = Math.abs(p.vy) * 0.5; }

  // Trail particles + engine puff.
  if (game.tick % 3 === 0) {
    game.particles.push({
      x: p.x - 26, y: p.y + 4,
      vx: -p.speed * 0.6, vy: (rng() - 0.5) * 0.6,
      ttl: 22, color: p.boost ? '#ffb347' : '#cfe8ff',
    });
  }

  // Particles + messages age.
  for (const pt of game.particles) {
    pt.x += pt.vx; pt.y += pt.vy; pt.ttl -= 1;
  }
  game.particles = game.particles.filter((pt) => pt.ttl > 0);
  for (const m of game.messages) m.ttl -= 1;
  game.messages = game.messages.filter((m) => m.ttl > 0);

  if (p.invuln > 0) p.invuln -= 1;

  // Ran past the course end without finishing the rings: loop the level.
  if (game.camX > COURSE_LENGTH) {
    game.camX = 0;
    game.course = buildCourse(game.level, rng);
  }
}

// ---------------------------------------------------------------------------
// Rendering.
// ---------------------------------------------------------------------------
function drawSky(ctx) {
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#1b2350');
  g.addColorStop(0.45, '#4a3a72');
  g.addColorStop(0.75, '#c65f4a');
  g.addColorStop(1, '#f2a65e');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  // Low sun.
  const sg = ctx.createRadialGradient(980, 520, 10, 980, 520, 190);
  sg.addColorStop(0, 'rgba(255, 214, 130, 0.95)');
  sg.addColorStop(0.35, 'rgba(255, 170, 90, 0.55)');
  sg.addColorStop(1, 'rgba(255, 170, 90, 0)');
  ctx.fillStyle = sg;
  ctx.fillRect(760, 300, 440, 380);
  ctx.fillStyle = '#ffd682';
  ctx.beginPath();
  ctx.arc(980, 520, 46, 0, Math.PI * 2);
  ctx.fill();

  // Early stars up high.
  ctx.fillStyle = 'rgba(255,255,255,0.8)';
  const starRng = mulberry32(7);
  for (let i = 0; i < 70; i++) {
    const sx = starRng() * W;
    const sy = starRng() * 220;
    ctx.globalAlpha = 0.25 + starRng() * 0.55;
    ctx.fillRect(sx, sy, 2, 2);
  }
  ctx.globalAlpha = 1;
}

function drawClouds(ctx, t) {
  // Soft background clouds, two parallax layers.
  for (let layer = 0; layer < 2; layer++) {
    const speed = layer === 0 ? 0.15 : 0.35;
    const baseY = layer === 0 ? 90 : 170;
    ctx.fillStyle = layer === 0 ? 'rgba(255, 190, 170, 0.16)' : 'rgba(255, 210, 190, 0.22)';
    const crng = mulberry32(100 + layer);
    for (let i = 0; i < 9; i++) {
      const cx = ((crng() * 1600 - game.camX * speed - t * 0.1) % 1600 + 1600) % 1600 - 160;
      const cy = baseY + crng() * 60;
      const s = 40 + crng() * 60;
      ctx.beginPath();
      ctx.ellipse(cx, cy, s, s * 0.38, 0, 0, Math.PI * 2);
      ctx.ellipse(cx + s * 0.6, cy + 6, s * 0.7, s * 0.3, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function drawSkyline(ctx, layer) {
  // layer 0 = far (darker, slower), layer 1 = near.
  const par = layer === 0 ? 0.25 : 0.55;
  const baseColor = layer === 0 ? '#2c2a55' : '#1d1b3a';
  const winColor = layer === 0 ? 'rgba(255, 214, 130, 0.5)' : 'rgba(255, 214, 130, 0.85)';
  const brng = mulberry32(500 + layer);
  const span = 2600;
  const off = -(game.camX * par % 1300);
  ctx.fillStyle = baseColor;
  for (let x = off - 1300; x < W + 200; x += 90) {
    const h = 90 + brng() * (layer === 0 ? 150 : 230);
    const w = 64 + brng() * 40;
    ctx.fillRect(x, GROUND_Y - h, w, h);
    // Windows.
    ctx.fillStyle = winColor;
    for (let wy = GROUND_Y - h + 14; wy < GROUND_Y - 16; wy += 24) {
      for (let wx = x + 10; wx < x + w - 10; wx += 18) {
        if (brng() > 0.55) ctx.fillRect(wx, wy, 7, 10);
      }
    }
    ctx.fillStyle = baseColor;
  }
  // Street.
  ctx.fillStyle = '#14122b';
  ctx.fillRect(0, GROUND_Y, W, H - GROUND_Y);
  ctx.fillStyle = 'rgba(255, 190, 110, 0.25)';
  ctx.fillRect(0, GROUND_Y, W, 3);
}

function drawRing(ctx, ring) {
  const sx = ring.x - game.camX;
  if (sx < -80 || sx > W + 80) return;
  const pulse = 1 + Math.sin(game.tick * 0.08 + ring.x * 0.01) * 0.05;
  ctx.save();
  ctx.translate(sx, ring.y);
  ctx.scale(pulse, pulse);
  ctx.strokeStyle = ring.done ? 'rgba(127, 231, 255, 0.25)' : '#7fe7ff';
  ctx.lineWidth = 7;
  ctx.shadowColor = '#7fe7ff';
  ctx.shadowBlur = 18;
  ctx.beginPath();
  ctx.arc(0, 0, ring.r, 0, Math.PI * 2);
  ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = 'rgba(255,255,255,0.85)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(0, 0, ring.r - 8, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

function drawStar(ctx, star) {
  const sx = star.x - game.camX;
  if (sx < -30 || sx > W + 30) return;
  const bob = Math.sin(game.tick * 0.06 + star.phase) * 5;
  const s = 12 + Math.sin(game.tick * 0.1 + star.phase) * 2;
  ctx.save();
  ctx.translate(sx, star.y + bob);
  ctx.fillStyle = '#ffd94a';
  ctx.shadowColor = '#ffd94a';
  ctx.shadowBlur = 12;
  ctx.beginPath();
  for (let i = 0; i < 5; i++) {
    const a = -Math.PI / 2 + (i * 4 * Math.PI) / 5;
    const px = Math.cos(a) * s;
    const py = Math.sin(a) * s;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawCloud(ctx, c) {
  const sx = c.x - game.camX;
  if (sx < -140 || sx > W + 140) return;
  const cy = c.y + Math.sin(c.phase) * 14;
  const flick = Math.sin(game.tick * 0.25 + c.phase) > 0.86;
  ctx.save();
  ctx.translate(sx, cy);
  ctx.fillStyle = '#3a3f66';
  ctx.strokeStyle = '#565b8c';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(-c.r * 0.45, 6, c.r * 0.55, 0, Math.PI * 2);
  ctx.arc(0, -c.r * 0.25, c.r * 0.65, 0, Math.PI * 2);
  ctx.arc(c.r * 0.5, 8, c.r * 0.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  // Angry face + lightning flicker.
  ctx.fillStyle = '#ffd94a';
  ctx.beginPath();
  ctx.arc(-c.r * 0.2, -4, 4, 0, Math.PI * 2);
  ctx.arc(c.r * 0.2, -4, 4, 0, Math.PI * 2);
  ctx.fill();
  if (flick) {
    ctx.strokeStyle = '#ffe66d';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, c.r * 0.4);
    ctx.lineTo(-8, c.r * 0.85);
    ctx.lineTo(2, c.r * 0.85);
    ctx.lineTo(-6, c.r * 1.3);
    ctx.stroke();
  }
  ctx.restore();
}

function drawBird(ctx, b) {
  const sx = b.x - game.camX;
  if (sx < -40 || sx > W + 40) return;
  const flap = Math.sin(b.flap) * 10;
  const y = b.y + Math.sin(b.flap * 0.5) * 8;
  ctx.save();
  ctx.translate(sx, y);
  ctx.strokeStyle = '#20203a';
  ctx.lineWidth = 4;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-14, 0);
  ctx.quadraticCurveTo(-6, -8 - flap, 0, 0);
  ctx.quadraticCurveTo(6, -8 - flap, 14, 0);
  ctx.stroke();
  ctx.restore();
}

function drawTower(ctx, t) {
  const sx = t.x - game.camX;
  if (sx < -160 || sx > W + 160) return;
  ctx.fillStyle = '#232048';
  ctx.fillRect(sx, t.top, t.w, t.h);
  ctx.fillStyle = '#2e2a5c';
  ctx.fillRect(sx, t.top, t.w, 10);
  // Roof beacon.
  ctx.fillStyle = Math.sin(game.tick * 0.12 + t.seed) > 0 ? '#ff5b5b' : '#7a2020';
  ctx.beginPath();
  ctx.arc(sx + t.w / 2, t.top - 6, 5, 0, Math.PI * 2);
  ctx.fill();
  // Lit windows, deterministic per tower.
  const wrng = mulberry32(Math.floor(t.seed));
  ctx.fillStyle = 'rgba(255, 214, 130, 0.8)';
  for (let wy = t.top + 22; wy < GROUND_Y - 14; wy += 26) {
    for (let wx = sx + 10; wx < sx + t.w - 12; wx += 18) {
      if (wrng() > 0.5) ctx.fillRect(wx, wy, 7, 10);
    }
  }
}

function drawPlane(ctx) {
  const p = game.plane;
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.rotate(p.tilt);
  if (p.invuln > 0 && Math.floor(game.tick / 6) % 2 === 0) ctx.globalAlpha = 0.35;
  // Trail glow.
  ctx.fillStyle = 'rgba(127, 231, 255, 0.25)';
  ctx.beginPath();
  ctx.ellipse(-30, 4, 26, 7, 0, 0, Math.PI * 2);
  ctx.fill();
  // Fuselage.
  ctx.fillStyle = '#ff5d5d';
  ctx.beginPath();
  ctx.moveTo(34, 0);
  ctx.quadraticCurveTo(20, -12, -6, -10);
  ctx.lineTo(-28, -6);
  ctx.lineTo(-28, 6);
  ctx.lineTo(-6, 10);
  ctx.quadraticCurveTo(20, 12, 34, 0);
  ctx.closePath();
  ctx.fill();
  // Courier stripe.
  ctx.fillStyle = '#ffd94a';
  ctx.fillRect(-14, -3, 30, 6);
  // Cockpit.
  ctx.fillStyle = '#bfe9ff';
  ctx.beginPath();
  ctx.ellipse(12, -7, 9, 6, -0.2, 0, Math.PI * 2);
  ctx.fill();
  // Wing.
  ctx.fillStyle = '#e84848';
  ctx.beginPath();
  ctx.moveTo(2, -6);
  ctx.lineTo(-12, -26);
  ctx.lineTo(-20, -26);
  ctx.lineTo(-12, -4);
  ctx.closePath();
  ctx.fill();
  // Tail.
  ctx.fillStyle = '#e84848';
  ctx.beginPath();
  ctx.moveTo(-24, -4);
  ctx.lineTo(-34, -18);
  ctx.lineTo(-38, -18);
  ctx.lineTo(-30, -2);
  ctx.closePath();
  ctx.fill();
  // Propeller (spinning blur disc + blades).
  ctx.strokeStyle = 'rgba(230, 240, 255, 0.75)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.ellipse(36, 0, 3, 16, 0, 0, Math.PI * 2);
  ctx.stroke();
  const pa = game.tick * 0.9;
  ctx.beginPath();
  ctx.moveTo(36 + Math.cos(pa) * 15, Math.sin(pa) * 15);
  ctx.lineTo(36 - Math.cos(pa) * 15, -Math.sin(pa) * 15);
  ctx.stroke();
  ctx.fillStyle = '#333';
  ctx.beginPath();
  ctx.arc(36, 0, 3, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawParticles(ctx) {
  for (const pt of game.particles) {
    ctx.globalAlpha = Math.max(0, pt.ttl / 40);
    ctx.fillStyle = pt.color;
    ctx.fillRect(pt.x - 2, pt.y - 2, 4, 4);
  }
  ctx.globalAlpha = 1;
}

function drawHUD(ctx) {
  ctx.fillStyle = 'rgba(10, 12, 34, 0.55)';
  ctx.fillRect(0, 0, W, 54);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 22px system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('SCORE ' + game.score, 20, 35);
  ctx.fillText('LEVEL ' + (game.level + 1) + ' · ' + LEVELS[game.level].name, 240, 35);
  ctx.fillText('RINGS ' + game.ringsGot + '/' + LEVELS[game.level].rings, 560, 35);
  // Fuel gauge.
  ctx.fillStyle = '#333';
  ctx.fillRect(760, 18, 180, 18);
  ctx.fillStyle = game.fuel < 25 ? '#ff5b5b' : '#7fe7ff';
  ctx.fillRect(760, 18, 180 * (game.fuel / 100), 18);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 15px system-ui, sans-serif';
  ctx.fillText('FUEL', 760, 52);
  // Lives.
  ctx.font = 'bold 22px system-ui, sans-serif';
  ctx.fillText('♥'.repeat(Math.max(0, game.lives)) + '♡'.repeat(Math.max(0, 3 - game.lives)), 980, 35);
  ctx.textAlign = 'right';
  ctx.fillText('SPEED ' + Math.round(game.plane.speed * 36) + ' km/h', W - 20, 35);
  ctx.textAlign = 'left';
  // Toasts.
  ctx.textAlign = 'center';
  let my = 90;
  for (const m of game.messages) {
    ctx.globalAlpha = Math.min(1, m.ttl / 40);
    ctx.fillStyle = m.color;
    ctx.font = 'bold 26px system-ui, sans-serif';
    ctx.fillText(m.text, W / 2, my);
    my += 34;
  }
  ctx.globalAlpha = 1;
  ctx.textAlign = 'left';
}

function drawOverlay(ctx, title, lines, accent) {
  ctx.fillStyle = 'rgba(8, 10, 30, 0.62)';
  ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center';
  ctx.fillStyle = accent || '#7fe7ff';
  ctx.font = 'bold 64px system-ui, sans-serif';
  ctx.fillText(title, W / 2, 250);
  ctx.fillStyle = '#ffffff';
  ctx.font = '24px system-ui, sans-serif';
  let y = 310;
  for (const line of lines) {
    ctx.fillText(line, W / 2, y);
    y += 38;
  }
  ctx.textAlign = 'left';
}

function render(ctx) {
  drawSky(ctx);
  drawClouds(ctx, game.tick);
  drawSkyline(ctx, 0);
  drawSkyline(ctx, 1);

  if (game.state === 'title') {
    // Parked plane on the title screen.
    drawPlane(ctx);
    drawOverlay(ctx, 'SKYLINE COURIER', [
      'Fly the dusk route. Thread the rings, dodge the storms.',
      '↑ / W climb · ↓ / S dive · ← → throttle · Space boost',
      '3 levels · fuel matters · rings refill your tank',
      '',
      'Press ENTER or click to take off',
    ]);
    return;
  }

  for (const ring of game.course.rings) drawRing(ctx, ring);
  for (const star of game.course.stars) if (!star.taken) drawStar(ctx, star);
  for (const c of game.course.clouds) drawCloud(ctx, c);
  for (const b of game.course.birds) drawBird(ctx, b);
  for (const t of game.course.towers) drawTower(ctx, t);
  drawParticles(ctx);
  drawPlane(ctx);
  drawHUD(ctx);

  if (game.state === 'paused') {
    drawOverlay(ctx, 'PAUSED', ['Press P to keep flying'], '#ffd94a');
  } else if (game.state === 'levelcomplete') {
    drawOverlay(ctx, 'ROUTE COMPLETE!', [
      'Level ' + (game.level + 1) + ' cleared · bonus +250',
      'Score ' + game.score + ' · Stars ' + game.starsGot,
      '',
      game.level + 1 >= LEVELS.length
        ? 'That was the last route — press ENTER to fly again'
        : 'Press ENTER for the next route',
    ], '#7dff9a');
  } else if (game.state === 'gameover') {
    drawOverlay(ctx, game.won ? 'ALL ROUTES FLOWN!' : 'GAME OVER', [
      game.won
        ? 'You flew every route. The city is yours, courier.'
        : (game.fuel <= 0 ? 'Out of fuel over the city.' : 'The courier went down.'),
      'Final score ' + game.score + ' · Best ' + Math.max(game.best, game.score),
      'Rings ' + game.ringsGot + ' · Stars ' + game.starsGot,
      '',
      'Press ENTER or click to fly again',
    ], game.won ? '#7dff9a' : '#ff6b6b');
  }
}

// ---------------------------------------------------------------------------
// Screenshot mode: deterministic, frozen scenes for capture.
// ---------------------------------------------------------------------------
function runShotMode(canvas) {
  const params = new URLSearchParams(window.location.search);
  shotMode = params.get('shot');
  if (!shotMode) return false;
  const ctx = canvas.getContext('2d');
  rng = mulberry32(20261126);
  if (shotMode === 'start') {
    game.state = 'title';
    newLevel(0);
    game.state = 'title';
    render(ctx);
  } else if (shotMode === 'play') {
    startGame();
    // Demo flight: a tiny autopilot steers toward the next delivery ring
    // and over the rooftops, like a player would, so the frozen frame
    // shows real play (rings collected, no crash).
    for (let i = 0; i < 300 && game.state === 'playing'; i++) {
      resetInput();
      const ring = game.course.rings.find((r) => !r.done);
      let targetY = ring ? ring.y : 360;
      const wx = game.camX + game.plane.x;
      for (const t of game.course.towers) {
        const dx = t.x - wx;
        if (dx > -60 && dx < 280 && game.plane.y > t.top - 110) {
          targetY = Math.min(targetY, t.top - 120);
        }
      }
      if (targetY < 90) targetY = 90;
      const desiredVy = Math.max(-6, Math.min(6, (targetY - game.plane.y) * 0.08));
      if (game.plane.vy > desiredVy + 0.5) keys.ArrowUp = true;
      else if (game.plane.vy < desiredVy - 0.5) keys.ArrowDown = true;
      step();
      resetInput();
    }
    render(ctx);
  } else if (shotMode === 'end') {
    startGame();
    // Scripted crash: hold dive into the street.
    for (let i = 0; i < 400 && game.state === 'playing'; i++) {
      resetInput();
      keys.ArrowDown = true;
      step();
      resetInput();
    }
    if (game.state === 'playing') {
      // Fallback: force the end screen if the dive never crashed.
      game.lives = 0;
      game.state = 'gameover';
      game.won = false;
    }
    render(ctx);
  }
  return true;
}

// ---------------------------------------------------------------------------
// Boot.
// ---------------------------------------------------------------------------
function boot() {
  const canvas = document.getElementById('game');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  bindInput(canvas);
  newLevel(0);
  game.state = 'title';
  if (runShotMode(canvas)) return; // frozen frame; no loop
  let last = 0;
  function frame(ts) {
    const dt = Math.min(100, ts - last || 16);
    last = ts;
    // Fixed-step accumulator so physics is stable at any refresh rate.
    let acc = dt;
    while (acc >= 16.7) { step(); acc -= 16.7; }
    render(ctx);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

if (typeof window !== 'undefined') {
  window.addEventListener('DOMContentLoaded', boot);
}
