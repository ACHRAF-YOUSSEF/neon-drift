/**
 * Top-down automotive vehicle renderer.
 *
 * Draws recognisable cars (hood, trunk, greenhouse, four wheels, mirrors,
 * bumpers, lights, reflections, ground shadow) from a VehicleVisual spec.
 * Shared by the player, traffic, and the garage preview. The car is drawn
 * centred on (0,0) with its nose pointing up (-y); callers translate/rotate.
 */

import { makeRadialSprite, roundedRect, shade, withAlpha } from './draw';
import type { BodyShape, VehicleVisual } from './Vehicles';

export interface VehicleDrawOptions {
  /** Brighten the taillights (player braking). */
  brake?: boolean;
  /** 0..1 exhaust intensity (boost). */
  boost?: number;
  /** Seconds, used for exhaust flicker. */
  time?: number;
  underglow?: boolean;
  shadow?: boolean;
}

/** Per-shape proportions, as fractions of the body box. */
interface ShapePreset {
  /** Front width / body width. */
  front: number;
  /** Rear width / body width. */
  rear: number;
  /** Where the body reaches its widest, 0..1 from the nose. */
  widest: number;
  /** Corner radii at the nose and tail (logical px). */
  fr: number;
  rr: number;
  /** Greenhouse (cabin) bounds as fractions of height from the nose. */
  cabFront: number;
  cabRear: number;
  /** Cabin width / body width. */
  cabFrac: number;
}

const SHAPES: Record<BodyShape, ShapePreset> = {
  sedan: { front: 0.86, rear: 0.92, widest: 0.42, fr: 9, rr: 8, cabFront: 0.34, cabRear: 0.72, cabFrac: 0.76 },
  coupe: { front: 0.8, rear: 0.92, widest: 0.5, fr: 10, rr: 9, cabFront: 0.4, cabRear: 0.78, cabFrac: 0.72 },
  muscle: { front: 0.92, rear: 0.96, widest: 0.4, fr: 6, rr: 6, cabFront: 0.36, cabRear: 0.68, cabFrac: 0.8 },
  hatch: { front: 0.88, rear: 0.94, widest: 0.5, fr: 9, rr: 10, cabFront: 0.36, cabRear: 0.8, cabFrac: 0.8 },
  hyper: { front: 0.7, rear: 0.98, widest: 0.34, fr: 4, rr: 10, cabFront: 0.3, cabRear: 0.6, cabFrac: 0.66 },
  rally: { front: 0.9, rear: 0.92, widest: 0.46, fr: 8, rr: 9, cabFront: 0.32, cabRear: 0.76, cabFrac: 0.8 },
  van: { front: 0.92, rear: 0.96, widest: 0.52, fr: 7, rr: 6, cabFront: 0.16, cabRear: 0.5, cabFrac: 0.84 },
  sports: { front: 0.78, rear: 0.9, widest: 0.46, fr: 7, rr: 9, cabFront: 0.38, cabRear: 0.7, cabFrac: 0.72 },
};

// ---------------------------------------------------------------- sprites

let shadowSprite: HTMLCanvasElement | null = null;
const glowCache = new Map<string, HTMLCanvasElement>();
let headGlow: HTMLCanvasElement | null = null;
let tailGlow: HTMLCanvasElement | null = null;

function softShadow(): HTMLCanvasElement {
  if (!shadowSprite) {
    shadowSprite = makeRadialSprite(64, [
      [0, 'rgba(0,0,0,0.55)'],
      [0.62, 'rgba(0,0,0,0.34)'],
      [1, 'rgba(0,0,0,0)'],
    ]);
  }
  return shadowSprite;
}

function coloredGlow(color: string): HTMLCanvasElement {
  let sprite = glowCache.get(color);
  if (!sprite) {
    sprite = makeRadialSprite(64, [
      [0, withAlpha(color, 0.85)],
      [0.5, withAlpha(color, 0.3)],
      [1, withAlpha(color, 0)],
    ]);
    glowCache.set(color, sprite);
  }
  return sprite;
}

function headlightGlow(): HTMLCanvasElement {
  if (!headGlow) {
    headGlow = makeRadialSprite(48, [
      [0, 'rgba(255,250,220,0.95)'],
      [0.4, 'rgba(255,244,190,0.4)'],
      [1, 'rgba(255,244,190,0)'],
    ]);
  }
  return headGlow;
}

function taillightGlow(): HTMLCanvasElement {
  if (!tailGlow) {
    tailGlow = makeRadialSprite(48, [
      [0, 'rgba(255,80,90,0.95)'],
      [0.4, 'rgba(255,40,60,0.42)'],
      [1, 'rgba(255,40,60,0)'],
    ]);
  }
  return tailGlow;
}

