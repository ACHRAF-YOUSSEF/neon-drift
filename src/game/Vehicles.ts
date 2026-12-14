/**
 * Vehicle catalog: the six drivable player vehicles plus the traffic pool.
 *
 * Pure data — rendering lives in VehicleRenderer.ts, stats are applied by
 * Player.configure(). Every player vehicle has a genuinely distinct silhouette
 * (shape preset, proportions, lights, wheels, details), not a recolor.
 */

/** Body archetypes understood by VehicleRenderer. */
export type BodyShape =
  | 'sedan'
  | 'coupe'
  | 'muscle'
  | 'hatch'
  | 'hyper'
  | 'rally'
  | 'van'
  | 'sports';

export type HeadlightStyle = 'dual' | 'strip' | 'round' | 'slim';
export type TaillightStyle = 'dual' | 'bar' | 'round';
export type WheelStyle = 'sport' | 'mesh' | 'offroad';

/** Everything needed to draw one vehicle. */
export interface VehicleVisual {
  /** Logical pixels; the car is drawn centred on (0,0), nose pointing up (-y). */
  w: number;
  h: number;
  shape: BodyShape;
  paint: string;
  accent: string;
  glass: string;
  head: HeadlightStyle;
  tail: TaillightStyle;
  wheels: WheelStyle;
  spoiler: boolean;
  stripe: boolean;
  /** Neon underglow color, or null for none. */
  glow: string | null;
}

export interface VehicleStats {
  /** 1..10 — steering acceleration. */
  acceleration: number;
  /** 1..10 — boost / top speed. */
  topSpeed: number;
  /** 1..10 — lateral speed and grip. */
  handling: number;
  /** 1..10 — braking power. */
  braking: number;
}

export interface Vehicle extends VehicleVisual {
  id: string;
  name: string;
  tier: string;
  desc: string;
  /** Price in credits; 0 = starter, always free. */
  price: number;
  stats: VehicleStats;
}

export const VEHICLES: readonly Vehicle[] = [
  {
    id: 'street-runner',
    name: 'Street Runner',
    tier: 'Starter',
    desc: 'A balanced daily driver. Honest grip, honest speed.',
    price: 0,
    shape: 'sedan',
    w: 46,
    h: 80,
    paint: '#2f9dff',
    accent: '#8dfbff',
    glass: '#0c1e38',
    head: 'dual',
    tail: 'dual',
    wheels: 'mesh',
    spoiler: false,
    stripe: false,
    glow: '#00e5ff',
    stats: { acceleration: 6, topSpeed: 6, handling: 7, braking: 6 },
  },
  {
    id: 'neon-gt',
    name: 'Neon GT',
    tier: 'Sport Coupe',
    desc: 'Long hood, short deck, a bar of tail light. Built for the strip.',
    price: 500,
    shape: 'coupe',
    w: 46,
    h: 82,
    paint: '#ff2d78',
    accent: '#b44dff',
    glass: '#2a0a20',
    head: 'slim',
    tail: 'bar',
    wheels: 'sport',
    spoiler: false,
    stripe: true,
    glow: '#ff2d78',
    stats: { acceleration: 6, topSpeed: 7, handling: 6, braking: 6 },
  },
  {
    id: 'shadow-rs',
    name: 'Shadow RS',
    tier: 'Performance',
    desc: 'Blacked-out muscle with a wing. Hits hard, corners late.',
    price: 1000,
    shape: 'muscle',
    w: 50,
    h: 82,
    paint: '#23252e',
    accent: '#ff3b3b',
    glass: '#101018',
    head: 'dual',
    tail: 'dual',
    wheels: 'sport',
    spoiler: true,
    stripe: false,
    glow: '#ff3b3b',
    stats: { acceleration: 8, topSpeed: 7, handling: 5, braking: 7 },
  },
  {
    id: 'turbo-x',
    name: 'Turbo X',
    tier: 'Rally',
    desc: 'Raised hatch on chunky tires. Points anywhere, brakes anywhere.',
    price: 2000,
    shape: 'rally',
    w: 48,
    h: 80,
    paint: '#ff9f1c',
    accent: '#f4f6fb',
    glass: '#241505',
    head: 'round',
    tail: 'round',
    wheels: 'offroad',
    spoiler: true,
    stripe: true,
    glow: '#ff9f1c',
    stats: { acceleration: 7, topSpeed: 6, handling: 9, braking: 8 },
  },
  {
    id: 'phantom',
    name: 'Phantom',
    tier: 'Hypercar',
    desc: 'A wedge from the future. Brutal top end, fragile composure.',
    price: 3500,
    shape: 'hyper',
    w: 46,
    h: 86,
    paint: '#6a2bff',
    accent: '#00e5ff',
    glass: '#120a2e',
    head: 'strip',
    tail: 'bar',
    wheels: 'sport',
    spoiler: false,
    stripe: false,
    glow: '#00e5ff',
    stats: { acceleration: 7, topSpeed: 9, handling: 5, braking: 5 },
  },
  {
    id: 'apex-one',
    name: 'Apex One',
    tier: 'Supercar',
    desc: 'Pearl white, gold trim, no weaknesses worth mentioning.',
    price: 5000,
    shape: 'sports',
    w: 48,
    h: 82,
    paint: '#eef1f6',
    accent: '#ffb703',
    glass: '#1a1d26',
    head: 'slim',
    tail: 'bar',
    wheels: 'mesh',
    spoiler: true,
    stripe: false,
    glow: '#ffb703',
    stats: { acceleration: 8, topSpeed: 8, handling: 7, braking: 8 },
  },
];

