// Power-ups: pickups that float in a safe lane between obstacle rows, and the
// timed effects they start. The effects themselves are applied by the systems
// they change (player speed, coin collection, scoring, collisions); this class
// only knows what is on the run and what is active.

import { CFG, LANE_X } from '../core/config';
import type { EventBus } from '../core/events';
import { Rng } from '../core/rng';

export type PowerUpId = 'rush' | 'magnet' | 'shield' | 'double';

export const POWERUPS: Record<PowerUpId, { label: string; short: string; duration: number; colour: number }> = {
  rush: { label: 'TURBO WAX!', short: 'TURBO', duration: CFG.powerups.rushTime, colour: 0xff7a1a },
  magnet: { label: 'Coin magnet', short: 'MAGNET', duration: CFG.powerups.magnetTime, colour: 0xe4002b },
  shield: { label: 'Snow shield', short: 'SHIELD', duration: CFG.powerups.shieldTime, colour: 0x39b8ff },
  double: { label: 'Double score', short: 'x2', duration: CFG.powerups.doubleTime, colour: 0xb46bff },
};
export const POWERUP_IDS = Object.keys(POWERUPS) as PowerUpId[];

export interface Pickup { id: number; kind: PowerUpId; s: number; x: number; y: number; }

export class PowerUpManager {
  readonly pickups: Pickup[] = [];
  /** Seconds left for each effect (0 = not active). */
  readonly time: Record<PowerUpId, number> = { rush: 0, magnet: 0, shield: 0, double: 0 };
  private rng = new Rng(1);
  private nextAt = 0;
  private nextId = 1;
  private last: PowerUpId | '' = '';
  private count = 0;
  enabled = true;

  constructor(private events: EventBus) {}

  reset(seed: number): void {
    this.rng = new Rng(seed ^ 0x9e3779b1);
    this.pickups.length = 0;
    for (const id of POWERUP_IDS) this.time[id] = 0;
    this.nextAt = CFG.powerups.first;
    this.nextId = 1; this.last = ''; this.count = 0;
  }

  has(id: PowerUpId): boolean { return this.time[id] > 0; }
  /** 1 just collected .. 0 run out. */
  fraction(id: PowerUpId): number { return this.time[id] / POWERUPS[id].duration; }

  /**
   * Called by the obstacle manager for each gap between rows: `s` is the middle
   * of a stretch with no obstacles and `lane` is a lane that is safe to be in.
   */
  offer(s: number, lane: number): void {
    if (!this.enabled || s < this.nextAt) return;
    // the first one is always the rush, so every run shows it off early
    let kind: PowerUpId = 'rush';
    if (this.count > 0) {
      for (let tries = 0; tries < 6; tries++) {
        const roll = this.rng.next();
        kind = roll < 0.3 ? 'rush' : roll < 0.56 ? 'magnet' : roll < 0.79 ? 'shield' : 'double';
        if (kind !== this.last) break;
      }
    }
    this.last = kind; this.count++;
    this.pickups.push({ id: this.nextId++, kind, s, x: LANE_X[lane], y: 1.05 });
    this.nextAt = s + this.rng.range(CFG.powerups.spacing[0], CFG.powerups.spacing[1]);
  }

  /** Start (or top up) an effect. */
  activate(kind: PowerUpId): void {
    this.time[kind] = POWERUPS[kind].duration;
    this.events.emit('powerup', { kind, label: POWERUPS[kind].label });
  }

  /** End an effect early (a shield that has just taken a knock). */
  end(kind: PowerUpId): void {
    if (this.time[kind] <= 0) return;
    this.time[kind] = 0;
    this.events.emit('powerupEnd', { kind });
  }

  update(dt: number, ps: number, px: number): void {
    for (const id of POWERUP_IDS) {
      if (this.time[id] > 0) {
        this.time[id] -= dt;
        if (this.time[id] <= 0) { this.time[id] = 0; this.events.emit('powerupEnd', { kind: id }); }
      }
    }
    const list = this.pickups;
    for (let i = list.length - 1; i >= 0; i--) {
      const k = list[i];
      if (k.s < ps - 12) { list.splice(i, 1); continue; }
      // generous: a pickup is a reward, never something to miss by a hair (any height counts)
      if (Math.abs(k.s - ps) < 1.5 && Math.abs(k.x - px) < 1.2) {
        list.splice(i, 1);
        this.activate(k.kind);
      }
    }
  }
}
