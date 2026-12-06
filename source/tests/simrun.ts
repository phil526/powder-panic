import { World } from '../src/world/World';
import { botInput } from '../src/world/Bot';
import { EMPTY_INPUT } from '../src/core/types';
import { CFG } from '../src/core/config';

export function simRun(seed: number, opts: { tuck?: boolean; maxTime?: number; idle?: boolean } = {}) {
  const w = new World();
  const counts: Record<string, number> = {};
  const evs = ['hit', 'crash', 'caught', 'surge', 'finish', 'homeStretch', 'zone', 'trick', 'coin', 'nearMiss', 'runEnd'] as const;
  for (const e of evs) w.events.on(e as any, () => { counts[e] = (counts[e] ?? 0) + 1; });
  let minGap = Infinity;
  w.reset(seed, 'run');
  const inp = { ...EMPTY_INPUT };
  const dt = 1 / 60;
  const maxT = opts.maxTime ?? 600;
  let t = 0;
  let homeAt = -1;
  w.events.on('homeStretch', () => { homeAt = t; });
  while (t < maxT && (w.mode === 'run' || (w.mode === 'won' && w.finishTime < 3))) {
    if (opts.idle) Object.assign(inp, EMPTY_INPUT); else botInput(w, inp);
    if (opts.tuck && !opts.idle) inp.tuck = true;
    w.step(dt, inp);
    t += dt;
    if (w.mode === 'run') minGap = Math.min(minGap, w.gap);
  }
  return { mode: w.mode, t, score: Math.floor(w.score.score), dist: Math.floor(w.score.distance), hearts: w.player.hearts, minGap, counts, homeAt, runTime: w.runTime, finishS: w.finishS, ps: w.player.s, gap: w.gap, goal: CFG.score.goal };
}
