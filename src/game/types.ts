export type GameState = 'menu' | 'playing' | 'paused' | 'gameover';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface GameOverStats {
  score: number;
  distance: number;
  best: number;
  isNewBest: boolean;
}

export interface HudData {
  score: number;
  distance: number;
  speedKmh: number;
  best: number;
  level: number;
}