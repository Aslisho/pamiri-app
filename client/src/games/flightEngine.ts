// Полёт Барсика (Barsik's flight): a small canvas game engine.
//
// Barsik hangs under a paraglider. Tap to flap upwards, gravity pulls him
// down. Rock walls scroll in from the right, each with three openings that
// carry Shugni words; the HUD shows the meaning to find, and he must fly
// through the opening with the right word. Glowing lanterns are new community
// words: the game pauses and asks the player to check them. Apricots are just
// for fun. Everything is drawn here; React only draws the HUD and overlays.
//
// The engine knows nothing about which word is right: the page asks the
// server after each wall (onGate) and tells the engine the result.

export interface GateWords { words: string[] }
export type Spawn = { kind: "gate"; words: string[]; step: number } | { kind: "lantern"; step: number };

export interface Hooks {
  /** A wall was passed: pick = opening index, or null when Barsik hit the rock */
  onGate(step: number, pick: number | null): void;
  /** A lantern reached Barsik: the game is paused until resume() */
  onLantern(step: number): void;
  /** Which wall is next (its step), for the HUD meaning; null when none left */
  onTarget(step: number | null): void;
  onScore(score: number, apricots: number): void;
  onCrash(): void;
  onFinish(): void;
}

type State = "ready" | "flying" | "paused" | "question" | "over";

interface Wall { x: number; step: number; words: string[]; gaps: number[]; gapH: number; done: boolean; hit: boolean; flash: { i: number; good: boolean; t: number }[] }
interface Lantern { x: number; y: number; step: number; done: boolean }
interface Apricot { x: number; y: number; taken: boolean; bob: number }
interface Particle { x: number; y: number; vx: number; vy: number; life: number; max: number; color: string; size: number }
interface Popup { x: number; y: number; text: string; color: string; life: number }

const GRAVITY = 1200;
const FLAP = -400;
const MAX_FALL = 560;
const WALL_W = 64;
const R = 17; // Barsik's body radius
/** Below the HUD (hearts and the meaning card) */
const PLAY_TOP = 150;

// ── Tiny synth: no audio files needed ─────────────────────────────────
class Sfx {
  ctx: AudioContext | null = null;
  muted = false;
  private ensure() {
    if (this.muted) return null;
    if (!this.ctx) {
      const AC = (window as any).AudioContext || (window as any).webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
    }
    if (this.ctx!.state === "suspended") this.ctx!.resume().catch(() => {});
    return this.ctx;
  }
  private tone(freq: number, dur: number, type: OscillatorType, vol = 0.12, slideTo?: number, delay = 0) {
    const ctx = this.ensure(); if (!ctx) return;
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + dur + 0.02);
  }
  flap() { this.tone(320, 0.09, "triangle", 0.06, 520); }
  right() { this.tone(660, 0.12, "sine", 0.12); this.tone(990, 0.18, "sine", 0.12, undefined, 0.09); }
  wrong() { this.tone(180, 0.28, "sawtooth", 0.07, 90); }
  thud() { this.tone(110, 0.22, "square", 0.08, 50); }
  pling() { this.tone(1320, 0.08, "sine", 0.07, 1760); }
  lantern() { this.tone(520, 0.2, "sine", 0.08, 780); }
  win() { [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.22, "triangle", 0.1, undefined, i * 0.12)); }
}

/** A seamless mountain ridge: sum of sines whose periods divide the pattern length */
function ridge(period: number, seed: number, amp: number): (x: number) => number {
  const waves = [1, 2, 3, 5, 8].map((k, i) => ({ k, a: amp / (i + 1.3), p: Math.sin(seed * (i + 1) * 12.9898) * 6.28 }));
  return (x: number) => waves.reduce((y, w) => y + w.a * Math.sin((x / period) * Math.PI * 2 * w.k + w.p), 0);
}

export class FlightGame {
  private ctx: CanvasRenderingContext2D;
  private w = 0; private h = 0; private dpr = 1;
  private state: State = "ready";
  private raf = 0; private last = 0; private acc = 0; private time = 0;
  private y = 0; private vy = 0; private px = 0;
  private hearts: number;
  private maxHearts: number;
  private invuln = 0; private shake = 0; private flapAnim = 0;
  private speed = 150; private scroll = 0;
  private walls: Wall[] = []; private lanterns: Lantern[] = []; private apricots: Apricot[] = [];
  private particles: Particle[] = []; private popups: Popup[] = [];
  private flakes: { x: number; y: number; s: number; v: number }[] = [];
  private queue: Spawn[]; private nextSpawnX = 0; private finishX: number | null = null;
  private score = 0; private apricotCount = 0; private streak = 0;
  private target: number | null = null;
  private ridges = [ridge(900, 1, 50), ridge(700, 2, 60), ridge(520, 3, 45)];
  readonly sfx = new Sfx();

