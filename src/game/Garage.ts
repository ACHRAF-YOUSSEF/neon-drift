/**
 * Garage UI: browse the vehicle catalog, preview models on a dedicated
 * canvas, select owned vehicles and buy locked ones with credits.
 *
 * All money/ownership mutations happen in Game (which owns the save); this
 * class is presentation + navigation only.
 */

import { drawVehicle } from './VehicleRenderer';
import { VEHICLES } from './Vehicles';

export type GarageSound = 'click' | 'error' | 'purchase' | 'unlock';

export interface GarageDeps {
  /** True when the purchase went through (Game moved the credits). */
  purchase(id: string): boolean;
  select(id: string): void;
  isOwned(id: string): boolean;
  getBalance(): number;
  getSelectedId(): string;
  sound(name: GarageSound): void;
  /** Called after the in-game vehicle actually changed. */
  onSelectionChanged(): void;
  /** Back button: Game closes the overlay and restores the previous screen. */
  onBack(): void;
}

function must<T extends Element>(selector: string): T {
  const el = document.querySelector(selector);
  if (!el) throw new Error(`Missing required element: ${selector}`);
  return el as T;
}

export class Garage {
  private readonly deps: GarageDeps;

  private readonly root = must<HTMLElement>('#garage');
  private readonly canvas = must<HTMLCanvasElement>('#garage-canvas');
  private readonly nameEl = must<HTMLElement>('#garage-name');
  private readonly tierEl = must<HTMLElement>('#garage-tier');
  private readonly descEl = must<HTMLElement>('#garage-desc');
  private readonly statusEl = must<HTMLElement>('#garage-status');
  private readonly balanceEl = must<HTMLElement>('#garage-balance');
  private readonly feedbackEl = must<HTMLElement>('#garage-feedback');
  private readonly actionBtn = must<HTMLButtonElement>('#garage-action');
  private readonly bars: Record<string, HTMLElement> = {
    acc: must<HTMLElement>('#bar-acc'),
    top: must<HTMLElement>('#bar-top'),
    handle: must<HTMLElement>('#bar-handle'),
    brake: must<HTMLElement>('#bar-brake'),
  };

  private index = 0;
  private openFlag = false;
  private rafId = 0;
  private feedbackTimer = 0;
  private keyHandler: ((e: KeyboardEvent) => void) | null = null;

  constructor(deps: GarageDeps) {
    this.deps = deps;

    must<HTMLButtonElement>('#garage-prev').addEventListener('click', () => this.move(-1));
    must<HTMLButtonElement>('#garage-next').addEventListener('click', () => this.move(1));
    must<HTMLButtonElement>('#garage-back').addEventListener('click', () => {
      deps.sound('click');
      deps.onBack();
    });
    this.actionBtn.addEventListener('click', () => this.act());
  }

  get isOpen(): boolean {
    return this.openFlag;
  }

  open(): void {
    if (this.openFlag) return;
    this.openFlag = true;
    this.index = Math.max(
      0,
      VEHICLES.findIndex((v) => v.id === this.deps.getSelectedId()),
    );
    this.root.classList.add('visible');
    this.root.setAttribute('aria-hidden', 'false');

    // Arrow-key browsing while the garage is open.
    this.keyHandler = (e: KeyboardEvent): void => {
      if (e.code === 'ArrowLeft' || e.code === 'KeyA') {
        e.preventDefault();
        this.move(-1);
      } else if (e.code === 'ArrowRight' || e.code === 'KeyD') {
        e.preventDefault();
        this.move(1);
      }
    };
    window.addEventListener('keydown', this.keyHandler);

    this.resizeCanvas();
    this.render();
    this.loop(performance.now());
  }

  close(): void {
    if (!this.openFlag) return;
    this.openFlag = false;
    cancelAnimationFrame(this.rafId);
    this.root.classList.remove('visible');
    this.root.setAttribute('aria-hidden', 'true');
    if (this.keyHandler) {
      window.removeEventListener('keydown', this.keyHandler);
      this.keyHandler = null;
    }
    window.clearTimeout(this.feedbackTimer);
  }

