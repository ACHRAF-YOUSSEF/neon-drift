// Shared tuning constants for the whole game.

/** Logical playfield size. Everything is laid out in these coordinates and
 *  scaled to the real canvas, so gameplay is identical on every screen. */
export const LOGICAL_WIDTH = 480;
export const LOGICAL_HEIGHT = 800;

export const ROAD_MARGIN = 60;
export const ROAD_WIDTH = LOGICAL_WIDTH - ROAD_MARGIN * 2;
export const LANE_COUNT = 4;
export const LANE_WIDTH = ROAD_WIDTH / LANE_COUNT;

export const laneCenter = (lane: number): number =>
  ROAD_MARGIN + LANE_WIDTH * lane + LANE_WIDTH / 2;

// Player vehicle
export const PLAYER_WIDTH = 46;
export const PLAYER_HEIGHT = 80;
export const PLAYER_Y = LOGICAL_HEIGHT - 150; // top edge of the sprite
export const PLAYER_MAX_VX = 430;
export const PLAYER_ACCEL = 2400;
export const PLAYER_FRICTION = 2600;

// Speed model (pixels per second of world scroll)
export const BASE_SPEED = 280;
export const SPEED_PER_LEVEL = 34;
export const MAX_SPEED = 760;
export const BOOST_MULT = 1.38;
export const BRAKE_MULT = 0.6;
export const SPEED_SMOOTHING = 2.5; // how fast world speed eases toward target

// Difficulty
export const METERS_PER_PX = 0.05;
export const METERS_PER_LEVEL = 500;
export const SPAWN_INTERVAL = 1.05; // seconds between obstacle waves at level 1
export const SPAWN_INTERVAL_PER_LEVEL = 0.05;
export const MIN_SPAWN_INTERVAL = 0.4;
export const SPAWN_JITTER_MIN = 0.75;
export const SPAWN_JITTER_MAX = 1.3;
export const ORB_INTERVAL_MIN = 2.2;
export const ORB_INTERVAL_MAX = 4.0;
export const ORB_SCORE = 250;
export const SCORE_PER_PX = 0.5;

// Obstacles
/** Obstacles above this line count towards the "is the road blocked" check. */
export const SPAWN_CHECK_Y = 280;

// Effects
export const MAX_PARTICLES = 220;

export const STORAGE_KEY = 'neon-drift-best-score';
/** Versioned save (best, credits, owned vehicles, audio prefs). */
export const SAVE_KEY = 'neon-drift-save-v2';

export const rand = (min: number, max: number): number => min + Math.random() * (max - min);
export const randInt = (n: number): number => Math.floor(Math.random() * n);
export const clamp = (v: number, min: number, max: number): number =>
  v < min ? min : v > max ? max : v;