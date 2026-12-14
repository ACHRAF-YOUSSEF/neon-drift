import {
  BOOST_MULT,
  BRAKE_MULT,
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
import { getVehicle, STARTER_ID, type Vehicle, type VehicleVisual } from './Vehicles';

/**
 * The player's vehicle. `x` is the centre, `y` is the top edge.
 * The visual model and its stats come from the vehicle catalog; see
 * configure() for how stats map onto the physics constants.
 */
export class Player {
  x = LOGICAL_WIDTH / 2;
  y = PLAYER_Y;
  vx = 0;
  /** Smooth steering lean, used for the rotate animation. */
  tilt = 0;
  /** Subtle idle bob phase. */
  private phase = 0;

  /** Current vehicle model (rendering). */
  visual: VehicleVisual = getVehicle(STARTER_ID);
  private vehicle: Vehicle = getVehicle(STARTER_ID);

  width = PLAYER_WIDTH;
  height = PLAYER_HEIGHT;

  // Stat-scaled physics (baseline = starter car's stats).
  private accel = PLAYER_ACCEL;
  private maxVx = PLAYER_MAX_VX;
  private friction = PLAYER_FRICTION;
  private boostMult = BOOST_MULT;
  private brakeMult = BRAKE_MULT;

  reset(): void {
    this.x = LOGICAL_WIDTH / 2;
    this.vx = 0;
    this.tilt = 0;
    this.phase = 0;
  }

  /** Swap to another catalog vehicle and rescale the physics to its stats. */
  configure(id: string): void {
    const v = getVehicle(id);
    this.vehicle = v;
    this.visual = v;
    this.width = v.w;
    this.height = v.h;

    // Stats run 1..10; the starter (6/6/7/6) is the 1.0 baseline, so cheap
    // cars stay fully competitive and pricey cars are a taste, not a must.
    const s = v.stats;
    this.accel = PLAYER_ACCEL * (1 + (s.acceleration - 6) * 0.04);
    this.maxVx = PLAYER_MAX_VX * (1 + (s.handling - 7) * 0.03);
    this.friction = PLAYER_FRICTION * (1 + (s.handling - 7) * 0.02);
    this.boostMult = BOOST_MULT * (1 + (s.topSpeed - 6) * 0.03);
    this.brakeMult = BRAKE_MULT * (1 - (s.braking - 6) * 0.03);
  }

  get currentId(): string {
    return this.vehicle.id;
  }

  get boostMultiplier(): number {
    return this.boostMult;
  }

  get brakeMultiplier(): number {
    return this.brakeMult;
  }

  update(dt: number, left: boolean, right: boolean): void {
    const dir = (right ? 1 : 0) - (left ? 1 : 0);

    if (dir !== 0) {
      this.vx += dir * this.accel * dt;
    } else {
      const drop = this.friction * dt;
      this.vx = Math.abs(this.vx) <= drop ? 0 : this.vx - Math.sign(this.vx) * drop;
    }
    this.vx = clamp(this.vx, -this.maxVx, this.maxVx);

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

    const targetTilt = clamp(this.vx / this.maxVx, -1, 1) * 0.24;
    this.tilt += (targetTilt - this.tilt) * Math.min(1, dt * 12);
    this.phase += dt * 5;
  }

  /** Small idle oscillation (engine idle / suspension). */
  get bob(): number {
    return Math.sin(this.phase) * 1.2;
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