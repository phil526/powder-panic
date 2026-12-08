// Obstacle manager: lays obstacles out in "rows" across the three lanes ahead of the rider, and places coin
// trails that hint at the safe line. (Adapted from Rush Hour's.)
//
// Fairness guarantees (checked by tests/sim.test.ts with a scripted rider):
//   1. every row leaves at least one lane that can be passed (clear, hop or duck),
//   2. rows are far enough apart, at the speed the rider will be doing there, to change lanes and land a hop
//      before the next one.

import type { PowerUpManager } from './PowerUpManager';
import { CFG, LANE_X } from '../core/config';
import { Rng } from '../core/rng';
import type { CollectableManager } from './CollectableManager';
import type { DifficultyManager } from './DifficultyManager';
import type { SlopePath, ZoneId } from './SlopePath';
import { AFTER_RAMP_IDS, OBSTACLES, ZONE_POOLS, type ObstacleDef } from './obstacleDefs';

export interface Obstacle {
  id: number; def: ObstacleDef;
  s: number;
  sStart: number; sEnd: number;
  lane: number; x: number;
  hit: boolean; passed: boolean;
  smashed: boolean;
  variant: number;
  /** 0.9.0: part of a set piece, drawn by the set piece itself (not by the obstacle views). */
  scripted?: boolean;
}

/**
 * 0.9.0 (Philip: "Set-piece moments. Scripted scares"): one per part of the mountain.
 *   crevasse (Summit Ridge): a crack races across the run and splits open into a crevasse: hop it
 *   bridge (The Icefall): the run crosses a chasm on an ice bridge in the middle lane, which falls in behind her
 *   slides (Prayer Flag Fields): snow pours off both banks at once, twice: the middle lane only
 *   pine (Pine Valley): a pine topples across the whole run in front of her: hop the trunk
 */
export type SetPieceKind = 'crevasse' | 'bridge' | 'slides' | 'pine';
export interface SetPiece {
  kind: SetPieceKind; zone: ZoneId;
  s: number; end: number;
  /** Which bank it comes from (-1 left, 1 right), where that matters. */
  side: number;
  warned: boolean; started: boolean; done: boolean;
}
export const SET_PIECE: Record<ZoneId, SetPieceKind> = { summit: 'crevasse', icefall: 'bridge', snowfield: 'slides', forest: 'pine' };

export interface Row {
  s: number; end: number;
  cells: (Obstacle | null)[];
  safe: boolean[];
}

// Pattern symbols per lane: . clear, L low (hop), G ground hazard (hop), H high (duck), F full block (steer
// round), R ramp, S a side slide pouring in from a gully (outer lanes only).
const PATTERNS: string[][] = [
  ['L..', '.L.', '..L', 'G..', '.G.', '..G', 'F..', '..F', '.F.'],
  ['FF.', '.FF', 'F.F', 'LF.', '.FL', 'FL.', 'H..', '.H.', '..H', 'LL.', '.LL', 'R..', '..R', '.R.', 'GF.', '.FG', 'S..', '..S'],
  ['LLL', 'HHH', 'FLF', 'FHF', 'LFL', 'HFH', 'FFL', 'LFF', 'FFH', 'HFF', 'GGG', 'R.F', 'F.R', 'GLG', 'S.L', 'L.S', 'SL.', '.LS'],
  ['LHF', 'FHL', 'HLF', 'FLH', 'LFH', 'HFL', 'GHG', 'HGH', 'LHL', 'HLH', 'FGF', 'RF.', '.FR', 'FF.', '.FF', 'SH.', '.HS', 'S.F', 'F.S'],
];

export class ObstacleManager {
  readonly active: Obstacle[] = [];
  readonly rows: Row[] = [];
  private rng = new Rng(1);
  private cursor = 0;
  private nextId = 1;
  private lastCoinLane = 1;
  private lastPattern = '';
  private prevEnd = 0;
  /** Nothing is placed at or beyond this point (the finish at base camp). */
  stopAt = Infinity;
  readonly setPieces: SetPiece[] = [];
  private setDone = new Set<ZoneId>();
  private zoneRows = 0;
  private lastZone: ZoneId | null = null;

  constructor(
    private path: SlopePath,
    private difficulty: DifficultyManager,
    private coins: CollectableManager,
    private powerups: PowerUpManager | null = null,
  ) {}

  reset(seed: number): void {
    this.rng = new Rng(seed ^ 0x0b57ac1e);
    this.active.length = 0;
    this.rows.length = 0;
    this.cursor = CFG.spawn.firstRow;
    this.nextId = 1;
    this.lastCoinLane = 1;
    this.lastPattern = '';
    this.prevEnd = 0;
    this.stopAt = Infinity;
    this.setPieces.length = 0; this.setDone.clear(); this.zoneRows = 0; this.lastZone = null;
    // a welcoming trail of coins straight off the line
    for (let s = 16; s < CFG.spawn.firstRow - 16; s += CFG.spawn.coinSpacing) this.coins.add(s, 0, CFG.spawn.coinHeight);
  }

  generate(untilS: number): void {
    while (this.cursor < Math.min(untilS, this.stopAt - 40)) this.buildRow();
  }

