import { Game } from './game/Game';
import { LOGICAL_HEIGHT, LOGICAL_WIDTH } from './game/config';

function must<T extends Element>(selector: string): T {
  const el = document.querySelector(selector);
  if (!el) throw new Error(`Missing required element: ${selector}`);
  return el as T;
}

const canvas = must<HTMLCanvasElement>('#game-canvas');
const stage = must<HTMLElement>('#stage');
const game = new Game(canvas);

// Debug/testing hook: lets the console (and automated verification) inspect
// or drive the running game.
(window as unknown as { __neonDrift: Game }).__neonDrift = game;

/**
 * Fits the fixed 480x800 logical playfield into the viewport while keeping
 * the aspect ratio, so gameplay behaves identically on every screen size.
 * The backing store is scaled by devicePixelRatio for crisp rendering.
 */
function resize(): void {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const availW = Math.max(window.innerWidth - 16, 200);
  const availH = Math.max(window.innerHeight - 16, 200);
  const scale = Math.min(availW / LOGICAL_WIDTH, availH / LOGICAL_HEIGHT);

  const cssW = Math.floor(LOGICAL_WIDTH * scale);
  const cssH = Math.floor(LOGICAL_HEIGHT * scale);

  stage.style.width = `${cssW}px`;
  stage.style.height = `${cssH}px`;
  canvas.style.width = `${cssW}px`;
  canvas.style.height = `${cssH}px`;
  canvas.width = Math.round(cssW * dpr);
  canvas.height = Math.round(cssH * dpr);

  game.setViewport(canvas.width, canvas.height);
}

window.addEventListener('resize', resize);
resize();

// Pause + silence when the tab goes to the background; the loop also clamps
// delta time, so returning to the tab never fast-forwards the simulation.
// Audio stays suspended until the next user gesture (the unlock listeners),
// so nothing ever plays or auto-resumes while the tab is hidden.
document.addEventListener('visibilitychange', () => {
  if (document.hidden) game.autoPause();
});

// Long-press on mobile would open a context menu over the game.
canvas.addEventListener('contextmenu', (e) => e.preventDefault());

// --- audio/teardown lifecycle guarantees ---------------------------------
// pagehide covers tab close, window close and browser quit, and also fires on
// bfcache entry. On bfcache (persisted) we only guarantee silence so the page
// can be restored intact; on a real leave we tear the game down completely.
window.addEventListener('pagehide', (event) => {
  if (event.persisted) game.silence();
  else game.destroy();
});
// Fallback for flows where pagehide may never run: at minimum guarantee
// silence, so no engine drone or one-shot can outlive the page. (A hard
// teardown here would break bfcache restores on browsers that fire
// beforeunload for bfcache candidates, so pagehide stays the destroy trigger.)
window.addEventListener('beforeunload', () => game.silence());
// Freeze API (Chromium): the page is being frozen or discarded while JS can
// still run. Feature-detected via the onfreeze handler property; best-effort
// like the rest of the lifecycle.
if ('onfreeze' in document) {
  document.addEventListener('freeze', () => game.silence());
}
