// Save and progression. Everything the player keeps between sessions lives in
// one versioned object in localStorage. Storage can be unavailable (private
// windows, embedded previews), so every access is guarded and the game runs
// fine without it.
//
// The unlock tables below are groundwork for Phase 4 (districts, characters,
// bikes). They are tracked now so coins earned in the prototype count later,
// but no unlock screens exist yet.

import { DEFAULT_BINDINGS, type Bindings } from '../input/InputManager';

const KEY = 'powderpanic.save.v1';

export type QualitySetting = 'auto' | 'low' | 'medium' | 'high';

export interface Settings {
  sound: boolean;
  quality: QualitySetting;
  swipe: number;            // swipe sensitivity multiplier
  bindings: Bindings;
  hintsShown: number;       // how many runs have shown the control hints
  models: boolean;          // use 3D models (the generated rider, Blender props) where they exist
  music: boolean;           // the music track (or the fallback beat)
  musicQuiet: boolean;      // play the music at under half level
  speedFx: boolean;         // speed lines, camera tremble and flickering screen edges (off = calmer picture)
  vibration?: boolean;      // the controller and phone shake as the avalanche closes in (0.2.0; missing = on)
  name: string;             // the initials last entered on the leaderboard ('' until the first time)
  district: string;         // the district a ride starts in (one that has been reached); 'camden' until another is chosen
}

/** One line of the leaderboard (0.13.0). */
export interface BoardEntry { name: string; score: number; distance: number; at: number; house?: boolean; }

export const BOARD_SIZE = 10;
/** Initials are three characters from this set, as on an arcade cabinet. */
export const NAME_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';

/**
 * The scores the table starts with, so that there is something to beat from the first run: the mountain's own
 * cast (the yeti nobody has seen, the yaks, the monks, the snow leopard and the little birds). The lowest is
 * within reach of a first run; the top two are only beaten by riding all the way down to base camp.
 */
export const HOUSE_SCORES: BoardEntry[] = ([
  ['YTI', 70000, 3200], ['YAK', 55000, 2600], ['MNK', 40000, 2000], ['LEO', 30000, 1600], ['GUI', 22000, 1250],
  ['GOT', 15000, 950], ['DOG', 9000, 650], ['HAR', 5000, 420], ['OWL', 2500, 250], ['PIK', 1000, 120],
] as [string, number, number][]).map(([name, score, distance]) => ({ name, score, distance, at: 0, house: true }));

/** Initials as the table shows them: three characters, capitals and digits only. */
export function cleanName(raw: unknown): string {
  const s = String(raw ?? '').toUpperCase().split('').filter(c => NAME_CHARS.includes(c)).join('').slice(0, 3);
  return s.length === 3 ? s : s.padEnd(3, 'A');
}

export interface SaveData {
  version: 1;
  best: { score: number; distance: number; coins: number; multiplier: number; time: number };
  totals: { runs: number; coins: number; distance: number; tricks: number; completed: number };
  wallet: number;           // coins available to spend (Phase 4)
  board: BoardEntry[];      // the player's own lines on the leaderboard, best first (house scores are added when it is shown)
  unlocked: { districts: string[]; characters: string[]; bikes: string[] };
  settings: Settings;
}

/**
 * The districts, in the order the ride passes through them (0.15.0). Each is unlocked the first time a ride
 * reaches it, and a ride can then be started there. Characters and bikes are groundwork for later.
 */
export const PROGRESSION = {
  districts: [
    { id: 'camden', name: 'Camden' },
    { id: 'city', name: 'The City' },
    { id: 'southbank', name: 'South Bank' },
    { id: 'soho', name: 'Soho' },
  ],
  characters: [{ id: 'rider_01', name: 'Rider', coins: 0 }],
  bikes: [{ id: 'bmx_red', name: 'Red BMX', coins: 0 }],
};

function defaults(): SaveData {
  return {
    version: 1,
    best: { score: 0, distance: 0, coins: 0, multiplier: 1, time: 0 },
    totals: { runs: 0, coins: 0, distance: 0, tricks: 0, completed: 0 },
    wallet: 0,
    board: [],
    unlocked: { districts: ['camden'], characters: ['rider_01'], bikes: ['bmx_red'] },
    settings: { sound: true, quality: 'auto', swipe: 1, bindings: structuredClone(DEFAULT_BINDINGS), hintsShown: 0, models: true, music: true, musicQuiet: false, speedFx: true, name: '', district: 'camden' },
  };
}

export interface RunResult { score: number; distance: number; coins: number; tricks: number; multiplier: number; topSpeed?: number; smashes?: number; completed?: boolean; time?: number; }