// ---------------------------------------------------------------- body

function bodyPath(ctx: CanvasRenderingContext2D, v: VehicleVisual, s: ShapePreset): void {
  const { w, h } = v;
  const fw = w * s.front;
  const yF = -h / 2;
  const yR = h / 2;
  const yW = yF + h * s.widest;

  ctx.moveTo(-fw / 2 + s.fr, yF);
  ctx.lineTo(fw / 2 - s.fr, yF);
  ctx.quadraticCurveTo(fw / 2, yF, fw / 2, yF + s.fr);
  ctx.lineTo(w / 2, yW);
  ctx.lineTo(w / 2, yR - s.rr);
  ctx.quadraticCurveTo(w / 2, yR, w / 2 - s.rr, yR);
  ctx.lineTo(-w / 2 + s.rr, yR);
  ctx.quadraticCurveTo(-w / 2, yR, -w / 2, yR - s.rr);
  ctx.lineTo(-w / 2, yW);
  ctx.lineTo(-fw / 2, yF + s.fr);
  ctx.quadraticCurveTo(-fw / 2, yF, -fw / 2 + s.fr, yF);
  ctx.closePath();
}

function drawWheels(ctx: CanvasRenderingContext2D, v: VehicleVisual): void {
  const { w, h } = v;
  const ww = 8;
  const wh = Math.max(13, h * 0.16);
  const axles: Array<[number, number]> = [
    [-(w / 2 - 1.5), -h * 0.28],
    [w / 2 - 1.5, -h * 0.28],
    [-(w / 2 - 1.5), h * 0.3],
    [w / 2 - 1.5, h * 0.3],
  ];

  for (const [cx, cy] of axles) {
    // Tire.
    ctx.fillStyle = '#0b0b12';
    ctx.beginPath();
    roundedRect(ctx, cx - ww / 2, cy - wh / 2, ww, wh, 3.5);
    ctx.fill();

    // Hub detail per wheel style.
    if (v.wheels === 'sport') {
      ctx.fillStyle = v.accent;
      ctx.beginPath();
      ctx.arc(cx, cy, 2.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.5)';
      ctx.lineWidth = 0.8;
      ctx.stroke();
    } else if (v.wheels === 'mesh') {
      ctx.fillStyle = '#8f98a8';
      for (const [dx, dy] of [
        [0, -2.4],
        [-2.1, 1.6],
        [2.1, 1.6],
      ] as const) {
        ctx.beginPath();
        ctx.arc(cx + dx, cy + dy, 1.25, 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      // offroad: knobbed tire edge.
      ctx.fillStyle = '#3a3f4a';
      for (let i = -1; i <= 1; i++) {
        ctx.fillRect(cx - ww / 2 - 0.5, cy + i * (wh / 3.4) - 1.4, 2, 2.8);
        ctx.fillRect(cx + ww / 2 - 1.5, cy + i * (wh / 3.4) - 1.4, 2, 2.8);
      }
      ctx.fillStyle = v.accent;
      ctx.beginPath();
      ctx.arc(cx, cy, 1.7, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function drawCabin(ctx: CanvasRenderingContext2D, v: VehicleVisual, s: ShapePreset): void {
  const { w, h } = v;
  const cabW = w * s.cabFrac;
  const y0 = -h / 2 + h * s.cabFront;
  const y1 = -h / 2 + h * s.cabRear;
  const cabH = y1 - y0;

  // Glass house: windshield through rear window.
  ctx.fillStyle = withAlpha(v.glass, 0.95);
  ctx.beginPath();
  roundedRect(ctx, -cabW / 2, y0, cabW, cabH, 7);
  ctx.fill();

  // Side windows: dark slivers along the cabin edges.
  ctx.fillStyle = 'rgba(0,0,0,0.4)';
  ctx.beginPath();
  roundedRect(ctx, -cabW / 2 + 1.2, y0 + cabH * 0.24, 3.4, cabH * 0.52, 1.6);
  roundedRect(ctx, cabW / 2 - 4.6, y0 + cabH * 0.24, 3.4, cabH * 0.52, 1.6);
  ctx.fill();

  // Roof panel (body colour) between windshield and rear window.
  const roofY = y0 + cabH * 0.3;
  const roofH = cabH * 0.42;
  const roofGrad = ctx.createLinearGradient(-cabW / 2, 0, cabW / 2, 0);
  roofGrad.addColorStop(0, shade(v.paint, -0.35));
  roofGrad.addColorStop(0.5, shade(v.paint, 0.18));
  roofGrad.addColorStop(1, shade(v.paint, -0.4));
  ctx.fillStyle = roofGrad;
  ctx.beginPath();
  roundedRect(ctx, -cabW * 0.42, roofY, cabW * 0.84, roofH, 5);
  ctx.fill();

  // Windshield sheen.
  ctx.fillStyle = 'rgba(255,255,255,0.14)';
  ctx.beginPath();
  roundedRect(ctx, -cabW * 0.36, y0 + 2, cabW * 0.72, cabH * 0.16, 3);
  ctx.fill();
}

function drawLights(
  ctx: CanvasRenderingContext2D,
  v: VehicleVisual,
  s: ShapePreset,
  opts: VehicleDrawOptions,
): void {
  const { w, h } = v;
  const fw = w * s.front;
  const yH = -h / 2 + 4;
  const yT = h / 2 - 8;
  const brake = opts.brake === true;

  ctx.globalCompositeOperation = 'lighter';

  // ---- Headlights (nose, -y)
  const hg = headlightGlow();
  if (v.head === 'dual') {
    for (const sx of [-1, 1]) {
      ctx.drawImage(hg, sx * (fw / 2 - 7.5) - 8, yH - 8, 16, 16);
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#fff6d8';
    ctx.beginPath();
    roundedRect(ctx, -(fw / 2 - 4) - 7, yH, 7, 4, 2);
    roundedRect(ctx, fw / 2 - 4, yH, 7, 4, 2);
    ctx.fill();
  } else if (v.head === 'strip') {
    ctx.drawImage(hg, -(fw - 8) / 2 - 6, yH - 10, fw + 4, 22);
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#e8fdff';
    ctx.beginPath();
    roundedRect(ctx, -(fw - 10) / 2, yH + 0.5, fw - 10, 3.4, 1.7);
    ctx.fill();
  } else if (v.head === 'round') {
    for (const sx of [-1, 1]) {
      ctx.drawImage(hg, sx * (fw / 2 - 7) - 8, yH - 8, 16, 16);
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#fff3c8';
    ctx.beginPath();
    ctx.arc(-(fw / 2 - 7), yH + 2.5, 3, 0, Math.PI * 2);
    ctx.arc(fw / 2 - 7, yH + 2.5, 3, 0, Math.PI * 2);
    ctx.fill();
  } else {
    // slim: angled blades.
    for (const sx of [-1, 1]) {
      ctx.drawImage(hg, sx * (fw / 2 - 8) - 8, yH - 7, 16, 14);
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#fffbe8';
    ctx.beginPath();
    roundedRect(ctx, -(fw / 2 - 2) - 9, yH + 1, 9, 2.6, 1.3);
    roundedRect(ctx, fw / 2 - 11, yH + 1, 9, 2.6, 1.3);
    ctx.fill();
  }

  // ---- Taillights (tail, +y)
  const tg = taillightGlow();
  const glowSize = brake ? 22 : 15;
  const glowAlpha = brake ? 1 : 0.75;
  ctx.globalAlpha = glowAlpha;
  if (v.tail === 'dual') {
    for (const sx of [-1, 1]) {
      ctx.drawImage(tg, sx * (w / 2 - 8.5) - glowSize / 2, yT + 3 - glowSize / 2, glowSize, glowSize);
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = brake ? '#ff4d5e' : '#e01730';
    ctx.beginPath();
    roundedRect(ctx, -(w / 2 - 4.5) - 8, yT, 8, 4.5, 2);
    roundedRect(ctx, w / 2 - 12.5, yT, 8, 4.5, 2);
    ctx.fill();
  } else if (v.tail === 'bar') {
    ctx.drawImage(tg, -(w - 10) / 2 - 6, yT - 4, w + 2, 20);
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = brake ? '#ff4d5e' : '#d81230';
    ctx.beginPath();
    roundedRect(ctx, -(w - 14) / 2, yT + 1, w - 14, 3.8, 1.9);
    ctx.fill();
  } else {
    for (const sx of [-1, 1]) {
      ctx.drawImage(tg, sx * (w / 2 - 8) - glowSize / 2, yT + 3.5 - glowSize / 2, glowSize, glowSize);
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = brake ? '#ff4d5e' : '#e01730';
    ctx.beginPath();
    ctx.arc(-(w / 2 - 8), yT + 3.5, 3.4, 0, Math.PI * 2);
    ctx.arc(w / 2 - 8, yT + 3.5, 3.4, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
}

// ---------------------------------------------------------------- main entry

/**
 * Draws one vehicle centred on the current transform origin, nose up.
 * Intended for ctx.save()/translate/rotate by the caller.
 */
export function drawVehicle(
  ctx: CanvasRenderingContext2D,
  v: VehicleVisual,
  opts: VehicleDrawOptions = {},
): void {
  const { w, h } = v;
  const s = SHAPES[v.shape];
  const time = opts.time ?? 0;

  // Ground shadow.
  if (opts.shadow !== false) {
    ctx.globalAlpha = 0.5;
    ctx.drawImage(softShadow(), -w * 0.66, -h * 0.44 + 7, w * 1.32, h * 1.14);
    ctx.globalAlpha = 1;
  }

  // Neon underglow.
  if (v.glow && opts.underglow !== false) {
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.38;
    ctx.drawImage(coloredGlow(v.glow), -w * 0.95, -h * 0.72, w * 1.9, h * 1.66);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  drawWheels(ctx, v);

  // Body: cross-body gradient for a cylindrical paint finish.
  const grad = ctx.createLinearGradient(-w / 2, 0, w / 2, 0);
  grad.addColorStop(0, shade(v.paint, -0.45));
  grad.addColorStop(0.26, shade(v.paint, 0.1));
  grad.addColorStop(0.5, shade(v.paint, 0.3));
  grad.addColorStop(0.74, shade(v.paint, 0.04));
  grad.addColorStop(1, shade(v.paint, -0.5));
  ctx.fillStyle = grad;
  ctx.beginPath();
  bodyPath(ctx, v, s);
  ctx.fill();
  ctx.strokeStyle = 'rgba(4,2,12,0.85)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Hood + trunk reflections.
  ctx.fillStyle = 'rgba(255,255,255,0.13)';
  ctx.beginPath();
  roundedRect(ctx, -w * 0.2, -h * 0.44, w * 0.13, h * 0.2, 3);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.08)';
  ctx.beginPath();
  roundedRect(ctx, -w * 0.14, h * 0.28, w * 0.1, h * 0.12, 3);
  ctx.fill();

  // Bumpers.
  const fw = w * s.front;
  ctx.fillStyle = shade(v.paint, -0.55);
  ctx.beginPath();
  roundedRect(ctx, -fw / 2 + 3, -h / 2 + 1.2, fw - 6, 3.6, 1.8);
  ctx.fill();
  ctx.beginPath();
  roundedRect(ctx, -w / 2 + 5, h / 2 - 4.6, w - 10, 3.4, 1.7);
  ctx.fill();

  // Racing stripe.
  if (v.stripe) {
    ctx.fillStyle = withAlpha(v.accent, 0.85);
    ctx.beginPath();
    roundedRect(ctx, -w * 0.13 - 2, -h * 0.42, 4, h * 0.84, 2);
    roundedRect(ctx, w * 0.13 - 2, -h * 0.42, 4, h * 0.84, 2);
    ctx.fill();
  }

  drawCabin(ctx, v, s);

  // Side mirrors just ahead of the cabin.
  const cabW = w * s.cabFrac;
  const mirrorY = -h / 2 + h * s.cabFront + 2.5;
  ctx.fillStyle = v.accent;
  ctx.beginPath();
  roundedRect(ctx, -cabW / 2 - 5.5, mirrorY, 6, 3.4, 1.6);
  roundedRect(ctx, cabW / 2 - 0.5, mirrorY, 6, 3.4, 1.6);
  ctx.fill();

  // Rear wing.
  if (v.spoiler) {
    ctx.fillStyle = shade(v.paint, -0.3);
    ctx.fillRect(-w * 0.26, h / 2 - 8, 4, 5);
    ctx.fillRect(w * 0.26 - 4, h / 2 - 8, 4, 5);
    const wingGrad = ctx.createLinearGradient(0, h / 2 - 4, 0, h / 2 + 2);
    wingGrad.addColorStop(0, shade(v.paint, 0.15));
    wingGrad.addColorStop(1, shade(v.paint, -0.45));
    ctx.fillStyle = wingGrad;
    ctx.beginPath();
    roundedRect(ctx, -w * 0.46, h / 2 - 3.5, w * 0.92, 5.5, 2.5);
    ctx.fill();
    ctx.strokeStyle = withAlpha(v.accent, 0.65);
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  drawLights(ctx, v, s, opts);

  // Exhaust flare while boosting.
  const boost = opts.boost ?? 0;
  if (boost > 0) {
    const flicker = 0.75 + Math.sin(time * 46) * 0.25;
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = boost * flicker;
    ctx.drawImage(coloredGlow('#7df9ff'), -w * 0.24 - 7, h / 2 - 4, 14, 14);
    ctx.drawImage(coloredGlow('#7df9ff'), w * 0.24 - 7, h / 2 - 4, 14, 14);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }
}