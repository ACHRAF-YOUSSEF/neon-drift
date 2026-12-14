import {
  LANE_COUNT,
  LANE_WIDTH,
  LOGICAL_HEIGHT,
  LOGICAL_WIDTH,
  MAX_PARTICLES,
  PLAYER_WIDTH,
  ROAD_MARGIN,
  rand,
  randInt,
} from './config';
import type { Collectible } from './Collectible';
import type { Obstacle } from './Obstacle';
import type { Player } from './Player';

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
}

const DOT_COLORS: Record<string, string> = {
  cyan: '#00e5ff',
  magenta: '#ff2d78',
  orange: '#ff9f1c',
  purple: '#b44dff',
  white: '#ffffff',
};

function makeRadialSprite(
  size: number,
  stops: ReadonlyArray<readonly [number, string]>,
): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  for (const [offset, color] of stops) grad.addColorStop(offset, color);
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  return c;
}

function roundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.arcTo(x + w, y, x + w, y + rad, rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.arcTo(x + w, y + h, x + w - rad, y + h, rad);
  ctx.lineTo(x + rad, y + h);
  ctx.arcTo(x, y + h, x, y + h - rad, rad);
  ctx.lineTo(x, y + rad);
  ctx.arcTo(x, y, x + rad, y, rad);
  ctx.closePath();
}

function playerBodyPath(ctx: CanvasRenderingContext2D): void {
  ctx.moveTo(0, -40);
  ctx.lineTo(9, -28);
  ctx.lineTo(18, -10);
  ctx.lineTo(23, 12);
  ctx.lineTo(21, 32);
  ctx.lineTo(13, 40);
  ctx.lineTo(-13, 40);
  ctx.lineTo(-21, 32);
  ctx.lineTo(-23, 12);
  ctx.lineTo(-18, -10);
  ctx.lineTo(-9, -28);
  ctx.closePath();
}

/**
 * Draws the whole scene. Game logic never touches this class directly except
 * through these draw/effect calls, keeping logic and rendering separate.
 */
export class Renderer {
  private readonly ctx: CanvasRenderingContext2D;
  private scaleX = 1;
  private scaleY = 1;
  private time = 0;

  private readonly particles: Particle[] = [];
  private pCount = 0;

  private shakeTime = 0;
  private shakeDur = 1;
  private shakePower = 0;
  private trailAcc = 0;

  private readonly orbSprite: HTMLCanvasElement;
  private readonly playerGlow: HTMLCanvasElement;
  private readonly skyGlow: HTMLCanvasElement;
  private readonly tailLight: HTMLCanvasElement;
  private readonly dotSprites = new Map<string, HTMLCanvasElement>();
  private readonly glowSprites = new Map<string, HTMLCanvasElement>();

  private bgGradient: CanvasGradient | null = null;
  private roadGradient: CanvasGradient | null = null;

