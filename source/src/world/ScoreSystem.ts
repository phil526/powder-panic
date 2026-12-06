// Score, coins, combo and multiplier for one run.

import { CFG } from '../core/config';
import type { EventBus } from '../core/events';

export class ScoreSystem {
  score = 0;
  distance = 0;
  coins = 0;
  tricks = 0;
  nearMisses = 0;
  combo = 0;
  comboTimer = 0;
  multiplier = 1;
  bestMultiplier = 1;
  /** Extra factor from the double-score power-up (1 or 2). */
  bonus = 1;
  smashes = 0;
  /** Fastest the rider has gone this run, m/s. */
  topSpeed = 0;

  constructor(private events: EventBus) {}

  reset(): void {
    this.score = 0; this.distance = 0; this.coins = 0; this.tricks = 0; this.nearMisses = 0;
    this.combo = 0; this.comboTimer = 0; this.multiplier = 1; this.bestMultiplier = 1; this.bonus = 1; this.smashes = 0; this.topSpeed = 0;
  }

  /** `metres` earn points; `travelled` is the real distance (they differ while tucked, which pays extra). */
  update(dt: number, metres: number, travelled = metres): void {
    this.distance += travelled;
    this.score += metres * CFG.score.perMetre * this.multiplier * this.bonus;
    if (this.comboTimer > 0) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0 && this.combo > 0) this.dropCombo();
    }
  }

  /** 0..1, how much combo time is left (drives the HUD bar). */
  get comboFraction(): number { return this.combo > 0 ? Math.max(0, this.comboTimer / CFG.score.comboTime) : 0; }

  addCoin(): void {
    this.coins++;
    this.score += CFG.score.coin * this.multiplier * this.bonus;
    if (this.coins % 10 === 0) this.addCombo(1);
    else if (this.combo > 0) this.comboTimer = Math.min(CFG.score.comboTime, this.comboTimer + 0.25);
  }

  addTrick(points: number): number {
    this.tricks++;
    const gained = points * this.multiplier * this.bonus;
    this.score += gained;
    this.addCombo(2);
    return gained;
  }

  addNearMiss(): number {
    this.nearMisses++;
    const gained = CFG.score.nearMiss * this.multiplier * this.bonus;
    this.score += gained;
    this.addCombo(1);
    return gained;
  }

  addCleanHop(): number {
    const gained = CFG.score.cleanHop * this.multiplier * this.bonus;
    this.score += gained;
    this.addCombo(1);
    return gained;
  }

  addSmash(): number {
    this.smashes++;
    const gained = CFG.powerups.smash * this.multiplier * this.bonus;
    this.score += gained;
    return gained;
  }

  private addCombo(n: number): void {
    this.combo += n;
    this.comboTimer = CFG.score.comboTime;
    const m = Math.min(CFG.score.maxMultiplier, 1 + Math.floor(this.combo / CFG.score.comboPerLevel));
    if (m !== this.multiplier) {
      this.multiplier = m;
      this.bestMultiplier = Math.max(this.bestMultiplier, m);
    }
    this.events.emit('combo', { combo: this.combo, multiplier: this.multiplier });
  }

  dropCombo(): void {
    if (this.combo === 0 && this.multiplier === 1) return;
    this.combo = 0; this.comboTimer = 0; this.multiplier = 1;
    this.events.emit('comboLost', {});
  }
}