  constructor(private canvas: HTMLCanvasElement, spawns: Spawn[], private hooks: Hooks, hearts = 3) {
    this.ctx = canvas.getContext("2d")!;
    this.queue = [...spawns];
    this.hearts = hearts; this.maxHearts = hearts;
    this.resize();
    this.y = PLAY_TOP + (this.h - 46 - PLAY_TOP) / 2;
    for (let i = 0; i < 70; i++) this.flakes.push({ x: Math.random() * this.w, y: Math.random() * this.h, s: 0.6 + Math.random() * 1.8, v: 10 + Math.random() * 30 });
    this.nextSpawnX = this.w + 120;
    this.loop = this.loop.bind(this);
    this.raf = requestAnimationFrame(this.loop);
    this.updateTarget();
  }

  // ── Public controls ──
  resize() {
    const r = this.canvas.getBoundingClientRect();
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.w = Math.max(320, r.width); this.h = Math.max(420, r.height);
    this.canvas.width = this.w * this.dpr; this.canvas.height = this.h * this.dpr;
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.px = Math.min(this.w * 0.28, 140);
  }
  flap() {
    if (this.state === "ready") { this.state = "flying"; this.updateTarget(); }
    if (this.state !== "flying") return;
    this.vy = FLAP; this.flapAnim = 1; this.sfx.flap();
    this.burst(this.px - 10, this.y + 18, 4, "rgba(255,255,255,.7)", 60, 2);
  }
  pause() { if (this.state === "flying") this.state = "paused"; }
  unpause() { if (this.state === "paused") { this.state = "flying"; this.last = performance.now(); } }
  get paused() { return this.state === "paused"; }
  /** Continue after a lantern question */
  resume() {
    if (this.state !== "question") return;
    this.state = "flying"; this.invuln = 1.2; this.vy = FLAP * 0.7; this.last = performance.now();
  }
  /** The server said whether the wall's word was right */
  gateResult(step: number, right: boolean, correctIndex: number | null, pick: number | null) {
    const wall = this.walls.find((w) => w.step === step);
    if (right) {
      this.streak++;
      const pts = 100 * Math.min(1 + Math.floor(this.streak / 3), 4);
      this.score += pts; this.sfx.right();
      this.popup(this.px + 30, this.y - 30, this.streak >= 3 ? `+${pts} · серия ×${this.streak}` : `+${pts}`, "#86efac");
      this.burst(this.px, this.y, 22, "#fde68a", 220, 3);
      if (wall && pick !== null) wall.flash.push({ i: pick, good: true, t: 1 });
      // Every 5 right in a row gives a heart back
      if (this.streak % 5 === 0 && this.hearts < this.maxHearts) {
        this.hearts++; this.hooks.onCrash();
        this.popup(this.px, this.y - 54, "+❤️", "#fda4af");
      }
    } else {
      this.streak = 0;
      if (pick !== null) { this.loseHeart(); this.sfx.wrong(); this.popup(this.px + 30, this.y - 30, "Не то слово!", "#fca5a5"); }
      if (wall) {
        if (pick !== null) wall.flash.push({ i: pick, good: false, t: 1.4 });
        if (correctIndex !== null) wall.flash.push({ i: correctIndex, good: true, t: 1.8 });
      }
    }
    this.hooks.onScore(this.score, this.apricotCount);
  }
  get heartsLeft() { return this.hearts; }
  get currentScore() { return this.score; }
  get apricotsTaken() { return this.apricotCount; }
  setMuted(m: boolean) { this.sfx.muted = m; }
  destroy() { cancelAnimationFrame(this.raf); this.state = "over"; this.sfx.ctx?.close().catch(() => {}); }

  // ── Loop ──
  private loop(now: number) {
    this.raf = requestAnimationFrame(this.loop);
    if (!this.last) this.last = now;
    let dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    this.acc += dt;
    const STEP = 1 / 120;
    while (this.acc >= STEP) { this.update(STEP); this.acc -= STEP; }
    this.draw();
  }

