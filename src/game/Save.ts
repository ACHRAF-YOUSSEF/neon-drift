/**
 * Persistent player data: best score, credits, owned/selected vehicle and
 * audio preferences.
 *
 * The save is versioned and self-healing: missing keys, corrupted JSON,
 * out-of-range values and unknown vehicle ids all fall back to safe
 * defaults. Legacy best scores (v1 key, plain number) are migrated.
 */

import { SAVE_KEY, STORAGE_KEY } from './config';
import { getVehicle, STARTER_ID, VEHICLES } from './Vehicles';

export interface AudioPrefs {
  /** 0..1 master volume. */
  master: number;
  /** Sound effects on/off. */
  sfx: boolean;
  /** Engine loop on/off. */
  engine: boolean;
  /** Global mute. */
  muted: boolean;
}

export interface SaveData {
  version: 2;
  best: number;
  credits: number;
  owned: string[];
  selected: string;
  audio: AudioPrefs;
}

const DEFAULT_AUDIO: AudioPrefs = { master: 0.7, sfx: true, engine: true, muted: false };

const VALID_IDS = new Set(VEHICLES.map((v) => v.id));

function finiteInt(value: unknown, min: number, fallback: number): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.floor(n));
}

function clamp01(value: unknown, fallback: number): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(1, Math.max(0, n));
}

function bool(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

export function defaultSave(): SaveData {
  return {
    version: 2,
    best: 0,
    credits: 0,
    owned: [STARTER_ID],
    selected: STARTER_ID,
    audio: { ...DEFAULT_AUDIO },
  };
}

/** Migrate the legacy plain-number best score, if present. */
function legacyBest(): number {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw === null) return 0;
    return Math.max(0, Math.floor(Number(raw)) || 0);
  } catch {
    return 0;
  }
}

export function loadSave(): SaveData {
  const data = defaultSave();
  data.best = legacyBest();

  let parsed: unknown = null;
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (raw !== null) parsed = JSON.parse(raw);
  } catch {
    parsed = null; // corrupted JSON -> defaults
  }

  if (parsed !== null && typeof parsed === 'object') {
    const p = parsed as Partial<SaveData> & Record<string, unknown>;

    data.best = Math.max(data.best, finiteInt(p.best, 0, 0));
    data.credits = finiteInt(p.credits, 0, 0);

    if (Array.isArray(p.owned)) {
      const owned = p.owned.filter((id): id is string => typeof id === 'string' && VALID_IDS.has(id));
      if (!owned.includes(STARTER_ID)) owned.unshift(STARTER_ID);
      data.owned = owned;
    }

    if (typeof p.selected === 'string' && VALID_IDS.has(p.selected) && data.owned.includes(p.selected)) {
      data.selected = p.selected;
    }

    const audio = p.audio as Partial<AudioPrefs> | undefined;
    if (audio !== null && typeof audio === 'object') {
      data.audio = {
        master: clamp01(audio.master, DEFAULT_AUDIO.master),
        sfx: bool(audio.sfx, DEFAULT_AUDIO.sfx),
        engine: bool(audio.engine, DEFAULT_AUDIO.engine),
        muted: bool(audio.muted, DEFAULT_AUDIO.muted),
      };
    }
  }

  // The selected vehicle must always be owned (catalog may have changed).
  if (!data.owned.includes(data.selected)) data.selected = STARTER_ID;
  // getVehicle() also guards against ids unknown to the renderer.
  getVehicle(data.selected);

  return data;
}

export function saveGame(data: SaveData): void {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(data));
    // Keep the legacy key in sync so older builds still show the best score.
    localStorage.setItem(STORAGE_KEY, String(data.best));
  } catch {
    // Storage unavailable: progress stays in memory for this session only.
  }
}