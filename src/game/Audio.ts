/**
 * Centralised procedural Web Audio system: a speed-reactive engine drone plus
 * one-shot sound effects, all synthesised at runtime — no audio assets.
 *
 * Lifecycle (one owner, one AudioContext, every source tracked):
 *   initialize()  — create/resume the context; must run inside a user gesture.
 *   play()/updateEngine() — fire one-shots and drive the engine drone.
 *   stopEngine()  — graceful engine fade (pause, menu, game over, prefs off).
 *   stopAll()     — force-stop every tracked source (engine + one-shots).
 *   suspend()     — tab hidden / bfcache entry / freeze: stopAll(), suspend the
 *                   context and block all new playback until resume().
 *   resume()      — user gesture: un-block and resume the context. Continuous
 *                   sound never restarts on its own — only updateEngine() from
 *                   the game loop brings the drone back, with gameplay.
 *   dispose()     — permanent teardown (page close): idempotent, disconnects
 *                   everything and closes the context; nothing can play after.
 *
 * Every scheduled source node is registered in `sources` so teardown can
 * hard-stop it even while it is queued for the future. The context is created
 * at most once per system lifetime, and the whole system degrades to silent
 * no-ops if Web Audio is unavailable or throws, never interrupting gameplay.
 */

import type { AudioPrefs } from './Save';

export type SfxName =
  | 'click'
  | 'startup'
  | 'orb'
  | 'collision'
  | 'boost'
  | 'purchase'
  | 'unlock'
  | 'error'
  | 'gameover'
  | 'pause';

interface EngineRig {
  osc: OscillatorNode;
  sub: OscillatorNode;
  filter: BiquadFilterNode;
  gain: GainNode;
  /** True once hardStopEngine() killed this rig; guards double teardown. */
  stopped: boolean;
}

const DEFAULT_PREFS: AudioPrefs = { master: 0.7, sfx: true, engine: true, muted: false };

export class AudioSystem {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private engine: EngineRig | null = null;
  private engineRatio = 0;
  private prefs: AudioPrefs = { ...DEFAULT_PREFS };
  /** Every live source node (engine oscillators + one-shot voices). */
  private readonly sources = new Set<AudioScheduledSourceNode>();
  /** Set by suspend(): blocks new scheduling until resume()/initialize(). */
  private silenced = false;
  /** Set by dispose(): permanent — no context will ever be created again. */
  private dead = false;

  /** True once dispose() ran; the system can never play again. */
  get disposed(): boolean {
    return this.dead;
  }

  /** True while background playback is blocked (tab hidden / frozen). */
  get isSilenced(): boolean {
    return this.silenced;
  }

  /** Live tracked source nodes — leak/duplication probe for tests. */
  get liveSourceCount(): number {
    return this.sources.size;
  }

