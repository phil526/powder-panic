// Lays out the run: straights and gentle carves, which part of the mountain each segment belongs to, the
// occasional line of prayer flags strung across the run, and, once the score has reached the goal, the finish
// gate at base camp and the flat beyond it.

import { CFG } from '../core/config';
import { Rng } from '../core/rng';
import { SlopePath, zoneFor, type ChunkKind } from './SlopePath';

export class SlopeGenerator {
  private rng = new Rng(1);
  /** 0.8.0: the rollers have their own dice, so the rest of a seeded run is laid out as before. */
  private rollRng = new Rng(2);
  private runKind: ChunkKind = 'straight';
  private runLeft = 0;
  private sinceFlags = 0;
  /** How far down the mountain the rider is (0..1), read when each new segment is made. */
  progress: () => number = () => 0;
  /** Index of the chunk that holds the finish gate, or -1 while the goal has not been reached. */
  finishChunk = -1;
  /** The title screen's run: one part of the mountain, for ever. */
  fixedZone: ReturnType<typeof zoneFor> | null = null;

  constructor(private path: SlopePath) {}

  reset(seed: number, fixedZone: ReturnType<typeof zoneFor> | null = null): void {
    this.rng = new Rng(seed ^ 0x51ed27);
    this.rollRng = new Rng(seed ^ 0x2011);
    this.path.reset();
    this.runKind = 'straight';
    this.runLeft = 3;
    this.sinceFlags = 0;
    this.finishChunk = -1;
    this.fixedZone = fixedZone;
  }

  ensure(untilS: number): void {
    while (this.path.endS < untilS) this.addChunk();
  }

  /** The goal has been reached: put the finish gate on the first segment not yet made. Returns where it is (s). */
  placeFinish(): number {
    if (this.finishChunk < 0) this.finishChunk = this.path.count + 1;
    return (this.finishChunk + 0.5) * CFG.slope.chunkLength;
  }

  private addChunk(): void {
    const rng = this.rng;
    const index = this.path.count;
    const zone = this.fixedZone ?? zoneFor(this.progress());
    if (this.finishChunk >= 0 && index >= this.finishChunk - 1) {
      // the last stretch is straight and eases off; base camp is on the flat
      const at = index - this.finishChunk;
      const grade = at < 0 ? CFG.slope.grade * 0.6 : at === 0 ? CFG.slope.grade * 0.25 : CFG.slope.runOutGrade;
      this.path.append('straight', 'forest', 0, at === 0 ? 'finish' : at > 0 ? 'runout' : 'none', grade, 0);
      return;
    }
    if (this.runLeft <= 0) {
      const h = this.path.endHeading;
      if (this.runKind !== 'straight' || rng.chance(0.3)) {
        this.runKind = 'straight';
        this.runLeft = rng.int(1, 3);
      } else {
        // steer back towards straight down the mountain when the run has wandered
        const bias = h / CFG.slope.maxHeading;
        this.runKind = rng.next() < 0.5 + bias * 0.6 ? 'left' : 'right';
        this.runLeft = rng.int(1, 3);
      }
    }
    const turn = (CFG.slope.chunkLength / CFG.slope.bendRadius) * (this.runKind === 'right' ? 1 : this.runKind === 'left' ? -1 : 0);
    if (Math.abs(this.path.endHeading + turn) > CFG.slope.maxHeading) { this.runKind = 'straight'; this.runLeft = 1; }
    this.runLeft--;

    let feature: 'none' | 'flags' = 'none';
    this.sinceFlags++;
    if (index >= 3 && this.sinceFlags >= 5 && zone !== 'icefall' && rng.chance(0.35)) { feature = 'flags'; this.sinceFlags = 0; }
    // a little steeper here and there: the mountain is not a ramp
    const grade = CFG.slope.grade * (index < 2 ? 0.8 : rng.range(0.85, 1.15));
    // 0.8.0 (Philip: "rollers"): stretches of dips and crests between smooth ones, taller lower down the mountain
    const r = this.rollRng;
    const roll = index < 2 || this.fixedZone ? 0 : r.chance(0.6) ? r.range(0.9, 1.8) * (zone === 'icefall' ? 0.8 : 1) : 0;
    this.path.append(this.runKind, zone, rng.int(0, 3), feature, grade, roll);
  }
}