  private update(dt: number) {
    this.time += dt;
    // Ambient things move even while waiting
    for (const f of this.flakes) {
      f.x -= (f.v + (this.state === "flying" ? this.speed * 0.15 : 0)) * dt; f.y += f.v * 0.6 * dt;
      if (f.x < -5) f.x = this.w + 5; if (f.y > this.h) f.y = -5;
    }
    this.particles = this.particles.filter((p) => (p.life -= dt) > 0);
    for (const p of this.particles) { p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 400 * dt; }
    this.popups = this.popups.filter((p) => (p.life -= dt) > 0);
    for (const p of this.popups) p.y -= 40 * dt;
    this.shake = Math.max(0, this.shake - dt * 30);
    this.flapAnim = Math.max(0, this.flapAnim - dt * 4);
    for (const w of this.walls) for (const f of w.flash) f.t -= dt;

    if (this.state === "ready") { this.y = PLAY_TOP + (this.h - 46 - PLAY_TOP) / 2 + Math.sin(this.time * 3) * 8; return; }
    if (this.state !== "flying") return;

    this.invuln = Math.max(0, this.invuln - dt);
    // Barsik
    this.vy = Math.min(MAX_FALL, this.vy + GRAVITY * dt);
    this.y += this.vy * dt;
    const top = PLAY_TOP, river = this.h - 46;
    if (this.y < top) { this.y = top; this.vy = Math.max(0, this.vy); }
    if (this.y > river - R) {
      this.y = river - R; this.vy = FLAP * 1.05;
      this.burst(this.px, river, 16, "#93c5fd", 200, 3);
      if (this.invuln <= 0) { this.loseHeart(); this.sfx.thud(); this.popup(this.px, this.y - 30, "Плюх!", "#93c5fd"); }
    }

    // World scrolls
    const dx = this.speed * dt;
    this.scroll += dx;
    this.nextSpawnX -= dx;
    for (const w of this.walls) w.x -= dx;
    for (const l of this.lanterns) l.x -= dx;
    for (const a of this.apricots) { a.x -= dx; a.bob += dt; }
    if (this.finishX !== null) this.finishX -= dx;

    // Spawning: one wall or lantern at a time, apricots between
    if (this.nextSpawnX <= this.w + 60) this.spawnNext();

    // Walls: collisions and passing
    for (const w of this.walls) {
      if (w.done) continue;
      const left = w.x - WALL_W / 2, right = w.x + WALL_W / 2;
      if (this.px + R > left && this.px - R < right && !w.hit && this.invuln <= 0) {
        // A forgiving hitbox: only Barsik's middle has to fit through
        const inGap = w.gaps.some((g) => this.y - R * 0.45 > g - w.gapH / 2 && this.y + R * 0.45 < g + w.gapH / 2);
        if (!inGap) {
          w.hit = true; this.loseHeart(); this.sfx.thud(); this.streak = 0;
          this.vy = -260; this.invuln = 1.1;
          this.burst(this.px + R, this.y, 18, "#78716c", 240, 4);
          this.popup(this.px, this.y - 34, "Камень!", "#fca5a5");
        }
      }
      if (right < this.px - R) {
        w.done = true;
        let pick: number | null = null;
        if (!w.hit) {
          let best = Infinity;
          w.gaps.forEach((g, i) => { const d = Math.abs(this.y - g); if (d < best) { best = d; pick = i; } });
        }
        this.hooks.onGate(w.step, pick);
        this.updateTarget();
      }
    }
    // Lanterns: pause and ask
    for (const l of this.lanterns) {
      if (!l.done && l.x <= this.px + 40) {
        l.done = true; this.state = "question"; this.sfx.lantern();
        this.burst(l.x, l.y, 26, "#fcd34d", 160, 3);
        this.hooks.onLantern(l.step);
        this.updateTarget();
        return;
      }
    }
    // Apricots
    for (const a of this.apricots) {
      if (!a.taken && Math.hypot(a.x - this.px, a.y + Math.sin(a.bob * 3) * 6 - this.y) < R + 12) {
        a.taken = true; this.apricotCount++; this.score += 10; this.sfx.pling();
        this.burst(a.x, a.y, 10, "#fb923c", 140, 2.5);
        this.popup(a.x, a.y - 16, "+10", "#fdba74");
        this.hooks.onScore(this.score, this.apricotCount);
      }
    }
    // Clean up
    this.walls = this.walls.filter((w) => w.x > -WALL_W * 2 || w.flash.some((f) => f.t > 0));
    this.lanterns = this.lanterns.filter((l) => l.x > -40);
    this.apricots = this.apricots.filter((a) => a.x > -20 && !a.taken);

    // The village at the end
    if (this.finishX !== null && this.finishX <= this.px) {
      this.state = "over"; this.sfx.win();
      this.burst(this.px, this.y, 60, "#fde68a", 320, 4);
      this.hooks.onFinish();
    }
  }