  /** The finish is at `s`: take away anything already laid out within 40 m of it or beyond. */
  finishAt(s: number): void {
    this.stopAt = s;
    for (let i = this.active.length - 1; i >= 0; i--) if (this.active[i].sEnd > s - 40) this.active.splice(i, 1);
    for (let i = this.rows.length - 1; i >= 0; i--) if (this.rows[i].end > s - 40) this.rows.splice(i, 1);
  }

  trim(behindS: number): void {
    const list = this.active;
    for (let i = list.length - 1; i >= 0; i--) if (list[i].sEnd < behindS) list.splice(i, 1);
    while (this.rows.length && this.rows[0].end < behindS) this.rows.shift();
    while (this.setPieces.length && this.setPieces[0].end < behindS - 60) this.setPieces.shift();
  }

  private pickPattern(tier: number): string {
    const rng = this.rng;
    for (let tries = 0; tries < 8; tries++) {
      let t = tier;
      if (tier > 0 && rng.next() < 0.3) t = rng.int(0, tier - 1);
      const p = rng.pick(PATTERNS[t]);
      if (p !== this.lastPattern) { this.lastPattern = p; return p; }
    }
    return rng.pick(PATTERNS[0]);
  }

  private buildRow(): void {
    const rng = this.rng;
    const s = this.cursor;
    const speedHere = this.difficulty.cruiseSpeed(s);
    const tier = this.difficulty.tier(s);
    const zone = this.path.chunkAt(s).zone;
    const pool = ZONE_POOLS[zone];
    if (zone !== this.lastZone) { this.lastZone = zone; this.zoneRows = 0; }
    this.zoneRows++;
    if (!this.setDone.has(zone) && this.zoneRows >= (zone === 'summit' ? 7 : 4) && s > 220 && s + 160 < this.stopAt) { this.buildSetPiece(zone, s, speedHere); return; }

    const pattern = this.pickPattern(tier).split('');
    // side slides are an event, not the furniture: most patterns that could have one get a solid block instead
    if (pattern.includes('S') && rng.chance(0.65)) for (let i = 0; i < 3; i++) if (pattern[i] === 'S') pattern[i] = 'F';
    // a ramp row always keeps a plain clear lane as well
    if (pattern.includes('R') && !pattern.includes('.')) {
      for (let i = 0; i < 3; i++) if (pattern[i] !== 'R') { pattern[i] = '.'; break; }
    }

    const row: Row = { s, end: s, cells: [null, null, null], safe: [true, true, true] };
    for (let lane = 0; lane < 3; lane++) {
      const sym = pattern[lane];
      if (sym === '.') continue;
      let id: string;
      if (sym === 'L') id = rng.pick(pool.low);
      else if (sym === 'G') id = rng.pick(pool.ground);
      else if (sym === 'H') id = pool.high;
      else if (sym === 'R') id = 'kicker';
      else if (sym === 'S') id = 'slide';
      else id = rng.pick(pool.full);
      const ob = this.place(id, s, lane);
      row.cells[lane] = ob;
      row.end = Math.max(row.end, ob.sEnd);
      if (sym === 'F' || sym === 'S') row.safe[lane] = false;
      if (sym === 'R' && rng.chance(0.6)) {
        const behind = this.place(rng.pick(AFTER_RAMP_IDS), ob.sEnd + 3.4, lane);
        row.end = Math.max(row.end, behind.sEnd);
      }
    }
    this.rows.push(row);

    this.placeCoins(row, pattern, speedHere, this.prevEnd);
    this.prevEnd = row.end;

    const gap = Math.max(16, speedHere * this.difficulty.gapTime(s));
    // fresh powder now and then between rows: harmless, it just sprays
    if (rng.chance(0.3) && gap > 20) this.place('powder', row.end + gap * 0.5, rng.int(0, 2));
    this.cursor = row.end + gap;
    if (this.powerups && gap > 16) this.powerups.offer(row.end + gap * 0.55, rng.int(0, 2));
    const ramp = row.cells.find(c => c && c.def.response === 'ramp');
    if (ramp) {
      const g = CFG.player.gravity, vy = CFG.player.rampLaunch;
      const air = (vy + Math.sqrt(vy * vy + 2 * g * ramp.def.yMax)) / g;
      const v = Math.max(speedHere, CFG.player.rampMinSpeed);
      this.cursor = Math.max(this.cursor, ramp.sEnd + v * air + gap * 0.75);
    }
  }

