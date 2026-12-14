import { laneCenter, rand } from './config';
import type { Rect } from './types';
import type { TrafficSpec } from './Vehicles';

/**
 * A traffic vehicle. It shares the player's travel direction (nose up, tail
 * toward the camera) and closes on the player at a fraction of world speed.
 */
export class Obstacle {
  readonly lane: number;
  readonly spec: TrafficSpec;
  readonly width: number;
  readonly height: number;
  readonly speedFactor: number;

  /** Centre x, top y. */
  x: number;
  y: number;

  constructor(lane: number, spec: TrafficSpec, yOffset: number) {
    this.lane = lane;
    this.spec = spec;
    this.width = spec.w;
    this.height = spec.h;
    this.speedFactor = rand(spec.speed[0], spec.speed[1]);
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