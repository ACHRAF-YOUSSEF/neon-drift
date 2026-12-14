import type { GameOverStats, GameState, HudData } from './types';

function must<T extends Element>(selector: string): T {
  const el = document.querySelector(selector);
  if (!el) throw new Error(`Missing required element: ${selector}`);
  return el as T;
}

interface UiCallbacks {
  onStart: () => void;
  onRestart: () => void;
  onResume: () => void;
}

/** Owns every DOM element outside the canvas: HUD, overlays, buttons. */
export class Ui {
  private readonly hud = must<HTMLElement>('#hud');
  private readonly hudScore = must<HTMLElement>('#hud-score');
  private readonly hudDistance = must<HTMLElement>('#hud-distance');
  private readonly hudSpeed = must<HTMLElement>('#hud-speed');
  private readonly hudLevel = must<HTMLElement>('#hud-level');
  private readonly hudBest = must<HTMLElement>('#hud-best');

  private readonly menu = must<HTMLElement>('#menu');
  private readonly menuBest = must<HTMLElement>('#menu-best');
  private readonly menuCredits = must<HTMLElement>('#menu-credits');
  private readonly paused = must<HTMLElement>('#paused');
  private readonly gameover = must<HTMLElement>('#gameover');

  private readonly goScore = must<HTMLElement>('#go-score');
  private readonly goDistance = must<HTMLElement>('#go-distance');
  private readonly goBest = must<HTMLElement>('#go-best');
  private readonly goNewBest = must<HTMLElement>('#go-newbest');
  private readonly goOrbs = must<HTMLElement>('#go-orbs');
  private readonly goCredits = must<HTMLElement>('#go-credits');
  private readonly goBalance = must<HTMLElement>('#go-balance');

  constructor(callbacks: UiCallbacks) {
    must<HTMLButtonElement>('#btn-start').addEventListener('click', callbacks.onStart);
    must<HTMLButtonElement>('#btn-restart').addEventListener('click', callbacks.onRestart);
    must<HTMLButtonElement>('#btn-resume').addEventListener('click', callbacks.onResume);
  }

  setState(state: GameState): void {
    this.menu.classList.toggle('visible', state === 'menu');
    this.paused.classList.toggle('visible', state === 'paused');
    this.gameover.classList.toggle('visible', state === 'gameover');
    this.hud.classList.toggle('visible', state !== 'menu');

    this.menu.setAttribute('aria-hidden', String(state !== 'menu'));
    this.paused.setAttribute('aria-hidden', String(state !== 'paused'));
    this.gameover.setAttribute('aria-hidden', String(state !== 'gameover'));
    this.hud.setAttribute('aria-hidden', String(state === 'menu'));
  }

  updateHud(data: HudData): void {
    this.hudScore.textContent = data.score.toLocaleString('en-US');
    this.hudDistance.textContent = `${data.distance.toLocaleString('en-US')} m`;
    this.hudSpeed.textContent = `${data.speedKmh} km/h`;
    this.hudLevel.textContent = String(data.level);
    this.hudBest.textContent = data.best.toLocaleString('en-US');
  }

  setBest(best: number): void {
    this.menuBest.innerHTML =
      best > 0
        ? `Best score: <strong>${best.toLocaleString('en-US')}</strong>`
        : 'No record yet — set one!';
    this.hudBest.textContent = best.toLocaleString('en-US');
  }

  setCredits(credits: number): void {
    this.menuCredits.innerHTML = `Credits: <strong>${credits.toLocaleString('en-US')}</strong>`;
  }

  showGameOver(stats: GameOverStats): void {
    this.goScore.textContent = stats.score.toLocaleString('en-US');
    this.goDistance.textContent = `${stats.distance.toLocaleString('en-US')} m`;
    this.goBest.textContent = stats.best.toLocaleString('en-US');
    this.goNewBest.hidden = !stats.isNewBest;
    this.goOrbs.textContent = String(stats.orbs);
    this.goCredits.textContent = `+${stats.creditsEarned.toLocaleString('en-US')}`;
    this.goBalance.textContent = stats.creditsBalance.toLocaleString('en-US');
  }
}