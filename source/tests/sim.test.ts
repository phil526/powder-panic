// Headless checks of the rules: the scripted rider must find a way through every run and reach base camp, a
// rider who does nothing is caught, and the level ends where it should.
import { describe, expect, it } from 'vitest';
import { CFG } from '../src/core/config';
import { simRun } from './simrun';
import { World } from '../src/world/World';
import { EMPTY_INPUT } from '../src/core/types';

describe('a run down the mountain', () => {
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    it(`the bot reaches base camp (seed ${seed})`, () => {
      const r = simRun(seed);
      expect(r.mode).toBe('won');
      expect(r.score).toBeGreaterThanOrEqual(CFG.score.goal);
      expect(r.counts.finish).toBe(1);
      expect(r.hearts).toBeGreaterThanOrEqual(2);
      // a perfect rider takes one to three minutes; people take longer
      expect(r.runTime).toBeGreaterThan(60);
      expect(r.runTime).toBeLessThan(180);
      expect(r.counts.zone).toBe(3);
    });
  }

  it('a rider who does nothing is stopped within seconds', () => {
    const r = simRun(5, { idle: true });
    expect(r.mode).toBe('over');
    expect(r.t).toBeLessThan(30);
  });

  it('the avalanche catches a rider who stops', () => {
    const w = new World();
    let caught = 0;
    w.events.on('caught', () => caught++);
    w.reset(9, 'run');
    for (let i = 0; i < 60 * 30 && w.mode === 'run'; i++) {
      w.player.invulnerable = 1;      // no knocks: only the snow can end it
      w.player.speed = 2;
      w.step(1 / 60, EMPTY_INPUT);
    }
    expect(caught).toBe(1);
    expect(w.mode).toBe('over');
  });

  it('the finish gate stands on the flat a little past the goal, with nothing in the way', () => {
    const w = new World();
    w.reset(3, 'run');
    w.score.score = CFG.score.goal;
    w.step(1 / 60, EMPTY_INPUT);
    expect(w.finishS).toBeLessThan(w.player.s + 600);
    expect(w.obstacles.active.some(o => o.sEnd > w.finishS - 40)).toBe(false);
  });
});
