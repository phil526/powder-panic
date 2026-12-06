// The run down the mountain is a chain of fixed-length segments ("chunks"), each either straight or a
// constant-radius carve to one side. Gameplay runs in *track space*:
//   s = metres along the centre line, x = metres right of the centre line, y = height above the snow.
// SlopePath turns track space into world space: the line wanders left and right (never back up the mountain:
// Philip's rule, the route never doubles back) and drops as it goes, by each chunk's grade.

import { CFG } from '../core/config';
import type { Pose } from '../core/types';

export type ChunkKind = 'straight' | 'left' | 'right';
/** flags: a line of prayer flags strung high across the whole run (scenery). finish: the gate at base camp. runout: the flat beyond. */
export type ChunkFeature = 'none' | 'flags' | 'finish' | 'runout';
export type ZoneId = 'summit' | 'icefall' | 'snowfield' | 'forest';

export const ZONES: Record<ZoneId, { name: string; from: number }> = {
  summit: { name: 'Summit Ridge', from: 0 },
  icefall: { name: 'The Icefall', from: 0.2 },
  snowfield: { name: 'Prayer Flag Fields', from: 0.45 },
  forest: { name: 'Pine Valley', from: 0.72 },
};
export const ZONE_ORDER: ZoneId[] = ['summit', 'icefall', 'snowfield', 'forest'];

/** The part of the mountain for a fraction of the way to the goal (0 = summit, 1 = base camp). */
export function zoneFor(progress: number): ZoneId {
  let z: ZoneId = 'summit';
  for (const id of ZONE_ORDER) if (progress >= ZONES[id].from) z = id;
  return z;
}

export interface Chunk {
  index: number;
  s0: number;
  kind: ChunkKind;
  k: number;           // curvature (1/m), positive carves right
  x0: number; z0: number; h0: number;   // world position and heading at the start
  e0: number;          // height of the snow at the start
  grade: number;       // drop per metre along this chunk
  zone: ZoneId;
  variant: number;
  feature: ChunkFeature;
}

export function curvatureOf(kind: ChunkKind): number {
  return kind === 'straight' ? 0 : (kind === 'right' ? 1 : -1) / CFG.slope.bendRadius;
}

/** Point in a chunk's own frame (origin at chunk start, facing -Z). */
export function localPoint(k: number, s: number, x: number, out: { x: number; z: number; heading: number }): void {
  if (Math.abs(k) < 1e-9) { out.x = x; out.z = -s; out.heading = 0; return; }
  const th = k * s;
  out.x = (1 - Math.cos(th)) / k + Math.cos(th) * x;
  out.z = -Math.sin(th) / k + Math.sin(th) * x;
  out.heading = th;
}

const tmp = { x: 0, z: 0, heading: 0 };

export class SlopePath {
  readonly chunks: Chunk[] = [];
  private nextIndex = 0;
  private endX = 0; private endZ = 0; private endH = 0; private endE = 0;

  reset(): void {
    this.chunks.length = 0;
    this.nextIndex = 0;
    this.endX = 0; this.endZ = 0; this.endH = 0; this.endE = 0;
  }

  get endS(): number { return this.nextIndex * CFG.slope.chunkLength; }
  get endHeading(): number { return this.endH; }
  get count(): number { return this.nextIndex; }

  append(kind: ChunkKind, zone: ZoneId, variant: number, feature: ChunkFeature, grade = CFG.slope.grade): Chunk {
    const L = CFG.slope.chunkLength;
    const k = curvatureOf(kind);
    const chunk: Chunk = { index: this.nextIndex, s0: this.nextIndex * L, kind, k, x0: this.endX, z0: this.endZ, h0: this.endH, e0: this.endE, grade, zone, variant, feature };
    this.chunks.push(chunk);
    this.nextIndex++;
    localPoint(k, L, 0, tmp);
    const c = Math.cos(chunk.h0), s = Math.sin(chunk.h0);
    this.endX = chunk.x0 + tmp.x * c - tmp.z * s;
    this.endZ = chunk.z0 + tmp.x * s + tmp.z * c;
    this.endH = chunk.h0 + tmp.heading;
    this.endE = chunk.e0 - grade * L;
    return chunk;
  }

  trim(beforeS: number): Chunk[] {
    const L = CFG.slope.chunkLength;
    const removed: Chunk[] = [];
    while (this.chunks.length > 1 && this.chunks[0].s0 + L < beforeS) removed.push(this.chunks.shift()!);
    return removed;
  }

  chunkAt(s: number): Chunk {
    const first = this.chunks[0];
    let i = Math.floor(s / CFG.slope.chunkLength) - first.index;
    if (i < 0) i = 0;
    if (i >= this.chunks.length) i = this.chunks.length - 1;
    return this.chunks[i];
  }

  /** Height of the snow on the centre line at `s`. */
  elevation(s: number): number {
    const ch = this.chunkAt(s);
    return ch.e0 - ch.grade * (s - ch.s0);
  }

  /** The slope under `s`, as a downhill grade (drop per metre). */
  gradeAt(s: number): number { return this.chunkAt(s).grade; }

  /** Track space to world space. `y` is height above the snow. */
  pose(s: number, x: number, y: number, out: Pose): Pose {
    const ch = this.chunkAt(s);
    localPoint(ch.k, s - ch.s0, x, tmp);
    const c = Math.cos(ch.h0), sn = Math.sin(ch.h0);
    out.x = ch.x0 + tmp.x * c - tmp.z * sn;
    out.z = ch.z0 + tmp.x * sn + tmp.z * c;
    out.y = ch.e0 - ch.grade * (s - ch.s0) + y;
    out.heading = ch.h0 + tmp.heading;
    return out;
  }
}
