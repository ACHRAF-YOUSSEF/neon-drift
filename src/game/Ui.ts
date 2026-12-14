import type { AudioPrefs } from './Save';
import type { GameOverStats, HudData, OverlayName } from './types';

function must<T extends Element>(selector: string): T {
  const el = document.querySelector(selector);
  if (!el) throw new Error(`Missing required element: ${selector}`);
  return el as T;
}

export interface AudioPrefsChange {
  master?: number;
  sfx?: boolean;
  engine?: boolean;
  muted?: boolean;
}

function setToggle(btn: HTMLButtonElement, on: boolean): void {
  btn.setAttribute('aria-checked', String(on));
  btn.textContent = on ? 'On' : 'Off';
}

interface UiCallbacks {
  onStart: () => void;
  onRestart: () => void;
  onResume: () => void;
  onOpenGarage: () => void;
  onOpenAudio: () => void;
  onCloseOverlay: () => void;
  onToMenu: () => void;
  onAudioPrefsChange: (change: AudioPrefsChange) => void;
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
  private readonly garage = must<HTMLElement>('#garage');
  private readonly audio = must<HTMLElement>('#audio');
  private readonly paused = must<HTMLElement>('#paused');
  private readonly gameover = must<HTMLElement>('#gameover');

  private readonly touchControls = must<HTMLElement>('#touch-controls');

  private readonly goScore = must<HTMLElement>('#go-score');
  private readonly goDistance = must<HTMLElement>('#go-distance');
  private readonly goBest = must<HTMLElement>('#go-best');
  private readonly goNewBest = must<HTMLElement>('#go-newbest');
  private readonly goOrbs = must<HTMLElement>('#go-orbs');
  private readonly goCredits = must<HTMLElement>('#go-credits');
  private readonly goBalance = must<HTMLElement>('#go-balance');

  private readonly volMaster = must<HTMLInputElement>('#vol-master');
  private readonly tgSfx = must<HTMLButtonElement>('#tg-sfx');
  private readonly tgEngine = must<HTMLButtonElement>('#tg-engine');
  private readonly tgMute = must<HTMLButtonElement>('#tg-mute');

  constructor(callbacks: UiCallbacks) {
    must<HTMLButtonElement>('#btn-start').addEventListener('click', callbacks.onStart);
    must<HTMLButtonElement>('#btn-restart').addEventListener('click', callbacks.onRestart);
    must<HTMLButtonElement>('#btn-resume').addEventListener('click', callbacks.onResume);
    must<HTMLButtonElement>('#btn-restart-pause').addEventListener('click', callbacks.onRestart);
    must<HTMLButtonElement>('#btn-menu-pause').addEventListener('click', callbacks.onToMenu);
    must<HTMLButtonElement>('#btn-menu-over').addEventListener('click', callbacks.onToMenu);
    for (const sel of ['#btn-garage', '#btn-garage-over']) {
      must<HTMLButtonElement>(sel).addEventListener('click', callbacks.onOpenGarage);
    }
    for (const sel of ['#btn-audio', '#btn-audio-pause']) {
      must<HTMLButtonElement>(sel).addEventListener('click', callbacks.onOpenAudio);
    }
    must<HTMLButtonElement>('#audio-back').addEventListener('click', callbacks.onCloseOverlay);

    this.volMaster.addEventListener('input', () => {
      callbacks.onAudioPrefsChange({ master: Number(this.volMaster.value) / 100 });
    });
    const wireToggle = (btn: HTMLButtonElement, key: 'sfx' | 'engine' | 'muted'): void => {
      btn.addEventListener('click', () => {
        const next = btn.getAttribute('aria-checked') !== 'true';
        setToggle(btn, next);
        callbacks.onAudioPrefsChange({ [key]: next });
      });
    };
    wireToggle(this.tgSfx, 'sfx');
    wireToggle(this.tgEngine, 'engine');
    wireToggle(this.tgMute, 'muted');
  }

  /** Single source of truth for which overlay is visible. */
  setOverlay(name: OverlayName): void {
    this.menu.classList.toggle('visible', name === 'menu');
    this.garage.classList.toggle('visible', name === 'garage');
    this.audio.classList.toggle('visible', name === 'audio');
    this.paused.classList.toggle('visible', name === 'paused');
    this.gameover.classList.toggle('visible', name === 'gameover');

    const hudVisible = name === 'none' || name === 'paused' || name === 'gameover';
    this.hud.classList.toggle('visible', hudVisible);

    // Touch controls exist only for active play: hidden (and non-interactive,
    // via display:none) on every overlay screen so they can never overlap
    // menus or intercept touches there. Restored automatically when a race
    // starts or resumes because setOverlay('none') runs for both.
    const playing = name === 'none';
    this.touchControls.classList.toggle('touch-active', playing);
    this.touchControls.setAttribute('aria-hidden', String(!playing));

    this.menu.setAttribute('aria-hidden', String(name !== 'menu'));
    this.garage.setAttribute('aria-hidden', String(name !== 'garage'));
    this.audio.setAttribute('aria-hidden', String(name !== 'audio'));
    this.paused.setAttribute('aria-hidden', String(name !== 'paused'));
    this.gameover.setAttribute('aria-hidden', String(name !== 'gameover'));
    this.hud.setAttribute('aria-hidden', String(!hudVisible));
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

  /** Reflect saved audio preferences in the settings panel. */
  setAudioPrefs(prefs: AudioPrefs): void {
    this.volMaster.value = String(Math.round(prefs.master * 100));
    setToggle(this.tgSfx, prefs.sfx);
    setToggle(this.tgEngine, prefs.engine);
    setToggle(this.tgMute, prefs.muted);
  }
}