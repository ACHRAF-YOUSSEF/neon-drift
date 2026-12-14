import { laneCenter, rand } from './config';

/** A glowing energy orb riding the road. */
export class Collectible {
  readonly lane: number;
  readonly radius = 13;
  x: number;
  y: number;
  /** Phase for the pulse animation. */
  phase = rand(0, Math.PI * 2);

  constructor(lane: number, yOffset: number) {
    this.lane = lane;
    this.x = laneCenter(lane);
    this.y = yOffset;
  }

  update(dt: number, worldSpeed: number): void {
    // Orbs sit on the road, so they scroll with the world.
    this.y += worldSpeed * dt;
    this.phase += dt * 5;
  }
}