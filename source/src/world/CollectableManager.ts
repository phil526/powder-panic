// Coins (and, later, power-ups). Pooled: coin objects are reused, never
// allocated during play.

import type { EventBus } from '../core/events';

export interface Coin { s: number; x: number; y: number; active: boolean; id: number; }

export class CollectableManager {
  readonly coins: Coin[] = [];      // every coin object ever made (pool)
  readonly active: Coin[] = [];     // coins currently in the street
  private nextId = 1;
  streak = 0;
  private streakTimer = 0;

  constructor(private events: EventBus) {}

  reset(): void {
    for (const c of this.active) c.active = false;
    this.active.length = 0;
    this.streak = 0;
    this.streakTimer = 0;
  }

  add(s: number, x: number, y: number): void {
    let coin = this.coins.find(c => !c.active);
    if (!coin) { coin = { s: 0, x: 0, y: 0, active: false, id: 0 }; this.coins.push(coin); }
    coin.s = s; coin.x = x; coin.y = y; coin.active = true; coin.id = this.nextId++;
    this.active.push(coin);
  }

  /** Collect coins touching the rider, drop coins that are behind. Returns how many were collected. */
  update(dt: number, ps: number, px: number, py: number, behindS: number, magnetReach = 0): number {
    let got = 0;
    if (this.streakTimer > 0) { this.streakTimer -= dt; if (this.streakTimer <= 0) this.streak = 0; }
    const list = this.active;
    for (let i = list.length - 1; i >= 0; i--) {
      const c = list[i];
      let remove = false;
      if (magnetReach > 0 && c.s - ps < magnetReach && c.s - ps > -2) {
        // coin magnet: coins ahead fly into the rider's line
        const k = Math.min(1, dt * 9);
        c.x += (px - c.x) * k; c.y += (py + 0.95 - c.y) * k;
      }
      if (c.s < behindS) remove = true;
      else if (Math.abs(c.s - ps) < 1.15 && Math.abs(c.x - px) < 0.95 && c.y > py - 0.3 && c.y < py + 2.1) {
        remove = true; got++;
        this.streak++; this.streakTimer = 1.2;
        this.events.emit('coin', { streak: this.streak, s: c.s, x: c.x, y: c.y });
      }
      if (remove) { c.active = false; list[i] = list[list.length - 1]; list.pop(); }
    }
    return got;
  }
}
