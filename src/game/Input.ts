/**
 * Keyboard + touch input.
 *
 * Held movement actions are polled by the game loop; discrete keys
 * (Space / Enter / P / R) are delivered through a command callback.
 */

export type MoveAction = 'left' | 'right' | 'up' | 'down';
export type Command = 'confirm' | 'pause' | 'restart' | 'back';

const MOVE_ACTIONS: readonly MoveAction[] = ['left', 'right', 'up', 'down'];

const KEY_TO_ACTION: Readonly<Record<string, MoveAction>> = {
  ArrowLeft: 'left',
  KeyA: 'left',
  ArrowRight: 'right',
  KeyD: 'right',
  ArrowUp: 'up',
  KeyW: 'up',
  ArrowDown: 'down',
  KeyS: 'down',
};

export class Input {
  private readonly held = new Set<MoveAction>();
  private readonly touchHeld = new Set<MoveAction>();
  private commandHandler: ((cmd: Command) => void) | null = null;
  private readonly disposers: Array<() => void> = [];

  constructor(touchRoot: HTMLElement | null) {
    const onKeyDown = (e: KeyboardEvent): void => {
      const action = KEY_TO_ACTION[e.code];
      if (action) {
        this.held.add(action);
        e.preventDefault();
        return;
      }
      if (e.code === 'Space' || e.code === 'Enter') {
        e.preventDefault();
        if (!e.repeat) this.commandHandler?.('confirm');
        return;
      }
      if (e.code === 'KeyP') {
        if (!e.repeat) this.commandHandler?.('pause');
        return;
      }
      if (e.code === 'KeyR') {
        if (!e.repeat) this.commandHandler?.('restart');
        return;
      }
      if (e.code === 'Escape') {
        if (!e.repeat) this.commandHandler?.('back');
      }
    };

    const onKeyUp = (e: KeyboardEvent): void => {
      const action = KEY_TO_ACTION[e.code];
      if (action) this.held.delete(action);
    };

    // Releasing everything when the window loses focus avoids "stuck keys".
    const releaseAll = (): void => {
      this.held.clear();
      this.touchHeld.clear();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', releaseAll);
    this.disposers.push(
      () => window.removeEventListener('keydown', onKeyDown),
      () => window.removeEventListener('keyup', onKeyUp),
      () => window.removeEventListener('blur', releaseAll),
    );

    if (touchRoot) {
      for (const btn of touchRoot.querySelectorAll<HTMLButtonElement>('[data-action]')) {
        const action = btn.dataset.action as MoveAction | undefined;
        if (!action || !MOVE_ACTIONS.includes(action)) continue;

        const press = (e: PointerEvent): void => {
          e.preventDefault();
          this.touchHeld.add(action);
          btn.setPointerCapture(e.pointerId);
        };
        const release = (e: PointerEvent): void => {
          e.preventDefault();
          this.touchHeld.delete(action);
        };

        btn.addEventListener('pointerdown', press);
        btn.addEventListener('pointerup', release);
        btn.addEventListener('pointercancel', release);
        this.disposers.push(
          () => btn.removeEventListener('pointerdown', press),
          () => btn.removeEventListener('pointerup', release),
          () => btn.removeEventListener('pointercancel', release),
        );
      }
    }
  }

  isDown(action: MoveAction): boolean {
    return this.held.has(action) || this.touchHeld.has(action);
  }

  onCommand(fn: (cmd: Command) => void): void {
    this.commandHandler = fn;
  }

  destroy(): void {
    for (const dispose of this.disposers) dispose();
    this.disposers.length = 0;
    this.commandHandler = null;
  }
}