  private spawnNext() {
    const next = this.queue.shift();
    if (!next) {
      if (this.finishX === null) this.finishX = this.w + 160;
      this.nextSpawnX = Infinity;
      return;
    }
    const x = this.w + 80;
    if (next.kind === "gate") {
      const playH = this.h - 46 - PLAY_TOP;
      const gapH = Math.min(150, (playH / next.words.length) * 0.62);
      const gaps = next.words.map((_, i) => PLAY_TOP + playH * ((i + 0.5) / next.words.length));
      this.walls.push({ x, step: next.step, words: next.words, gaps, gapH, done: false, hit: false, flash: [] });
      // An apricot or two before the next wall
      const n = Math.random() < 0.6 ? 1 + (Math.random() < 0.4 ? 1 : 0) : 0;
      for (let i = 0; i < n; i++) this.apricots.push({ x: x + 170 + i * 60, y: 110 + Math.random() * (this.h - 260), taken: false, bob: Math.random() * 6 });
      this.speed = Math.min(225, this.speed + 5);
      this.nextSpawnX = x + Math.max(430, this.w * 1.05);
    } else {
      this.lanterns.push({ x, y: PLAY_TOP + (this.h - PLAY_TOP) * 0.35, step: next.step, done: false });
      this.nextSpawnX = x + 300;
    }
  }

  private updateTarget() {
    const next = this.walls.filter((w) => !w.done).sort((a, b) => a.x - b.x)[0];
    let t: number | null = next ? next.step : null;
    if (t === null) {
      const q = this.queue.find((s) => s.kind === "gate");
      t = q ? q.step : null;
    }
    if (t !== this.target) { this.target = t; this.hooks.onTarget(t); }
  }

  private loseHeart() {
    if (this.invuln > 0 && this.hearts > 0) return;
    this.hearts--; this.shake = 12; this.invuln = Math.max(this.invuln, 1.1);
    this.hooks.onCrash();
    if (this.hearts <= 0) {
      this.state = "over";
      setTimeout(() => this.hooks.onFinish(), 700);
    }
  }