  constructor(canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('Canvas 2D context unavailable');
    this.ctx = ctx;

    this.orbSprite = makeRadialSprite(96, [
      [0, 'rgba(255,255,255,1)'],
      [0.22, 'rgba(160,255,252,0.95)'],
      [0.42, 'rgba(0,229,255,0.5)'],
      [0.62, 'rgba(0,229,255,0.14)'],
      [1, 'rgba(0,229,255,0)'],
    ]);
    this.playerGlow = makeRadialSprite(128, [
      [0, 'rgba(0,229,255,0.55)'],
      [0.5, 'rgba(0,229,255,0.18)'],
      [1, 'rgba(0,229,255,0)'],
    ]);
    this.skyGlow = makeRadialSprite(256, [
      [0, 'rgba(180,77,255,0.5)'],
      [0.5, 'rgba(255,45,120,0.16)'],
      [1, 'rgba(255,45,120,0)'],
    ]);
    this.tailLight = makeRadialSprite(32, [
      [0, 'rgba(255,255,255,0.95)'],
      [0.35, 'rgba(255,45,85,0.85)'],
      [1, 'rgba(255,45,85,0)'],
    ]);

    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.particles.push({ x: 0, y: 0, vx: 0, vy: 0, life: 0, maxLife: 1, size: 0, color: 'white' });
    }
  }

  /** Called on resize; everything is drawn in logical coordinates. */
  setViewport(width: number, height: number): void {
    this.scaleX = width / LOGICAL_WIDTH;
    this.scaleY = height / LOGICAL_HEIGHT;

    const { ctx } = this;
    this.bgGradient = ctx.createLinearGradient(0, 0, 0, LOGICAL_HEIGHT);
    this.bgGradient.addColorStop(0, '#0e0622');
    this.bgGradient.addColorStop(0.55, '#080414');
    this.bgGradient.addColorStop(1, '#05030e');

    this.roadGradient = ctx.createLinearGradient(0, 0, 0, LOGICAL_HEIGHT);
    this.roadGradient.addColorStop(0, '#170b2c');
    this.roadGradient.addColorStop(1, '#0d0619');
  }

  beginFrame(dt: number): void {
    this.time += dt;
    const { ctx } = this;
    ctx.setTransform(this.scaleX, 0, 0, this.scaleY, 0, 0);

    if (this.shakeTime > 0) {
      this.shakeTime -= dt;
      const k = Math.max(0, this.shakeTime / this.shakeDur) * this.shakePower;
      ctx.translate(rand(-k, k), rand(-k, k));
    }
  }

  // ---------------------------------------------------------------- background

  drawBackground(): void {
    const { ctx } = this;
    ctx.fillStyle = this.bgGradient ?? '#05030e';
    ctx.fillRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);

    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.4;
    ctx.drawImage(this.skyGlow, LOGICAL_WIDTH / 2 - 210, -150, 420, 300);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  drawRoad(scroll: number): void {
    const { ctx } = this;
    const W = LOGICAL_WIDTH;
    const H = LOGICAL_HEIGHT;
    const M = ROAD_MARGIN;

    // Side grid: horizontal lines scrolling with the road.
    ctx.strokeStyle = 'rgba(0,229,255,0.10)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    const period = 80;
    const yOff = -(scroll % period);
    for (let y = yOff - period; y < H + period; y += period) {
      ctx.moveTo(0, y);
      ctx.lineTo(M - 8, y);
      ctx.moveTo(W - M + 8, y);
      ctx.lineTo(W, y);
    }
    ctx.stroke();

    // Side grid: static vertical lines.
    ctx.strokeStyle = 'rgba(180,77,255,0.08)';
    ctx.beginPath();
    for (let x = 15; x < M - 8; x += 30) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, H);
      ctx.moveTo(W - x, 0);
      ctx.lineTo(W - x, H);
    }
    ctx.stroke();

    // Road surface.
    ctx.fillStyle = this.roadGradient ?? '#0d0619';
    ctx.fillRect(M, 0, W - 2 * M, H);

    // Glowing road edges.
    ctx.save();
    ctx.shadowColor = '#00e5ff';
    ctx.shadowBlur = 14;
    ctx.strokeStyle = 'rgba(0,229,255,0.9)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(M, 0);
    ctx.lineTo(M, H);
    ctx.moveTo(W - M, 0);
    ctx.lineTo(W - M, H);
    ctx.stroke();
    ctx.restore();

    ctx.strokeStyle = 'rgba(255,45,120,0.35)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(M - 7, 0);
    ctx.lineTo(M - 7, H);
    ctx.moveTo(W - M + 7, 0);
    ctx.lineTo(W - M + 7, H);
    ctx.stroke();

    // Lane dashes (glow halo + bright core, no shadowBlur for performance).
    const cycle = 80;
    const dashLen = 46;
    const dy = -(scroll % cycle);
    for (let i = 1; i < LANE_COUNT; i++) {
      const x = M + i * LANE_WIDTH;
      ctx.fillStyle = 'rgba(0,229,255,0.14)';
      for (let y = dy - cycle; y < H; y += cycle) {
        ctx.fillRect(x - 4, y, 8, dashLen);
      }
      ctx.fillStyle = 'rgba(160,255,252,0.6)';
      for (let y = dy - cycle; y < H; y += cycle) {
        ctx.fillRect(x - 1.75, y, 3.5, dashLen);
      }
    }
  }

  // ---------------------------------------------------------------- entities

  drawOrb(c: Collectible): void {
    const { ctx } = this;
    const s = 56 + Math.sin(c.phase) * 8;
    ctx.globalCompositeOperation = 'lighter';
    ctx.drawImage(this.orbSprite, c.x - s / 2, c.y - s / 2, s, s);
    ctx.globalCompositeOperation = 'source-over';
  }

  private glowSprite(color: string): HTMLCanvasElement {
    let sprite = this.glowSprites.get(color);
    if (!sprite) {
      sprite = makeRadialSprite(64, [
        [0, color],
        [0.55, `${color}55`],
        [1, `${color}00`],
      ]);
      this.glowSprites.set(color, sprite);
    }
    return sprite;
  }

  drawObstacle(o: Obstacle): void {
    const { ctx } = this;
    const w = o.width;
    const h = o.height;

    ctx.save();
    ctx.translate(o.x, o.y);

    // Neon underglow.
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.4;
    ctx.drawImage(this.glowSprite(o.color), -w * 1.1, h * 0.1, w * 2.2, h * 1.15);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';

    // Body.
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, o.color);
    grad.addColorStop(0.55, '#1a1030');
    grad.addColorStop(1, '#0d0820');
    ctx.fillStyle = grad;
    ctx.beginPath();
    roundedRect(ctx, -w / 2, 0, w, h, 9);
    ctx.fill();
    ctx.strokeStyle = `${o.color}88`;
    ctx.lineWidth = 1.4;
    ctx.stroke();

    // Windshield / cargo detail.
    if (o.kind === 'truck') {
      ctx.fillStyle = 'rgba(8,6,20,0.8)';
      ctx.fillRect(-w / 2 + 6, h * 0.34, w - 12, 3);
      ctx.fillRect(-w / 2 + 6, h * 0.55, w - 12, 3);
      ctx.fillRect(-w / 2 + 6, h * 0.76, w - 12, 3);
      ctx.fillStyle = 'rgba(10,8,24,0.85)';
      ctx.beginPath();
      roundedRect(ctx, -w / 2 + 7, h * 0.08, w - 14, h * 0.18, 5);
      ctx.fill();
    } else if (o.kind === 'car') {
      ctx.fillStyle = 'rgba(10,8,24,0.85)';
      ctx.beginPath();
      roundedRect(ctx, -w / 2 + 7, h * 0.2, w - 14, h * 0.24, 5);
      ctx.fill();
    } else {
      // Bike: single centre stripe.
      ctx.fillStyle = 'rgba(255,255,255,0.16)';
      ctx.fillRect(-1.5, 6, 3, h - 12);
    }

    // Side accents.
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.fillRect(-w / 2 + 2.5, 8, 2, h - 16);
    ctx.fillRect(w / 2 - 4.5, 8, 2, h - 16);

    // Tail lights (vehicles face away from the camera).
    ctx.globalCompositeOperation = 'lighter';
    ctx.drawImage(this.tailLight, -w / 2 + 1, h - 15, 14, 14);
    ctx.drawImage(this.tailLight, w / 2 - 15, h - 15, 14, 14);
    ctx.globalCompositeOperation = 'source-over';

    ctx.restore();
  }

  drawPlayer(p: Player, boosting: boolean, worldSpeed: number): void {
    const { ctx } = this;
    ctx.save();
    ctx.translate(p.x, p.y + p.height / 2 + p.bob);
    ctx.rotate(p.tilt);

    // Underglow.
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.55;
    ctx.drawImage(this.playerGlow, -62, -34, 124, 116);
    ctx.globalAlpha = 1;

    // Engine flame.
    const flicker = Math.sin(this.time * 42) * 4;
    const flameLen = (boosting ? 34 : 15) + flicker + worldSpeed * 0.008;
    const flame = ctx.createLinearGradient(0, 36, 0, 38 + flameLen);
    flame.addColorStop(0, boosting ? 'rgba(190,255,255,0.95)' : 'rgba(0,229,255,0.8)');
    flame.addColorStop(0.5, 'rgba(120,80,255,0.5)');
    flame.addColorStop(1, 'rgba(255,45,120,0)');
    ctx.fillStyle = flame;
    ctx.beginPath();
    ctx.moveTo(-7, 34);
    ctx.lineTo(7, 34);
    ctx.lineTo(0, 38 + flameLen);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-3, 34);
    ctx.lineTo(3, 34);
    ctx.lineTo(0, 38 + flameLen * 0.55);
    ctx.closePath();
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.fill();

    ctx.globalCompositeOperation = 'source-over';

    // Body.
    const body = ctx.createLinearGradient(0, -40, 0, 40);
    body.addColorStop(0, '#19c8e8');
    body.addColorStop(0.5, '#0b3550');
    body.addColorStop(1, '#081c33');
    ctx.fillStyle = body;
    ctx.beginPath();
    playerBodyPath(ctx);
    ctx.fill();
    ctx.strokeStyle = 'rgba(150,255,255,0.9)';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // Cockpit.
    ctx.fillStyle = 'rgba(8,10,28,0.92)';
    ctx.beginPath();
    roundedRect(ctx, -8, -18, 16, 22, 6);
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,229,255,0.5)';
    ctx.lineWidth = 1;
    ctx.stroke();

    // Magenta side accents.
    ctx.fillStyle = '#ff2d78';
    ctx.fillRect(-PLAYER_WIDTH / 2 + 3, -6, 3, 26);
    ctx.fillRect(PLAYER_WIDTH / 2 - 6, -6, 3, 26);

    // Headlights.
    ctx.globalCompositeOperation = 'lighter';
    ctx.drawImage(this.dotSprite('white'), -11, -41, 8, 8);
    ctx.drawImage(this.dotSprite('white'), 3, -41, 8, 8);
    ctx.globalCompositeOperation = 'source-over';

    ctx.restore();
  }

  // ---------------------------------------------------------------- particles

  private dotSprite(color: string): HTMLCanvasElement {
    let sprite = this.dotSprites.get(color);
    if (!sprite) {
      const hex = DOT_COLORS[color] ?? color;
      sprite = makeRadialSprite(32, [
        [0, 'rgba(255,255,255,0.95)'],
        [0.3, `${hex}dd`],
        [1, `${hex}00`],
      ]);
      this.dotSprites.set(color, sprite);
    }
    return sprite;
  }

  private emit(
    x: number,
    y: number,
    vx: number,
    vy: number,
    life: number,
    size: number,
    color: string,
  ): void {
    if (this.pCount >= MAX_PARTICLES) return;
    const pt = this.particles[this.pCount];
    pt.x = x;
    pt.y = y;
    pt.vx = vx;
    pt.vy = vy;
    pt.life = life;
    pt.maxLife = life;
    pt.size = size;
    pt.color = color;
    this.pCount++;
  }

  /** Engine exhaust trail, rate-limited by an internal accumulator. */
  emitTrail(dt: number, x: number, y: number, boosting: boolean, worldSpeed: number): void {
    const rate = boosting ? 90 : worldSpeed > 340 ? 42 : 16;
    this.trailAcc += dt * rate;
    while (this.trailAcc >= 1) {
      this.trailAcc -= 1;
      this.emit(
        x + rand(-6, 6),
        y + rand(0, 6),
        rand(-16, 16),
        rand(70, 150),
        rand(0.25, 0.5),
        rand(3, boosting ? 7 : 5),
        boosting && Math.random() < 0.5 ? 'magenta' : 'cyan',
      );
    }
  }

  burst(x: number, y: number, color: string, count: number): void {
    for (let i = 0; i < count; i++) {
      const a = rand(0, Math.PI * 2);
      const v = rand(60, 240);
      this.emit(x, y, Math.cos(a) * v, Math.sin(a) * v, rand(0.35, 0.7), rand(3, 7), color);
    }
  }

  explode(x: number, y: number): void {
    const colors = ['orange', 'magenta', 'white', 'cyan', 'purple'];
    for (let i = 0; i < 46; i++) {
      const a = rand(0, Math.PI * 2);
      const v = rand(80, 430);
      this.emit(
        x,
        y,
        Math.cos(a) * v,
        Math.sin(a) * v + 60,
        rand(0.5, 1.1),
        rand(4, 9),
        colors[randInt(colors.length)]!,
      );
    }
    // Central flash.
    for (let i = 0; i < 6; i++) {
      this.emit(x + rand(-8, 8), y + rand(-8, 8), rand(-30, 30), rand(-30, 30), rand(0.2, 0.35), rand(10, 16), 'white');
    }
  }

  updateParticles(dt: number): void {
    const drag = Math.max(0, 1 - 1.3 * dt);
    for (let i = this.pCount - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.pCount--;
        this.particles[i] = this.particles[this.pCount];
        this.particles[this.pCount] = p;
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= drag;
      p.vy *= drag;
    }
  }

  drawParticles(): void {
    const { ctx } = this;
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < this.pCount; i++) {
      const p = this.particles[i];
      const k = p.life / p.maxLife;
      ctx.globalAlpha = k;
      const s = p.size * (0.6 + k * 0.7);
      ctx.drawImage(this.dotSprite(p.color), p.x - s / 2, p.y - s / 2, s, s);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  clearParticles(): void {
    this.pCount = 0;
  }

  shake(power: number, duration: number): void {
    this.shakePower = power;
    this.shakeDur = duration;
    this.shakeTime = duration;
  }
}