export class SaveSystem {
  data: SaveData = defaults();
  available = true;

  load(): void {
    try {
      const raw = localStorage.getItem(KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Partial<SaveData>;
      const d = defaults();
      this.data = {
        ...d, ...parsed,
        best: { ...d.best, ...parsed.best },
        totals: { ...d.totals, ...parsed.totals },
        unlocked: { ...d.unlocked, ...parsed.unlocked },
        settings: { ...d.settings, ...parsed.settings, bindings: { ...d.settings.bindings, ...parsed.settings?.bindings } },
      };
      // the leaderboard: keep only well-formed lines; a save from before 0.13.0 has none, so its best run goes on
      const lines = Array.isArray(parsed.board) ? parsed.board : null;
      this.data.board = lines
        ? lines.filter(e => e && Number.isFinite(e.score) && e.score > 0).map(e => ({ name: cleanName(e.name), score: Math.floor(e.score), distance: Math.floor(Number(e.distance) || 0), at: Number(e.at) || 0 }))
        : this.data.best.score > 0 ? [{ name: 'YOU', score: Math.floor(this.data.best.score), distance: Math.floor(this.data.best.distance), at: 0 }] : [];
      this.data.board.sort((a, b) => b.score - a.score);
      this.data.board.length = Math.min(this.data.board.length, BOARD_SIZE);
      if (this.data.settings.name) this.data.settings.name = cleanName(this.data.settings.name);
    } catch {
      this.available = false;
    }
  }

  save(): void {
    try { localStorage.setItem(KEY, JSON.stringify(this.data)); }
    catch { this.available = false; }
  }

  /** Fold a finished run into the save. Returns which records were beaten. */
  recordRun(r: RunResult): { newBestScore: boolean; newBestDistance: boolean; newBestTime: boolean } {
    const b = this.data.best, t = this.data.totals;
    const newBestScore = r.score > b.score, newBestDistance = r.distance > b.distance;
    // the quickest ride down to base camp
    const newBestTime = !!r.completed && !!r.time && (b.time <= 0 || r.time < b.time);
    if (newBestTime) b.time = r.time!;
    if (r.completed) t.completed++;
    b.score = Math.max(b.score, r.score);
    b.distance = Math.max(b.distance, r.distance);
    b.coins = Math.max(b.coins, r.coins);
    b.multiplier = Math.max(b.multiplier, r.multiplier);
    t.runs++; t.coins += r.coins; t.distance += r.distance; t.tricks += r.tricks;
    this.data.wallet += r.coins;
    this.save();
    return { newBestScore, newBestDistance, newBestTime };
  }

  /** The table as shown: the player's lines and the house scores together, best first, ten lines. */
  leaderboard(): BoardEntry[] {
    // sorting is stable, and the player's lines come first: level with a house score, the player is above it
    return [...this.data.board, ...HOUSE_SCORES].sort((a, b) => b.score - a.score).slice(0, BOARD_SIZE);
  }

  /** Where a score would come on the table (1 is the top), or 0 if it would not be on it. */
  rankFor(score: number): number {
    if (!(score > 0)) return 0;
    const table = this.leaderboard();
    // a new score goes below the player's own equal scores (the earlier run keeps its place) but above a house score
    let i = 0;
    while (i < table.length && (table[i].score > score || (table[i].score === score && !table[i].house))) i++;
    return i < BOARD_SIZE ? i + 1 : 0;
  }

  /** Put a run on the table under these initials. The line is returned so that the initials can still be changed. */
  addScore(name: string, r: RunResult): BoardEntry {
    const entry: BoardEntry = { name: cleanName(name), score: Math.floor(r.score), distance: Math.floor(r.distance), at: Date.now() };
    const b = this.data.board;
    let i = 0;
    while (i < b.length && b[i].score >= entry.score) i++;
    b.splice(i, 0, entry);
    b.length = Math.min(b.length, BOARD_SIZE);
    this.save();
    return entry;
  }

  /** The district a ride starts in: the one chosen on the home screen, if it has been reached. */
  get startDistrict(): string {
    const id = this.data.settings.district;
    return PROGRESSION.districts.some(d => d.id === id) && this.data.unlocked.districts.includes(id) ? id : 'camden';
  }

  /** A ride has reached a district. Returns true if that was the first time. */
  unlockDistrict(id: string): boolean {
    if (!PROGRESSION.districts.some(d => d.id === id) || this.data.unlocked.districts.includes(id)) return false;
    this.data.unlocked.districts.push(id);
    this.save();
    return true;
  }

  reset(): void {
    const settings = this.data.settings;
    this.data = defaults();
    this.data.settings = settings;
    this.save();
  }
}