  /** Create/resume the context. Must be called from a user gesture. */
  initialize(): void {
    if (this.dead) return;
    try {
      if (!this.ctx) {
        const Ctor =
          window.AudioContext ??
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!Ctor) {
          this.dead = true;
          return;
        }
        this.ctx = new Ctor();
        this.master = this.ctx.createGain();
        this.master.connect(this.ctx.destination);
        this.applyMaster();
        this.makeNoise();
      }
      this.silenced = false;
      if (this.ctx.state === 'suspended') void this.ctx.resume().catch(() => undefined);
    } catch {
      this.dead = true;
    }
  }

  /** Alias for initialize(), kept for the gesture-unlock call sites. */
  unlock(): void {
    this.initialize();
  }

  setPrefs(prefs: AudioPrefs): void {
    this.prefs = { ...prefs };
    this.applyMaster();
    if (this.engine && this.ctx) {
      this.applyEngineLevels(this.ctx.currentTime);
    }
  }

  /**
   * Drive the engine drone. `ratio` is world speed normalised to the max
   * speed; the drone pitch, filter and volume all follow it.
   */
  updateEngine(ratio: number): void {
    if (this.dead || this.silenced || !this.ctx || !this.master) return;
    if (!this.prefs.engine || this.prefs.muted) {
      this.stopEngine();
      return;
    }
    this.engineRatio = Math.max(0, Math.min(1, ratio));
    this.startEngine();
    if (!this.engine) return;
    try {
      const t = this.ctx.currentTime;
      const { osc, sub, filter, gain } = this.engine;
      const freq = 52 + this.engineRatio * 248;
      osc.frequency.setTargetAtTime(freq, t, 0.06);
      sub.frequency.setTargetAtTime(freq * 0.5 + 3, t, 0.06);
      filter.frequency.setTargetAtTime(240 + this.engineRatio * 2600, t, 0.08);
      gain.gain.setTargetAtTime(0.035 + this.engineRatio * 0.075, t, 0.08);
    } catch {
      this.dead = true;
    }
  }

  /** Ensure the engine drone exists. Idempotent: at most one rig, ever. */
  startEngine(): void {
    if (this.dead || this.silenced || !this.ctx || !this.master) return;
    if (!this.prefs.engine || this.prefs.muted) return;
    try {
      if (!this.engine) this.engine = this.buildEngine();
    } catch {
      this.dead = true;
    }
  }

  /** Graceful engine stop (game pause, menu, game over, engine prefs off). */
  stopEngine(): void {
    const rig = this.engine;
    if (!rig || !this.ctx) return;
    this.engine = null;
    const t = this.ctx.currentTime;
    try {
      rig.gain.gain.setTargetAtTime(0.0001, t, 0.05);
      rig.osc.stop(t + 0.3);
      rig.sub.stop(t + 0.3);
    } catch {
      /* already stopped */
    }
  }

  /** Fire a one-shot effect. `delay` schedules it a little later in seconds. */
  play(name: SfxName, delay = 0): void {
    if (this.dead || this.silenced || !this.ctx || !this.master) return;
    // Never queue into a suspended context: sounds scheduled while the tab is
    // hidden would otherwise blast the moment it becomes visible again.
    if (this.ctx.state !== 'running') return;
    if (this.prefs.muted || !this.prefs.sfx) return;
    try {
      const t0 = this.ctx.currentTime + Math.max(0, delay);
      switch (name) {
        case 'click':
          this.tone('square', 720, 520, t0, 0.06, 0.1);
          break;
        case 'startup':
          this.tone('sawtooth', 70, 240, t0, 0.45, 0.14);
          this.tone('square', 140, 480, t0, 0.4, 0.05);
          break;
        case 'orb':
          this.tone('sine', 950, 1500, t0, 0.12, 0.13);
          this.tone('sine', 1900, 2500, t0 + 0.03, 0.1, 0.07);
          break;
        case 'collision':
          this.noiseBurst(t0, 0.35, 0.28, 1100, 140);
          this.tone('sawtooth', 170, 48, t0, 0.4, 0.16);
          break;
        case 'boost':
          this.tone('sawtooth', 150, 620, t0, 0.35, 0.11);
          this.tone('sawtooth', 226, 930, t0, 0.35, 0.05);
          break;
        case 'purchase':
          this.tone('square', 523, 523, t0, 0.09, 0.11);
          this.tone('square', 784, 784, t0 + 0.1, 0.12, 0.11);
          break;
        case 'unlock':
          [523, 659, 784, 1047].forEach((f, i) => {
            this.tone('square', f, f, t0 + i * 0.08, 0.1, 0.1);
          });
          break;
        case 'error':
          this.tone('square', 170, 120, t0, 0.14, 0.12);
          this.tone('square', 150, 100, t0 + 0.16, 0.16, 0.12);
          break;
        case 'gameover':
          [392, 311, 233, 155].forEach((f, i) => {
            this.tone('triangle', f, f * 0.94, t0 + i * 0.16, 0.24, 0.13);
          });
          break;
        case 'pause':
          this.tone('sine', 620, 320, t0, 0.16, 0.1);
          break;
      }
    } catch {
      /* audio must never break gameplay */
    }
  }

  /** Alias for play(), kept for the centralized-API naming. */
  playSound(name: SfxName, delay = 0): void {
    this.play(name, delay);
  }

  /**
   * Force-stop every live source (engine rig + scheduled one-shots), even
   * ones queued for the future. The context stays open; use suspend() or
   * dispose() to also block new playback. Idempotent.
   */
  stopAll(): void {
    this.hardStopEngine();
    const t = this.ctx ? this.ctx.currentTime : 0;
    for (const src of this.sources) {
      // stop(now) also cancels sources whose start() is still in the future —
      // per spec they never fire once stopped before their start time.
      try {
        src.stop(t);
      } catch {
        /* already stopped or context closed */
      }
      try {
        (src as AudioNode).disconnect();
      } catch {
        /* best effort */
      }
    }
    this.sources.clear();
  }

  /**
   * Tab hidden, bfcache entry or page freeze: hard-stop everything, suspend
   * the context and block new playback until resume(). Idempotent.
   */
  suspend(): void {
    if (this.dead) return;
    this.stopAll();
    this.silenced = true;
    if (this.ctx && this.ctx.state === 'running') {
      void this.ctx.suspend().catch(() => undefined);
    }
  }

  /**
   * User gesture: un-block playback and resume the context. Does NOT restart
   * the engine drone by itself — updateEngine() from the game loop does that,
   * so continuous audio only returns together with gameplay. Idempotent.
   */
  resume(): void {
    if (this.dead || !this.ctx) return;
    this.silenced = false;
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => undefined);
    }
  }

  /**
   * Permanent teardown for page close / navigation. Idempotent: repeated
   * calls are safe, and after it nothing can be scheduled or played again.
   */
  dispose(): void {
    if (this.dead) return;
    this.dead = true;
    this.silenced = true;
    this.stopAll();
    const ctx = this.ctx;
    this.ctx = null;
    this.master = null;
    this.noise = null;
    if (ctx && ctx.state !== 'closed') {
      void ctx.close().catch(() => undefined);
    }
  }

  /** Alias for dispose(), kept for existing call sites. */
  destroy(): void {
    this.dispose();
  }

  // ------------------------------------------------------------------ internals

  /** Immediately kill the engine rig: no ramp, no pending stop, disconnected. */
  private hardStopEngine(): void {
    const rig = this.engine;
    this.engine = null;
    if (!rig || rig.stopped) return;
    rig.stopped = true;
    const t = this.ctx ? this.ctx.currentTime : 0;
    try {
      rig.gain.gain.cancelScheduledValues(t);
      rig.gain.gain.setValueAtTime(0, t);
      rig.osc.stop(t);
      rig.sub.stop(t);
    } catch {
      /* context closed or sources already stopped */
    }
    try {
      rig.osc.disconnect();
      rig.sub.disconnect();
      rig.filter.disconnect();
      rig.gain.disconnect();
    } catch {
      /* best effort */
    }
    this.sources.delete(rig.osc);
    this.sources.delete(rig.sub);
  }

  private applyMaster(): void {
    if (!this.master || !this.ctx) return;
    const level = this.prefs.muted ? 0 : this.prefs.master;
    this.master.gain.setTargetAtTime(level, this.ctx.currentTime, 0.03);
  }

  private makeNoise(): void {
    if (!this.ctx) return;
    const len = Math.floor(this.ctx.sampleRate * 0.5);
    const buffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    this.noise = buffer;
  }

  private buildEngine(): EngineRig {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    const sub = ctx.createOscillator();
    sub.type = 'sawtooth';
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = 4;
    const gain = ctx.createGain();
    gain.gain.value = 0.0001;
    osc.connect(filter);
    sub.connect(filter);
    filter.connect(gain);
    gain.connect(this.master!);
    osc.onended = () => {
      this.sources.delete(osc);
    };
    sub.onended = () => {
      this.sources.delete(sub);
    };
    this.sources.add(osc);
    this.sources.add(sub);
    osc.start();
    sub.start();
    return { osc, sub, filter, gain, stopped: false };
  }

  private applyEngineLevels(t: number): void {
    if (!this.engine) return;
    const active = this.prefs.engine && !this.prefs.muted;
    this.engine.gain.gain.setTargetAtTime(
      active ? 0.035 + this.engineRatio * 0.075 : 0.0001,
      t,
      0.05,
    );
  }

  /** One enveloped oscillator voice. */
  private tone(
    type: OscillatorType,
    from: number,
    to: number,
    t0: number,
    dur: number,
    peak: number,
  ): void {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(from, t0);
    if (to !== from) osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), t0 + dur);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(peak, t0 + Math.min(0.015, dur * 0.2));
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(gain);
    gain.connect(this.master!);
    osc.onended = () => {
      this.sources.delete(osc);
      try {
        gain.disconnect();
      } catch {
        /* best effort */
      }
    };
    this.sources.add(osc);
    osc.start(t0);
    osc.stop(t0 + dur + 0.05);
  }

  /** Filtered white-noise burst (crashes, skids). */
  private noiseBurst(
    t0: number,
    dur: number,
    peak: number,
    fromHz: number,
    toHz: number,
  ): void {
    const ctx = this.ctx!;
    if (!this.noise) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(fromHz, t0);
    filter.frequency.exponentialRampToValueAtTime(Math.max(40, toHz), t0 + dur);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(peak, t0 + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.master!);
    src.onended = () => {
      this.sources.delete(src);
      try {
        src.disconnect();
        filter.disconnect();
        gain.disconnect();
      } catch {
        /* best effort */
      }
    };
    this.sources.add(src);
    src.start(t0);
    src.stop(t0 + dur + 0.05);
  }
}