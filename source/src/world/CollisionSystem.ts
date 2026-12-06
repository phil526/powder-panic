// Collision detection in track space. Everything is an axis-aligned box in (s, x, y), so a test is six
// comparisons; only things within a short window of the rider are tested. Works the same on carves because
// track space is flat.

import { CFG } from '../core/config';
import type { Obstacle } from './ObstacleManager';
import type { PlayerController } from './PlayerController';

export interface CollisionResult { kind: string; obstacle: Obstacle; }

export class CollisionSystem {
  test(p: PlayerController, obstacles: Obstacle[]): CollisionResult | null {
    const hl = CFG.player.halfLength, hw = CFG.player.halfWidth;
    const s0 = p.s - hl, s1 = p.s + hl;
    const y0 = p.y, y1 = p.y + p.boxHeight;
    for (let i = 0; i < obstacles.length; i++) {
      const ob = obstacles[i];
      if (ob.smashed || ob.sStart > s1 || ob.sEnd < s0) continue;
      const r = ob.def.response;
      if (r === 'ramp' || r === 'none') continue;
      if (Math.abs(p.x - ob.x) > hw + ob.def.width / 2) continue;
      if (y0 >= ob.def.yMax || y1 <= ob.def.yMin) continue;
      return { kind: ob.def.id, obstacle: ob };
    }
    return null;
  }
}
