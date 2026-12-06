// Difficulty is a pure function of distance travelled, so it is deterministic
// and easy to tune or to swap per mountain later.

import { CFG } from '../core/config';
import { clamp, lerp } from '../core/rng';

export class DifficultyManager {
  /** Cruising speed (m/s) the board settles at after travelling `distance` metres. */
  cruiseSpeed(distance: number): number {
    const f = 1 - Math.exp(-Math.max(0, distance) / CFG.speed.rampDistance);
    return lerp(CFG.speed.start, CFG.speed.max, f);
  }

  /** Seconds of riding between two obstacle rows. */
  gapTime(distance: number): number {
    return lerp(CFG.spawn.gapTimeEasy, CFG.spawn.gapTimeHard, clamp(distance / CFG.spawn.hardDistance, 0, 1));
  }

  /** 0..3: which families of obstacle patterns are allowed. */
  tier(distance: number): number {
    return distance < 300 ? 0 : distance < 900 ? 1 : distance < 2000 ? 2 : 3;
  }
}