  private burst(x: number, y: number, n: number, color: string, speed: number, size: number) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, v = speed * (0.3 + Math.random() * 0.7);
      this.particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 60, life: 0.5 + Math.random() * 0.5, max: 1, color, size: size * (0.5 + Math.random()) });
    }
  }
  private popup(x: number, y: number, text: string, color: string) { this.popups.push({ x, y, text, color, life: 1.1 }); }

  // ── Drawing ──
  private draw() {
    const c = this.ctx, W = this.w, H = this.h;
    c.save();
    if (this.shake > 0) c.translate((Math.random() - 0.5) * this.shake, (Math.random() - 0.5) * this.shake);
    // Sky: dusk that deepens as the run goes on
    const dusk = Math.min(1, this.scroll / 9000);
    const sky = c.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, mix("#2b3a7a", "#0f1433", dusk));
    sky.addColorStop(0.6, mix("#7b5ea7", "#3b2a63", dusk));
    sky.addColorStop(1, mix("#f4a261", "#b45d4c", dusk));
    c.fillStyle = sky; c.fillRect(-20, -20, W + 40, H + 40);
    // Stars come out
    c.fillStyle = `rgba(255,255,255,${0.2 + dusk * 0.6})`;
    for (let i = 0; i < 40; i++) {
      const sx = ((i * 137.5 - this.scroll * 0.02) % W + W) % W, sy = (i * 61.3) % (H * 0.45);
      c.fillRect(sx, sy, 1.5, 1.5);
    }
    // Sun / moon
    c.fillStyle = mix("#ffe8a3", "#e5e7eb", dusk);
    c.beginPath(); c.arc(W * 0.78, H * 0.2 + dusk * 30, 26, 0, Math.PI * 2); c.fill();
    // Mountains (parallax)
    const layers = [
      { f: 0.08, base: H * 0.55, col: mix("#5b5b9a", "#262a52", dusk), snow: true },
      { f: 0.18, base: H * 0.68, col: mix("#41407a", "#1c1f40", dusk), snow: true },
      { f: 0.35, base: H * 0.8, col: mix("#2c2b55", "#12142c", dusk), snow: false },
    ];
    layers.forEach((L, li) => {
      const fn = this.ridges[li], off = this.scroll * L.f;
      c.fillStyle = L.col; c.beginPath(); c.moveTo(0, H);
      for (let x = 0; x <= W + 8; x += 8) c.lineTo(x, L.base + fn(x + off) - (li === 0 ? 60 : 30));
      c.lineTo(W, H); c.closePath(); c.fill();
      if (L.snow) {
        c.fillStyle = "rgba(255,255,255,.55)";
        for (let x = 0; x <= W; x += 8) {
          const y = L.base + fn(x + off) - (li === 0 ? 60 : 30);
          const peak = fn(x + off - 8) > fn(x + off) && fn(x + off + 8) > fn(x + off);
          if (peak && y < L.base - 20) { c.beginPath(); c.moveTo(x - 14, y + 14); c.lineTo(x, y); c.lineTo(x + 14, y + 14); c.closePath(); c.fill(); }
        }
      }
    });
    // River
    const river = H - 46;
    const rg = c.createLinearGradient(0, river, 0, H); rg.addColorStop(0, "#3b82c4"); rg.addColorStop(1, "#1e3a6e");
    c.fillStyle = rg; c.fillRect(0, river, W, 46);
    c.strokeStyle = "rgba(255,255,255,.35)"; c.lineWidth = 2;
    for (let i = 0; i < 8; i++) {
      const x = ((i * 90 - this.scroll * 0.9) % (W + 90) + W + 90) % (W + 90) - 45;
      c.beginPath(); c.moveTo(x, river + 14 + (i % 3) * 8); c.lineTo(x + 26, river + 14 + (i % 3) * 8); c.stroke();
    }

    // Finish: a Pamiri house
    if (this.finishX !== null && this.finishX < W + 100) this.drawHouse(this.finishX + 40, river);

    // Walls
    for (const w of this.walls) this.drawWall(w, river);
    // Lanterns
    for (const l of this.lanterns) if (!l.done) this.drawLantern(l.x, l.y + Math.sin(this.time * 2.5) * 8);
    // Apricots
    for (const a of this.apricots) if (!a.taken) this.drawApricot(a.x, a.y + Math.sin(a.bob * 3) * 6);

    // Barsik
    const blink = this.invuln > 0 && Math.floor(this.time * 12) % 2 === 0;
    if (!blink) this.drawBarsik(this.px, this.y, Math.max(-0.5, Math.min(0.6, this.vy / 900)));

    // Particles, popups, snow
    for (const p of this.particles) { c.globalAlpha = Math.max(0, p.life); c.fillStyle = p.color; c.fillRect(p.x, p.y, p.size, p.size); }
    c.globalAlpha = 1;
    c.font = "900 18px system-ui, sans-serif"; c.textAlign = "center";
    for (const p of this.popups) { c.globalAlpha = Math.min(1, p.life * 1.5); c.fillStyle = "rgba(0,0,0,.4)"; c.fillText(p.text, p.x + 1, p.y + 1); c.fillStyle = p.color; c.fillText(p.text, p.x, p.y); }
    c.globalAlpha = 1;
    c.fillStyle = "rgba(255,255,255,.8)";
    for (const f of this.flakes) { c.beginPath(); c.arc(f.x, f.y, f.s, 0, Math.PI * 2); c.fill(); }

    if (this.state === "ready") {
      c.fillStyle = "rgba(0,0,0,.35)"; roundRect(c, W / 2 - 150, H * 0.62, 300, 54, 18); c.fill();
      c.fillStyle = "#fff"; c.font = "800 18px system-ui, sans-serif"; c.textAlign = "center";
      c.fillText("Нажмите, чтобы взлететь", W / 2, H * 0.62 + 34);
    }
    c.restore();
  }

  private drawWall(w: Wall, river: number) {
    const c = this.ctx, x = w.x - WALL_W / 2;
    // Rock between and around the openings
    const edges = [PLAY_TOP - 30, ...w.gaps.flatMap((g) => [g - w.gapH / 2, g + w.gapH / 2]), river];
    for (let i = 0; i < edges.length; i += 2) {
      const y0 = edges[i], y1 = edges[i + 1];
      if (y1 - y0 < 2) continue;
      const g = c.createLinearGradient(x, 0, x + WALL_W, 0); g.addColorStop(0, "#6b6f80"); g.addColorStop(1, "#3f4252");
      c.fillStyle = g; roundRect(c, x, y0, WALL_W, y1 - y0, 14); c.fill();
      c.fillStyle = "rgba(255,255,255,.08)"; c.fillRect(x + 8, y0 + 6, 8, Math.max(0, y1 - y0 - 12));
      if (i === 0) { c.fillStyle = "#eef2ff"; roundRect(c, x - 2, y0 - 2, WALL_W + 4, 12, 6); c.fill(); }
    }
    // Word signs in the openings
    c.textAlign = "center"; c.textBaseline = "middle";
    w.gaps.forEach((gy, i) => {
      const fl = w.flash.filter((f) => f.i === i && f.t > 0).pop();
      const word = w.words[i];
      c.font = "800 17px system-ui, sans-serif";
      const tw = Math.min(170, c.measureText(word).width + 22);
      const bg = fl ? (fl.good ? "rgba(34,197,94,.95)" : "rgba(239,68,68,.95)") : w.done ? "rgba(15,23,42,.35)" : "rgba(15,23,42,.78)";
      c.fillStyle = bg; roundRect(c, w.x - tw / 2, gy - 16, tw, 32, 12); c.fill();
      c.strokeStyle = "rgba(253,230,138,.8)"; c.lineWidth = w.done ? 0 : 1.5; if (!w.done) c.stroke();
      c.fillStyle = "#fff"; fitText(c, word, w.x, gy + 1, tw - 12);
    });
    c.textBaseline = "alphabetic";
  }

  private drawLantern(x: number, y: number) {
    const c = this.ctx;
    const glow = c.createRadialGradient(x, y, 4, x, y, 48); glow.addColorStop(0, "rgba(253,224,71,.8)"); glow.addColorStop(1, "rgba(253,224,71,0)");
    c.fillStyle = glow; c.beginPath(); c.arc(x, y, 48, 0, Math.PI * 2); c.fill();
    c.fillStyle = "#f59e0b"; roundRect(c, x - 14, y - 18, 28, 36, 10); c.fill();
    c.fillStyle = "#fde68a"; roundRect(c, x - 9, y - 12, 18, 24, 7); c.fill();
    c.fillStyle = "#7c2d12"; c.font = "900 16px system-ui"; c.textAlign = "center"; c.fillText("?", x, y + 6);
    c.strokeStyle = "#fde68a"; c.lineWidth = 2; c.beginPath(); c.moveTo(x, y - 18); c.lineTo(x, y - 30); c.stroke();
  }

  private drawApricot(x: number, y: number) {
    const c = this.ctx;
    const g = c.createRadialGradient(x - 3, y - 3, 2, x, y, 11); g.addColorStop(0, "#fed7aa"); g.addColorStop(1, "#ea7a1f");
    c.fillStyle = g; c.beginPath(); c.arc(x, y, 10, 0, Math.PI * 2); c.fill();
    c.fillStyle = "#4d7c0f"; c.beginPath(); c.ellipse(x + 4, y - 11, 6, 3, -0.5, 0, Math.PI * 2); c.fill();
  }

  private drawHouse(x: number, ground: number) {
    const c = this.ctx;
    c.fillStyle = "#d6c3a5"; c.fillRect(x - 50, ground - 70, 100, 70);
    c.fillStyle = "#8b5e3c"; c.fillRect(x - 58, ground - 82, 116, 14);
    c.fillStyle = "#6b4226"; c.fillRect(x - 12, ground - 40, 24, 40);
    c.fillStyle = "#fde68a"; c.fillRect(x - 38, ground - 56, 16, 14); c.fillRect(x + 22, ground - 56, 16, 14);
    c.fillStyle = "#c2410c"; c.fillRect(x - 2, ground - 120, 4, 40);
    c.fillStyle = "#fbbf24"; c.beginPath(); c.moveTo(x + 2, ground - 120); c.lineTo(x + 30, ground - 112); c.lineTo(x + 2, ground - 104); c.fill();
  }

  /** Barsik the snow leopard under an orange paraglider */
  private drawBarsik(x: number, y: number, rot: number) {
    const c = this.ctx;
    c.save(); c.translate(x, y); c.rotate(rot);
    // Paraglider: canopy pulses when flapping
    const puff = 1 + this.flapAnim * 0.12;
    c.strokeStyle = "rgba(255,255,255,.75)"; c.lineWidth = 1;
    c.beginPath(); c.moveTo(-30 * puff, -46); c.lineTo(-8, -10); c.moveTo(30 * puff, -46); c.lineTo(8, -10); c.moveTo(0, -52); c.lineTo(0, -12); c.stroke();
    c.save(); c.translate(0, -50); c.scale(puff, 1);
    const stripes = ["#f97316", "#dc2626", "#fef3c7", "#dc2626", "#f97316"];
    stripes.forEach((col, i) => {
      c.fillStyle = col; c.beginPath();
      const a0 = Math.PI + (i / stripes.length) * Math.PI, a1 = Math.PI + ((i + 1) / stripes.length) * Math.PI;
      c.moveTo(0, 6); c.ellipse(0, 6, 38, 20, 0, a0, a1); c.closePath(); c.fill();
    });
    c.restore();
    // Tail
    c.strokeStyle = "#e5e7eb"; c.lineWidth = 7; c.lineCap = "round";
    c.beginPath(); c.moveTo(-14, 6); c.quadraticCurveTo(-34, 4 + Math.sin(this.time * 6) * 6, -28, -12); c.stroke();
    c.strokeStyle = "#475569"; c.lineWidth = 7; c.beginPath(); c.moveTo(-29, -9); c.lineTo(-28, -12); c.stroke();
    // Body
    c.fillStyle = "#f1f5f9"; c.beginPath(); c.ellipse(0, 2, R, R * 0.85, 0, 0, Math.PI * 2); c.fill();
    c.fillStyle = "#64748b";
    [[-8, 0], [2, 8], [7, -3], [-3, 10]].forEach(([sx, sy]) => { c.beginPath(); c.arc(sx, sy, 2.2, 0, Math.PI * 2); c.fill(); });
    // Paws
    c.fillStyle = "#e2e8f0"; c.beginPath(); c.arc(-6, 15, 4, 0, Math.PI * 2); c.arc(6, 15, 4, 0, Math.PI * 2); c.fill();
    // Head
    c.fillStyle = "#f8fafc"; c.beginPath(); c.arc(10, -10, 12, 0, Math.PI * 2); c.fill();
    c.beginPath(); c.moveTo(2, -18); c.lineTo(3, -27); c.lineTo(9, -20); c.fill();
    c.beginPath(); c.moveTo(13, -21); c.lineTo(19, -27); c.lineTo(20, -17); c.fill();
    // Toqi cap
    c.fillStyle = "#b91c1c"; roundRect(c, 1, -25, 18, 6, 2); c.fill();
    c.fillStyle = "#fef3c7"; for (let i = 0; i < 4; i++) c.fillRect(3 + i * 4, -23, 2, 2);
    // Face
    c.fillStyle = "#1e293b"; c.beginPath(); c.arc(9, -11, 1.8, 0, Math.PI * 2); c.arc(16, -11, 1.8, 0, Math.PI * 2); c.fill();
    c.fillStyle = "#f472b6"; c.beginPath(); c.arc(13, -6, 1.8, 0, Math.PI * 2); c.fill();
    c.fillStyle = "rgba(244,114,182,.35)"; c.beginPath(); c.arc(5, -6, 2.5, 0, Math.PI * 2); c.arc(19, -6, 2.5, 0, Math.PI * 2); c.fill();
    c.restore();
  }
}

function roundRect(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  r = Math.min(r, w / 2, h / 2);
  c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
}

function fitText(c: CanvasRenderingContext2D, text: string, x: number, y: number, max: number) {
  let size = 17;
  while (size > 10 && c.measureText(text).width > max) { size--; c.font = `800 ${size}px system-ui, sans-serif`; }
  c.fillText(text, x, y);
}

function mix(a: string, b: string, t: number) {
  const pa = [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16)), pb = [1, 3, 5].map((i) => parseInt(b.slice(i, i + 2), 16));
  return `rgb(${pa.map((v, i) => Math.round(v + (pb[i] - v) * t)).join(",")})`;
}
