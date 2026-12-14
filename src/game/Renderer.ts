import {
  LANE_COUNT,
  LANE_WIDTH,
  LOGICAL_HEIGHT,
  LOGICAL_WIDTH,
  MAX_PARTICLES,
  ROAD_MARGIN,
  rand,
  randInt,
} from './config';
import type { Collectible } from './Collectible';
import { makeRadialSprite } from './draw';
import type { Obstacle } from './Obstacle';
import type { Player } from './Player';
import { drawVehicle } from './VehicleRenderer';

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
  private readonly skyGlow: HTMLCanvasElement;
  private readonly dotSprites = new Map<string, HTMLCanvasElement>();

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
    this.skyGlow = makeRadialSprite(256, [
      [0, 'rgba(180,77,255,0.5)'],
      [0.5, 'rgba(255,45,120,0.16)'],
      [1, 'rgba(255,45,120,0)'],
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

  drawObstacle(o: Obstacle): void {
    const { ctx } = this;
    ctx.save();
    ctx.translate(o.x, o.y + o.height / 2);
    // Traffic travels in the player's direction: nose up, tail toward camera.
    drawVehicle(ctx, o.spec, { time: this.time, shadow: true, underglow: false });
    ctx.restore();
  }

  drawPlayer(p: Player, boosting: boolean, braking: boolean): void {
    const { ctx } = this;
    ctx.save();
    ctx.translate(p.x, p.y + p.height / 2 + p.bob);
    ctx.rotate(p.tilt);
    drawVehicle(ctx, p.visual, {
      brake: braking,
      boost: boosting ? 1 : 0,
      time: this.time,
      shadow: true,
      underglow: true,
    });

    // Engine exhaust trail anchor glow while boosting.
    if (boosting) {
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.5 + Math.sin(this.time * 38) * 0.2;
      const flame = ctx.createLinearGradient(0, p.height / 2, 0, p.height / 2 + 26);
      flame.addColorStop(0, 'rgba(190,255,255,0.7)');
      flame.addColorStop(1, 'rgba(120,80,255,0)');
      ctx.fillStyle = flame;
      ctx.beginPath();
      ctx.moveTo(-6, p.height / 2 - 2);
      ctx.lineTo(6, p.height / 2 - 2);
      ctx.lineTo(0, p.height / 2 + 26);
      ctx.closePath();
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    }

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