export const STARTER_ID = 'street-runner';

/** Falls back to the starter car for unknown/invalid ids. */
export function getVehicle(id: string): Vehicle {
  return VEHICLES.find((v) => v.id === id) ?? VEHICLES[0]!;
}

// ------------------------------------------------------------------ traffic

export interface TrafficSpec extends VehicleVisual {
  /** Fraction of world speed the vehicle travels at (lower = faster closing). */
  speed: [number, number];
}

export const TRAFFIC_VEHICLES: readonly TrafficSpec[] = [
  {
    shape: 'sedan', w: 46, h: 78, paint: '#2d7bff', accent: '#9cc4ff', glass: '#0a1830',
    head: 'dual', tail: 'dual', wheels: 'mesh', spoiler: false, stripe: false, glow: null,
    speed: [0.5, 0.72],
  },
  {
    shape: 'sedan', w: 46, h: 78, paint: '#ff2d78', accent: '#ffb1cf', glass: '#280a18',
    head: 'dual', tail: 'dual', wheels: 'mesh', spoiler: false, stripe: false, glow: null,
    speed: [0.5, 0.72],
  },
  {
    shape: 'hatch', w: 44, h: 72, paint: '#00e5a0', accent: '#b8ffe8', glass: '#062018',
    head: 'round', tail: 'round', wheels: 'mesh', spoiler: false, stripe: false, glow: null,
    speed: [0.52, 0.74],
  },
  {
    shape: 'hatch', w: 44, h: 72, paint: '#b44dff', accent: '#e2c4ff', glass: '#1c0a2e',
    head: 'round', tail: 'round', wheels: 'mesh', spoiler: false, stripe: false, glow: null,
    speed: [0.52, 0.74],
  },
  {
    shape: 'sports', w: 44, h: 76, paint: '#dfe6f0', accent: '#ff5c5c', glass: '#161a22',
    head: 'slim', tail: 'bar', wheels: 'sport', spoiler: true, stripe: false, glow: null,
    speed: [0.6, 0.8],
  },
  {
    shape: 'van', w: 54, h: 106, paint: '#ff9f1c', accent: '#ffd9a0', glass: '#241505',
    head: 'dual', tail: 'dual', wheels: 'mesh', spoiler: false, stripe: true, glow: null,
    speed: [0.38, 0.54],
  },
  {
    shape: 'van', w: 54, h: 106, paint: '#7a5cff', accent: '#cfc4ff', glass: '#140c2e',
    head: 'dual', tail: 'dual', wheels: 'mesh', spoiler: false, stripe: true, glow: null,
    speed: [0.38, 0.54],
  },
  {
    shape: 'coupe', w: 46, h: 80, paint: '#19c8e8', accent: '#c8f7ff', glass: '#08202c',
    head: 'slim', tail: 'bar', wheels: 'sport', spoiler: false, stripe: false, glow: null,
    speed: [0.55, 0.78],
  },
];

export function pickTraffic(): TrafficSpec {
  return TRAFFIC_VEHICLES[Math.floor(Math.random() * TRAFFIC_VEHICLES.length)]!;
}