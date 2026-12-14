export type GameState = 'menu' | 'playing' | 'paused' | 'gameover';

/** Which overlay (if any) is on screen. 'none' = plain gameplay. */
export type OverlayName = 'none' | 'menu' | 'garage' | 'audio' | 'paused' | 'gameover';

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
  orbs: number;
  creditsEarned: number;
  creditsBalance: number;
}

export interface HudData {
  score: number;
  distance: number;
  speedKmh: number;
  best: number;
  level: number;
}