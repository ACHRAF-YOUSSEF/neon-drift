import { Collectible } from './Collectible';
import { circleRectOverlap, rectsOverlap } from './Collision';
import { AudioSystem } from './Audio';
import {
  BASE_SPEED,
  clamp,
  LANE_COUNT,
  LOGICAL_HEIGHT,
  MAX_SPEED,
  METERS_PER_LEVEL,
  METERS_PER_PX,
  MIN_SPAWN_INTERVAL,
  ORB_INTERVAL_MIN,
  ORB_INTERVAL_MAX,
  ORB_SCORE,
  SCORE_PER_PX,
  SPEED_PER_LEVEL,
  SPEED_SMOOTHING,
  SPAWN_CHECK_Y,
  SPAWN_INTERVAL,
  SPAWN_INTERVAL_PER_LEVEL,
  SPAWN_JITTER_MIN,
  SPAWN_JITTER_MAX,
  rand,
  randInt,
} from './config';
import { Garage } from './Garage';
import { Input, type Command } from './Input';
import { runRewards } from './Economy';
import { Obstacle } from './Obstacle';
import { Player } from './Player';
import { Renderer } from './Renderer';
import { loadSave, saveGame, type SaveData } from './Save';
import { Ui, type AudioPrefsChange } from './Ui';
import type { GameState, OverlayName } from './types';
import { getVehicle, pickTraffic } from './Vehicles';

/**
 * Orchestrates the game: state machine, simulation, spawning and the
 * requestAnimationFrame loop. Rendering is delegated to Renderer, DOM to Ui.
 */
export class Game {
  state: GameState = 'menu';

  private readonly ui: Ui;
  private readonly renderer: Renderer;
  private readonly input: Input;
  private readonly audio = new AudioSystem();
  private readonly player = new Player();

  private readonly obstacles: Obstacle[] = [];
  private readonly collectibles: Collectible[] = [];

  private score = 0;
  private distance = 0;
  private level = 1;
  private worldSpeed = BASE_SPEED;
  private scroll = 0;
  private orbsCollected = 0;
  private runRewarded = false;

  private obstacleTimer = 0;
  private orbTimer = 0;
  private playerAlive = true;
  private prevBoost = false;

  private readonly unlockPointer = (): void => this.audio.unlock();
  private readonly unlockKey = (): void => this.audio.unlock();

  private save: SaveData;
  private best = 0;
  private rafId = 0;
  private lastTs = -1;
  private destroyed = false;

  private readonly garage: Garage;
  /** Which overlay is visible; drives both the UI and keyboard behaviour. */
  private overlay: OverlayName = 'menu';
  /** Where garage/audio screens return to when closed. */
  private overlayReturn: OverlayName = 'menu';

  constructor(canvas: HTMLCanvasElement) {
    this.ui = new Ui({
      onStart: () => this.start(),
      onRestart: () => this.start(),
      onResume: () => this.resume(),
      onOpenGarage: () => {
        this.audio.play('click');
        this.openGarage();
      },
      onOpenAudio: () => {
        this.audio.play('click');
        this.openAudio();
      },
      onCloseOverlay: () => {
        this.audio.play('click');
        this.closeOverlay();
      },
      onToMenu: () => {
        this.audio.play('click');
        this.toMenu();
      },
      onAudioPrefsChange: (change) => this.applyAudioPrefs(change),
    });
    this.renderer = new Renderer(canvas);
    this.input = new Input(document.getElementById('touch-controls'));
    this.input.onCommand((cmd) => this.handleCommand(cmd));

    this.save = loadSave();
    this.best = this.save.best;
    this.player.configure(this.save.selected);
    this.audio.setPrefs(this.save.audio);
    // Browsers only allow an AudioContext after a user gesture.
    window.addEventListener('pointerdown', this.unlockPointer);
    window.addEventListener('keydown', this.unlockKey);

    this.garage = new Garage({
      purchase: (id) => this.purchaseVehicle(id),
      select: (id) => this.selectVehicle(id),
      isOwned: (id) => this.save.owned.includes(id),
      getBalance: () => this.save.credits,
      getSelectedId: () => this.save.selected,
      sound: (name) => this.audio.play(name),
      onSelectionChanged: () => {},
      onBack: () => this.closeOverlay(),
    });

    this.ui.setBest(this.best);
    this.ui.setCredits(this.save.credits);
    this.ui.setAudioPrefs(this.save.audio);
    this.setOverlay('menu');

    this.rafId = requestAnimationFrame(this.loop);
  }