  /** 0.9.0: a set piece in place of an ordinary row, with room before and after it. */
  private buildSetPiece(zone: ZoneId, at: number, speedHere: number): void {
    const rng = this.rng;
    const kind = SET_PIECE[zone];
    this.setDone.add(zone);
    const s = at + 12;
    const row: Row = { s, end: s, cells: [null, null, null], safe: [true, true, true] };
    let pattern = ['.', '.', '.'];
    const scripted = (id: string, lane: number, sStart = s) => { const ob = this.place(id, sStart, lane); ob.scripted = true; return ob; };
    if (kind === 'crevasse' || kind === 'pine') {
      for (let lane = 0; lane < 3; lane++) row.cells[lane] = scripted(kind === 'crevasse' ? 'crevasse' : 'log', lane);
      pattern = kind === 'crevasse' ? ['G', 'G', 'G'] : ['L', 'L', 'L'];
    } else if (kind === 'bridge') {
      row.cells[0] = scripted('chasm', 0); row.cells[2] = scripted('chasm', 2);
      row.safe = [false, true, false];
      pattern = ['F', '.', 'F'];
    } else {
      row.cells[0] = this.place('slide', s, 0); row.cells[2] = this.place('slide', s, 2);
      row.safe = [false, true, false];
      pattern = ['S', '.', 'S'];
    }
    for (const c of row.cells) if (c) row.end = Math.max(row.end, c.sEnd);
    this.rows.push(row);
    this.placeCoins(row, pattern, speedHere, this.prevEnd);
    let end = row.end;
    if (kind === 'slides') {
      // and again a little further on, from both sides
      const s2 = row.end + 9;
      const row2: Row = { s: s2, end: s2, cells: [this.place('slide', s2, 0), null, this.place('slide', s2, 2)], safe: [false, true, false] };
      row2.end = Math.max(row2.cells[0]!.sEnd, row2.cells[2]!.sEnd);
      this.rows.push(row2);
      for (let cs = row.end; cs < row2.end; cs += CFG.spawn.coinSpacing) this.coins.add(cs, 0, CFG.spawn.coinHeight);
      end = row2.end;
    }
    this.setPieces.push({ kind, zone, s, end, side: rng.chance(0.5) ? -1 : 1, warned: false, started: false, done: false });
    this.prevEnd = end;
    this.cursor = end + Math.max(26, speedHere * this.difficulty.gapTime(s) * 1.4);
  }

  /** Put one obstacle on the run; `sStart` is its near end. Public so tests and tools can build a run by hand. */
  place(id: string, sStart: number, lane: number): Obstacle {
    const def = OBSTACLES[id];
    const ob: Obstacle = {
      id: this.nextId++, def,
      s: sStart + def.length / 2, sStart, sEnd: sStart + def.length,
      lane, x: LANE_X[lane], hit: false, passed: false, smashed: false, variant: this.rng.int(0, 2),
    };
    this.active.push(ob);
    return ob;
  }

  private placeCoins(row: Row, pattern: string[], speed: number, prevEnd: number): void {
    const rng = this.rng;
    if (!rng.chance(0.82)) return;
    const candidates: number[] = [];
    for (let lane = 0; lane < 3; lane++) if (row.safe[lane]) candidates.push(lane);
    if (!candidates.length) return;
    let lane = rng.pick(candidates);
    if (rng.chance(0.5)) {
      const near = candidates.filter(l => Math.abs(l - this.lastCoinLane) <= 1);
      if (near.length) lane = rng.pick(near);
    }
    this.lastCoinLane = lane;
    const x = LANE_X[lane];
    const sym = pattern[lane];
    const sp = CFG.spawn.coinSpacing;
    const h = CFG.spawn.coinHeight;
    const cell = row.cells[lane];

    const lead = rng.int(3, 6);
    for (let i = lead; i >= 1; i--) {
      const cs = row.s - 3 - i * sp;
      if (cs > prevEnd + 2.5) this.coins.add(cs, x, h);
    }
    if (!cell) {
      const n = Math.min(6, Math.floor((row.end - row.s) / sp) + 3);
      for (let i = 0; i < n; i++) this.coins.add(row.s - 3 + i * sp, x, h);
    } else if (sym === 'L' || sym === 'G') {
      const air = (2 * CFG.player.jumpVelocity) / CFG.player.gravity;
      const half = (speed * air) / 2;
      const apex = (CFG.player.jumpVelocity * CFG.player.jumpVelocity) / (2 * CFG.player.gravity);
      for (let i = -2; i <= 2; i++) {
        const u = i / 2.4;
        this.coins.add(cell.s + u * half, x, h + apex * (1 - u * u) * 0.9);
      }
    } else if (sym === 'H') {
      for (let i = 0; i < 4; i++) this.coins.add(row.s - 2 + i * sp, x, 0.6);
    } else if (sym === 'R') {
      const g = CFG.player.gravity, vy = CFG.player.rampLaunch;
      const v = Math.max(speed, CFG.player.rampMinSpeed);
      for (let t = 0.12; t < 0.95; t += 0.14) this.coins.add(cell.sEnd + v * t, x, cell.def.yMax + vy * t - 0.5 * g * t * t + 0.9);
    }
  }

  rampAt(s: number, x: number): Obstacle | null {
    for (const ob of this.active) {
      if (ob.def.response !== 'ramp') continue;
      if (s >= ob.sStart && s <= ob.sEnd && Math.abs(x - ob.x) < ob.def.width / 2 + 0.25) return ob;
    }
    return null;
  }

  static rampHeight(ob: Obstacle, s: number): number {
    const t = Math.max(0, Math.min(1, (s - ob.sStart) / ob.def.length));
    return t * ob.def.yMax;
  }
}