  /** Re-sync from the save (after purchases elsewhere, etc.). */
  refresh(): void {
    if (this.openFlag) this.render();
  }

  // ------------------------------------------------------------------ internals

  private move(delta: number): void {
    this.index = (this.index + delta + VEHICLES.length) % VEHICLES.length;
    this.deps.sound('click');
    this.render();
  }

  private current() {
    return VEHICLES[this.index]!;
  }

  private act(): void {
    const v = this.current();
    const owned = this.deps.isOwned(v.id);

    if (owned) {
      if (v.id === this.deps.getSelectedId()) return;
      this.deps.select(v.id);
      this.deps.sound('click');
      this.deps.onSelectionChanged();
      this.flash(`${v.name} selected.`);
    } else {
      if (this.deps.purchase(v.id)) {
        this.deps.sound('purchase');
        window.setTimeout(() => this.deps.sound('unlock'), 140);
        this.deps.onSelectionChanged();
        this.flash(`${v.name} acquired!`);
      } else {
        this.deps.sound('error');
        const need = Math.max(0, v.price - this.deps.getBalance());
        this.flash(`Not enough credits — need ${need.toLocaleString('en-US')} more.`);
      }
    }
    this.render();
  }

  private flash(message: string): void {
    this.feedbackEl.textContent = message;
    this.feedbackEl.classList.add('visible');
    window.clearTimeout(this.feedbackTimer);
    this.feedbackTimer = window.setTimeout(() => {
      this.feedbackEl.classList.remove('visible');
    }, 2200);
  }

  private render(): void {
    const v = this.current();
    const owned = this.deps.isOwned(v.id);
    const selected = v.id === this.deps.getSelectedId();
    const balance = this.deps.getBalance();

    this.nameEl.textContent = v.name;
    this.tierEl.textContent = v.tier;
    this.descEl.textContent = v.desc;

    this.bars.acc!.style.width = `${v.stats.acceleration * 10}%`;
    this.bars.top!.style.width = `${v.stats.topSpeed * 10}%`;
    this.bars.handle!.style.width = `${v.stats.handling * 10}%`;
    this.bars.brake!.style.width = `${v.stats.braking * 10}%`;

    this.balanceEl.textContent = `Balance: ${balance.toLocaleString('en-US')} CR`;

    if (selected) {
      this.statusEl.textContent = 'SELECTED';
      this.statusEl.className = 'garage-status selected';
      this.actionBtn.textContent = 'Selected';
      this.actionBtn.disabled = true;
    } else if (owned) {
      this.statusEl.textContent = 'OWNED';
      this.statusEl.className = 'garage-status owned';
      this.actionBtn.textContent = 'Select';
      this.actionBtn.disabled = false;
    } else {
      const affordable = balance >= v.price;
      this.statusEl.textContent = `${v.price.toLocaleString('en-US')} CR`;
      this.statusEl.className = affordable ? 'garage-status locked' : 'garage-status locked poor';
      this.actionBtn.textContent = `Purchase · ${v.price.toLocaleString('en-US')} CR`;
      this.actionBtn.disabled = false;
    }
  }

  private resizeCanvas(): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = this.canvas.getBoundingClientRect();
    const cssW = rect.width > 0 ? rect.width : 260;
    const cssH = rect.height > 0 ? rect.height : 320;
    this.canvas.width = Math.round(cssW * dpr);
    this.canvas.height = Math.round(cssH * dpr);
  }

  private loop = (ts: number): void => {
    if (!this.openFlag) return;
    this.draw(ts / 1000);
    this.rafId = requestAnimationFrame(this.loop);
  };

  private draw(time: number): void {
    const ctx = this.canvas.getContext('2d');
    if (!ctx) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cssW = this.canvas.width / dpr;
    const cssH = this.canvas.height / dpr;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);

    const v = this.current();
    const scale = Math.min((cssW * 0.6) / v.w, (cssH * 0.62) / v.h);

    ctx.save();
    ctx.translate(cssW / 2, cssH / 2 + Math.sin(time * 1.8) * 3);
    ctx.scale(scale, scale);
    drawVehicle(ctx, v, { time, boost: 0, brake: false, shadow: true, underglow: true });
    ctx.restore();
  }
}