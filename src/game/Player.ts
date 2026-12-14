import {
  clamp,
  LOGICAL_WIDTH,
  PLAYER_ACCEL,
  PLAYER_FRICTION,
  PLAYER_HEIGHT,
  PLAYER_MAX_VX,
  PLAYER_WIDTH,
  PLAYER_Y,
  ROAD_MARGIN,
} from './config';
import type { Rect } from './types';

/** The player's vehicle. `x` is the centre, `y` is the top edge. */
export class Player {
  x = LOGICAL_WIDTH / 2;
  y = PLAYER_Y;
  vx = 0;
  /** Smooth steering lean, used for the rotate animation. */
  tilt = 0;
  /** Subtle hover bob phase. */
  private phase = 0;

  readonly width = PLAYER_WIDTH;
  readonly height = PLAYER_HEIGHT;

  reset(): void {
    this.x = LOGICAL_WIDTH / 2;
    this.vx = 0;
    this.tilt = 0;
    this.phase = 0;
  }

  update(dt: number, left: boolean, right: boolean): void {
    const dir = (right ? 1 : 0) - (left ? 1 : 0);

    if (dir !== 0) {
      this.vx += dir * PLAYER_ACCEL * dt;
    } else {
      const drop = PLAYER_FRICTION * dt;
      this.vx = Math.abs(this.vx) <= drop ? 0 : this.vx - Math.sign(this.vx) * drop;
    }
    this.vx = clamp(this.vx, -PLAYER_MAX_VX, PLAYER_MAX_VX);

    this.x += this.vx * dt;

    // Keep the vehicle on the road.
    const minX = ROAD_MARGIN + this.width / 2 + 4;
    const maxX = LOGICAL_WIDTH - ROAD_MARGIN - this.width / 2 - 4;
    if (this.x < minX) {
      this.x = minX;
      this.vx = 0;
    } else if (this.x > maxX) {
      this.x = maxX;
      this.vx = 0;
    }

    const targetTilt = clamp(this.vx / PLAYER_MAX_VX, -1, 1) * 0.24;
    this.tilt += (targetTilt - this.tilt) * Math.min(1, dt * 12);
    this.phase += dt * 5;
  }

  /** Small vertical hover oscillation. */
  get bob(): number {
    return Math.sin(this.phase) * 1.6;
  }

  /** Forgiving hitbox (slightly smaller than the sprite). */
  hitbox(): Rect {
    const padX = 7;
    const padTop = 6;
    const padBottom = 4;
    return {
      x: this.x - this.width / 2 + padX,
      y: this.y + padTop,
      w: this.width - padX * 2,
      h: this.height - padTop - padBottom,
    };
  }
}