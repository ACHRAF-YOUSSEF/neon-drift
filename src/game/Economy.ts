/**
 * Credit economy: converts a finished run into Credits.
 *
 * Formula (tuned so a ~1 minute run earns ~150-200 credits, i.e. the
 * 500-credit coupe lands after ~3 sessions and the 5000-credit supercar
 * after a solid evening — rewarding but not a grind):
 *
 *   credits = floor(score / 70) + floor(distance_m / 50) + orbs * 2
 *
 * All three terms scale with how far and how fast you drove; orbs (which
 * are also score bonuses) top it up. The result is never negative.
 */

export const CREDIT_SCORE_DIVISOR = 70;
export const CREDIT_DISTANCE_DIVISOR = 50;
export const CREDIT_ORB_BONUS = 2;

export interface RunRewards {
  score: number;
  distance: number;
  orbs: number;
  credits: number;
}

export function calcCredits(score: number, distanceMeters: number, orbs: number): number {
  const total =
    Math.floor(Math.max(0, score) / CREDIT_SCORE_DIVISOR) +
    Math.floor(Math.max(0, distanceMeters) / CREDIT_DISTANCE_DIVISOR) +
    Math.max(0, orbs) * CREDIT_ORB_BONUS;
  return Math.max(0, total);
}

export function runRewards(
  score: number,
  distanceMeters: number,
  orbs: number,
): RunRewards {
  return {
    score: Math.floor(score),
    distance: Math.floor(distanceMeters),
    orbs,
    credits: calcCredits(score, distanceMeters, orbs),
  };
}