  // ---------------------------------------------------------------- public API

  setViewport(width: number, height: number): void {
    this.renderer.setViewport(width, height);
  }

  get credits(): number {
    return this.save.credits;
  }

  get ownedVehicles(): readonly string[] {
    return this.save.owned;
  }

  get selectedVehicle(): string {
    return this.save.selected;
  }

  /** Debug/testing access to the save blob. */
  get saveData(): SaveData {
    return this.save;
  }

  start(): void {
    if (this.destroyed) return;
    this.score = 0;
    this.distance = 0;
    this.level = 1;
    this.worldSpeed = BASE_SPEED;
    this.obstacles.length = 0;
    this.collectibles.length = 0;
    this.orbsCollected = 0;
    this.runRewarded = false;
    this.player.reset();
    this.playerAlive = true;
    this.obstacleTimer = 0.9;
    this.orbTimer = 2.0;
    this.renderer.clearParticles();
    this.setState('playing');
    this.audio.play('startup');
  }

  pause(): void {
    if (this.state === 'playing') {
      this.setState('paused');
      this.audio.play('pause');
    }
  }

  resume(): void {
    if (this.state === 'paused') {
      this.setState('playing');
      this.audio.play('click');
    }
  }

  /**
   * Called when the tab is hidden: pause the sim (avoids a huge delta on
   * return) and guarantee audio silence — the context is suspended and new
   * playback is blocked. Audio only returns on the next user gesture, via the
   * unlock listeners; nothing resumes in the background.
   */
  autoPause(): void {
    this.pause();
    this.audio.suspend();
  }

  /** Bfcache entry / page freeze: same silence guarantee, page stays restorable. */
  silence(): void {
    this.autoPause();
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    cancelAnimationFrame(this.rafId);
    window.removeEventListener('pointerdown', this.unlockPointer);
    window.removeEventListener('keydown', this.unlockKey);
    this.audio.dispose();
    this.garage.close();
    this.input.destroy();
  }

  // ---------------------------------------------------------------- internals

  private setState(state: GameState): void {
    this.state = state;
    if (state !== 'playing') this.audio.stopEngine();
    this.setOverlay(state === 'playing' ? 'none' : state);
  }

  /** Single place that decides which overlay is on screen. */
  private setOverlay(name: OverlayName): void {
    this.overlay = name;
    this.ui.setOverlay(name);
  }

  private openGarage(): void {
    if (this.overlay === 'garage') return;
    if (this.overlay === 'menu' || this.overlay === 'gameover') {
      this.overlayReturn = this.overlay;
    }
    this.setOverlay('garage');
    this.garage.open();
  }

  private openAudio(): void {
    if (this.overlay === 'audio') return;
    this.overlayReturn = this.overlay;
    this.setOverlay('audio');
  }

  private closeOverlay(): void {
    if (this.overlay !== 'garage' && this.overlay !== 'audio') return;
    this.garage.close();
    this.setOverlay(this.overlayReturn);
  }

  /** Leave a run entirely and show the main menu. */
  private toMenu(): void {
    this.obstacles.length = 0;
    this.collectibles.length = 0;
    this.renderer.clearParticles();
    this.playerAlive = true;
    this.garage.close();
    this.setState('menu');
  }

  /** Buys a locked vehicle with credits; false when not allowed. */
  private purchaseVehicle(id: string): boolean {
    const v = getVehicle(id);
    if (this.save.owned.includes(v.id)) return false;
    if (this.save.credits < v.price) return false;
    this.save.credits -= v.price;
    this.save.owned.push(v.id);
    this.save.selected = v.id; // purchased cars are ready to drive at once
    saveGame(this.save);
    this.player.configure(v.id);
    this.ui.setCredits(this.save.credits);
    return true;
  }

  private selectVehicle(id: string): void {
    if (!this.save.owned.includes(id)) return;
    this.save.selected = id;
    saveGame(this.save);
    this.player.configure(id);
  }

