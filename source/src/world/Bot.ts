// A scripted rider. Used by the automated tests to prove that every generated
// run has a safe route, and by the `?bot` URL switch for soak-testing and
// screenshots. It reads the same row data the obstacle manager produces.

import { CFG, LANE_X } from '../core/config';
import type { InputFrame } from '../core/types';
import type { World } from './World';

export function botInput(world: World, out: InputFrame, doTricks = true): InputFrame {
  out.left = out.right = out.jump = out.crouch = out.crouchHeld = out.tuck = out.trick = false;
  const p = world.player;
  if (!p.alive) return out;
  const hl = CFG.player.halfLength;
  const v = Math.max(p.speed, 1);

  // the next row that has not been cleared yet
  let row = null;
  for (const r of world.obstacles.rows) { if (r.end + hl + 0.4 > p.s) { row = r; break; } }

  let target = p.lane;
  const laneOk = (l: number) => !row || row.safe[l];
  if (!laneOk(target)) {
    const order = [1, 0, 2].sort((a, b) => Math.abs(a - p.lane) - Math.abs(b - p.lane));
    for (const l of order) if (laneOk(l)) { target = l; break; }
  }
  if (target < p.lane) out.left = true;
  else if (target > p.lane) out.right = true;

  if (!row || target !== p.lane) return out;
  const cell = row.cells[p.lane];
  const settled = Math.abs(p.x - LANE_X[p.lane]) < 0.6;
  if (cell && settled) {
    if (cell.def.response === 'jump' && (p.grounded || p.rollerAir)) {
      // hop so that the rider is above the hazard for its whole length
      const need = cell.def.yMax + 0.08;
      const v0 = CFG.player.jumpVelocity, g = CFG.player.gravity;
      const disc = Math.sqrt(Math.max(0, v0 * v0 - 2 * g * need));
      const t1 = (v0 - disc) / g, t2 = (v0 + disc) / g;
      const lo = cell.sEnd + hl - v * t2;
      const hi = cell.sStart - hl - v * t1;
      if (p.s >= (lo + hi) / 2 && p.s <= hi + 0.5) out.jump = true;
    } else if (cell.def.response === 'duck') {
      const gap = cell.sStart - hl - p.s;
      if (gap < v * 0.22 + 0.8 && p.s < cell.sEnd + hl) { out.crouch = !p.crouching; out.crouchHeld = true; }
    }
  }
  if (doTricks && !p.grounded && !p.trick && p.y > 1.0 && p.vy > -2) out.trick = true;
  return out;
}
