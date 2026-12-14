import { laneCenter, rand } from './config';
import type { Rect } from './types';

export type VehicleKind = 'car' | 'truck' | 'bike';

interface KindSpec {
  w: number;
  h: number;
  /** Fraction of world speed the vehicle travels at (lower = faster relative closing). */
  speed: [number, number];
}

const KIND_SPECS: Record<VehicleKind, KindSpec> = {
  car: { w: 46, h: 78, speed: [0.5, 0.72] },
  truck: { w: 54, h: 108, speed: [0.38, 0.54] },
  bike: { w: 30, h: 56, speed: [0.6, 0.8] },
};

export class Obstacle {
  readonly lane: number;
  readonly kind: VehicleKind;
  readonly width: number;
  readonly height: number;
  readonly speedFactor: number;
  readonly color: string;

  /** Centre x, top y. */
  x: number;
  y: number;

  constructor(lane: number, kind: VehicleKind, color: string, yOffset: number) {
    const spec = KIND_SPECS[kind];
    this.lane = lane;
    this.kind = kind;
    this.width = spec.w;
    this.height = spec.h;
    this.speedFactor = rand(spec.speed[0], spec.speed[1]);
    this.color = color;
    this.x = laneCenter(lane);
    this.y = -this.height + yOffset;
  }

  update(dt: number, worldSpeed: number): void {
    this.y += worldSpeed * this.speedFactor * dt;
  }

  hitbox(): Rect {
    const pad = 4;
    return {
      x: this.x - this.width / 2 + pad,
      y: this.y + pad,
      w: this.width - pad * 2,
      h: this.height - pad * 2,
    };
  }
}

export function pickVehicleKind(): VehicleKind {
  const r = Math.random();
  if (r < 0.6) return 'car';
  if (r < 0.85) return 'truck';
  return 'bike';
}