  private applyAudioPrefs(change: AudioPrefsChange): void {
    const audio = this.save.audio;
    if (change.master !== undefined) audio.master = clamp(change.master, 0, 1);
    if (change.sfx !== undefined) audio.sfx = change.sfx;
    if (change.engine !== undefined) audio.engine = change.engine;
    if (change.muted !== undefined) audio.muted = change.muted;
    saveGame(this.save);
    this.audio.setPrefs(this.save.audio);
  }

  private handleCommand(cmd: Command): void {
    // While the garage or audio panel is open, keyboard input must not leak
    // into the game underneath — Escape (back) is the only way out.
    if (this.overlay === 'garage' || this.overlay === 'audio') {
      if (cmd === 'back') this.closeOverlay();
      return;
    }
    switch (cmd) {
      case 'confirm':
        if (this.state === 'menu' || this.state === 'gameover') this.start();
        else if (this.state === 'playing') this.pause();
        else this.resume();
        break;
      case 'pause':
        if (this.state === 'playing') this.pause();
        else if (this.state === 'paused') this.resume();
        break;
      case 'restart':
        if (this.state !== 'menu') this.start();
        break;
      case 'back':
        if (this.state === 'paused') this.resume();
        break;
    }
  }

  private loop = (ts: number): void => {
    if (this.destroyed) return;

    // Clamp delta so a background tab or a long GC pause never teleports
    // entities across the screen.
    const dt = this.lastTs < 0 ? 0 : Math.min((ts - this.lastTs) / 1000, 0.05);
    this.lastTs = ts;

    if (this.state === 'playing') {
      this.update(dt);
    } else if (this.state === 'menu') {
      // Ambient road scroll behind the menu.
      this.scroll += BASE_SPEED * 0.55 * dt;
    }

    if (this.state !== 'paused') this.renderer.updateParticles(dt);
    this.render(dt);

    if (this.state !== 'menu') {
      this.ui.updateHud({
        score: Math.floor(this.score),
        distance: Math.floor(this.distance),
        speedKmh: Math.round(this.worldSpeed * METERS_PER_PX * 3.6),
        best: this.best,
        level: this.level,
      });
    }

    this.rafId = requestAnimationFrame(this.loop);
  };

  private update(dt: number): void {
    // World speed: difficulty baseline plus player throttle, scaled by the
    // selected vehicle's top-speed and braking stats.
    const base = Math.min(MAX_SPEED, BASE_SPEED + (this.level - 1) * SPEED_PER_LEVEL);
    let target = base;
    if (this.input.isDown('up')) target = base * this.player.boostMultiplier;
    else if (this.input.isDown('down')) target = base * this.player.brakeMultiplier;
    this.worldSpeed += (target - this.worldSpeed) * Math.min(1, dt * SPEED_SMOOTHING);
    this.audio.updateEngine(this.worldSpeed / MAX_SPEED);
    const boosting = this.input.isDown('up');
    if (boosting && !this.prevBoost) this.audio.play('boost');
    this.prevBoost = boosting;

    this.player.update(dt, this.input.isDown('left'), this.input.isDown('right'));
    this.scroll += this.worldSpeed * dt;

    this.distance += this.worldSpeed * dt * METERS_PER_PX;
    this.level = 1 + Math.floor(this.distance / METERS_PER_LEVEL);
    this.score += this.worldSpeed * dt * SCORE_PER_PX;

    // Spawning.
    this.obstacleTimer -= dt;
    if (this.obstacleTimer <= 0) {
      this.spawnObstacle();
      const interval = Math.max(
        MIN_SPAWN_INTERVAL,
        SPAWN_INTERVAL - (this.level - 1) * SPAWN_INTERVAL_PER_LEVEL,
      );
      this.obstacleTimer = interval * rand(SPAWN_JITTER_MIN, SPAWN_JITTER_MAX);
    }
    this.orbTimer -= dt;
    if (this.orbTimer <= 0) {
      this.spawnOrb();
      this.orbTimer = rand(ORB_INTERVAL_MIN, ORB_INTERVAL_MAX);
    }

    this.renderer.emitTrail(
      dt,
      this.player.x,
      this.player.y + this.player.height - 4,
      this.input.isDown('up'),
      this.worldSpeed,
    );

    // Obstacles: move, cull, collide.
    const playerBox = this.player.hitbox();
    for (let i = this.obstacles.length - 1; i >= 0; i--) {
      const o = this.obstacles[i];
      o.update(dt, this.worldSpeed);
      if (o.y > LOGICAL_HEIGHT + 60) {
        this.obstacles.splice(i, 1);
        continue;
      }
      if (rectsOverlap(playerBox, o.hitbox())) {
        this.gameOver();
        return;
      }
    }

    // Collectibles: move, cull, collect.
    for (let i = this.collectibles.length - 1; i >= 0; i--) {
      const c = this.collectibles[i];
      c.update(dt, this.worldSpeed);
      if (c.y > LOGICAL_HEIGHT + 40) {
        this.collectibles.splice(i, 1);
        continue;
      }
      if (circleRectOverlap(c.x, c.y, c.radius + 6, playerBox)) {
        this.collectibles.splice(i, 1);
        this.score += ORB_SCORE;
        this.orbsCollected++;
        this.audio.play('orb');
        this.renderer.burst(c.x, c.y, 'cyan', 16);
        this.renderer.shake(2, 0.12);
      }
    }
  }

  /**
   * Spawns one obstacle while guaranteeing the road never fully blocks:
   * at least one lane must stay open in the spawn zone.
   */
  private spawnObstacle(): void {
    const occupied = new Set<number>();
    for (const o of this.obstacles) {
      if (o.y < SPAWN_CHECK_Y) occupied.add(o.lane);
    }
    const freeLanes: number[] = [];
    for (let lane = 0; lane < LANE_COUNT; lane++) {
      if (!occupied.has(lane)) freeLanes.push(lane);
    }
    if (freeLanes.length <= 1) return; // keep the last escape lane open

    const lane = freeLanes[randInt(freeLanes.length)];
    this.obstacles.push(new Obstacle(lane, pickTraffic(), rand(-30, 10)));
  }

  private spawnOrb(): void {
    const blocked = new Set<number>();
    for (const o of this.obstacles) if (o.y < 340) blocked.add(o.lane);
    for (const c of this.collectibles) if (c.y < 340) blocked.add(c.lane);

    const freeLanes: number[] = [];
    for (let lane = 0; lane < LANE_COUNT; lane++) {
      if (!blocked.has(lane)) freeLanes.push(lane);
    }
    if (freeLanes.length === 0) return;

    this.collectibles.push(new Collectible(freeLanes[randInt(freeLanes.length)], rand(-20, 0)));
  }

  private gameOver(): void {
    this.playerAlive = false;
    this.renderer.explode(this.player.x, this.player.y + this.player.height / 2);
    this.renderer.shake(9, 0.45);

    const finalScore = Math.floor(this.score);
    const isNewBest = finalScore > this.best;
    if (isNewBest) {
      this.best = finalScore;
      this.save.best = finalScore;
    }

    // Grant run credits exactly once per completed run.
    const rewards = runRewards(finalScore, this.distance, this.orbsCollected);
    if (!this.runRewarded) {
      this.runRewarded = true;
      this.save.credits = Math.max(0, this.save.credits + rewards.credits);
    }
    saveGame(this.save);

    this.audio.play('collision');
    this.audio.play('gameover', 0.55);
    this.setState('gameover');
    this.ui.setBest(this.best);
    this.ui.setCredits(this.save.credits);
    this.ui.showGameOver({
      score: rewards.score,
      distance: rewards.distance,
      best: this.best,
      isNewBest,
      orbs: rewards.orbs,
      creditsEarned: rewards.credits,
      creditsBalance: this.save.credits,
    });
  }

  private render(dt: number): void {
    const r = this.renderer;
    r.beginFrame(dt);
    r.drawBackground();
    r.drawRoad(this.scroll);
    for (const c of this.collectibles) r.drawOrb(c);
    for (const o of this.obstacles) r.drawObstacle(o);
    if (this.state !== 'menu' && this.playerAlive) {
      r.drawPlayer(this.player, this.input.isDown('up'), this.input.isDown('down'));
    }
    r.drawParticles();
  }
}