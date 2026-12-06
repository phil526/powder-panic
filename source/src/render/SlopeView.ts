// The mountainside: one set of meshes per 40 m segment of the run. The run itself is a flat strip of groomed snow
// (or blue ice in the icefall) with banks of powder rising either side, painted with the snow tiles from art
// sheet 5. Beyond the banks the snowfield carries on out to the mist, so the edge of the world never shows.
// Scenery from the Blender kit (rock outcrops, ice towers, pines, tents, village houses, prayer flags) is merged
// into one mesh per segment, so a segment costs four draw calls whatever is on it.

import * as THREE from 'three';
import { CFG } from '../core/config';
import { Rng } from '../core/rng';
import { localPoint, type Chunk } from '../world/SlopePath';
import type { World } from '../world/World';
import type { Assets } from './assets';
import type { Materials, Surface } from './Renderer';

const ROW = 2.5;                // metres between rows of vertices along the run
const SKIRT = [8, 26, 70, 170];  // extra columns beyond the top of each bank, metres out
const tmp = { x: 0, z: 0, heading: 0 };

/** Smooth value noise, the same wherever it is asked for, so segments meet without a seam. */
function hash(i: number, j: number): number {
  let h = (i * 374761393 + j * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function noise(x: number, y: number): number {
  const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const a = hash(i, j), b = hash(i + 1, j), c = hash(i, j + 1), d = hash(i + 1, j + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

/** Height of the snow above the run's own level, `x` metres from the centre line at `s`. */
export function snowHeight(s: number, x: number): number {
  const S = CFG.slope, ax = Math.abs(x);
  if (ax <= S.piste) return 0;
  const side = x < 0 ? 17 : 0;
  if (ax <= S.bank) {
    const u = (ax - S.piste) / (S.bank - S.piste);
    return S.bankHeight * Math.pow(u, 1.5) + (noise(s / 9 + side, ax / 7) - 0.5) * 2.4 * u;
  }
  const out = ax - S.bank;
  return S.bankHeight + out * 0.32 + (noise(s / 30 + side, out / 25) - 0.5) * 10 * Math.min(1, out / 30);
}

/** Track space to world space within one segment (it does not look at the neighbours, so it can be built early). */
function poseIn(ch: Chunk, s: number, x: number, y: number, out: THREE.Vector3): number {
  localPoint(ch.k, s - ch.s0, x, tmp);
  const c = Math.cos(ch.h0), sn = Math.sin(ch.h0);
  out.set(ch.x0 + tmp.x * c - tmp.z * sn, ch.e0 - ch.grade * (s - ch.s0) + y, ch.z0 + tmp.x * sn + tmp.z * c);
  return ch.h0 + tmp.heading;
}

/** Which snow each part of the mountain is painted with: the run, and the banks either side. */
const LOOK: Record<string, { run: Surface; bank: Surface }> = {
  summit: { run: 'groomed', bank: 'powder' },
  icefall: { run: 'ice', bank: 'powder' },
  snowfield: { run: 'groomed', bank: 'powder' },
  forest: { run: 'groomed', bank: 'powder' },
};

interface Built { index: number; meshes: THREE.Mesh[]; s0: number; decor: THREE.Mesh | null; }

/** Several baked kit pieces merged into one geometry. */
class Merger {
  pos: number[] = []; nor: number[] = []; col: number[] = []; idx: number[] = [];
  private v = new THREE.Vector3(); private n3 = new THREE.Matrix3();
  add(geo: THREE.BufferGeometry, m: THREE.Matrix4, tint = 1): void {
    const p = geo.getAttribute('position'), n = geo.getAttribute('normal'), c = geo.getAttribute('color'), index = geo.getIndex();
    this.n3.getNormalMatrix(m);
    const base = this.pos.length / 3;
    for (let i = 0; i < p.count; i++) {
      this.v.fromBufferAttribute(p, i).applyMatrix4(m); this.pos.push(this.v.x, this.v.y, this.v.z);
      this.v.fromBufferAttribute(n, i).applyMatrix3(this.n3).normalize(); this.nor.push(this.v.x, this.v.y, this.v.z);
      this.col.push(c.getX(i) * tint, c.getY(i) * tint, c.getZ(i) * tint);
    }
    if (index) for (let i = 0; i < index.count; i++) this.idx.push(base + index.getX(i));
  }
  build(): THREE.BufferGeometry | null {
    if (!this.pos.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    return g;
  }
}

/** The banner across the finish arch. */
function bannerTexture(): THREE.Texture {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = '#d62a2a'; g.fillRect(0, 0, 1024, 128);
  g.fillStyle = '#ffc928'; g.fillRect(0, 8, 1024, 6); g.fillRect(0, 114, 1024, 6);
  g.font = '900 84px "Arial Black", Impact, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.lineWidth = 10; g.strokeStyle = '#7a1010'; g.strokeText('BASE CAMP', 512, 68);
  g.fillStyle = '#ffffff'; g.fillText('BASE CAMP', 512, 68);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

/** The chequered line painted across the snow at the finish. */
function chequerTexture(): THREE.Texture {
  const c = document.createElement('canvas'); c.width = 256; c.height = 32;
  const g = c.getContext('2d')!;
  for (let i = 0; i < 16; i++) for (let j = 0; j < 2; j++) { g.fillStyle = (i + j) % 2 ? '#1b2340' : '#ffffff'; g.fillRect(i * 16, j * 16, 16, 16); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.magFilter = THREE.NearestFilter;
  return t;
}

export class SlopeView {
  readonly group = new THREE.Group();
  private built: Built[] = [];
  private generation = -1;
  private bannerMat = new THREE.MeshBasicMaterial({ map: bannerTexture(), side: THREE.DoubleSide });
  private chequerMat = new THREE.MeshLambertMaterial({ map: chequerTexture(), polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  /** Shadows from the scenery (High graphics). */
  shadows = true;
  /** How many segments are built (for tests). */
  get count(): number { return this.built.length; }

  constructor(private mats: Materials, private assets: Assets) {}

  sync(world: World): void {
    const chunks = world.path.chunks;
    if (world.generation !== this.generation) { this.clear(); this.generation = world.generation; }
    const first = chunks[0]?.index ?? 0;
    while (this.built.length && this.built[0].index < first) this.drop(this.built.shift()!);
    const last = this.built.length ? this.built[this.built.length - 1].index : first - 1;
    let made = 0;
    for (const ch of chunks) {
      if (ch.index <= last) continue;
      this.built.push(this.build(ch, world));
      // a few at a time, so a fresh run does not stall one frame (the first frame builds them all)
      if (++made >= 3 && this.built.length > 6) break;
    }
  }

  /**
   * The avalanche swallows the scenery it passes (0.2.0): a stretch's trees, huts and flags sink into the snow
   * once the front is past most of it. `front` is where the front is; the title screen passes -Infinity.
   */
  bury(front: number): void {
    const L = CFG.slope.chunkLength;
    for (const b of this.built) {
      if (!b.decor) continue;
      const k = Math.max(0, Math.min(1, (front - (b.s0 + L * 0.55)) / 16));
      b.decor.position.y = -k * k * 9;
      b.decor.visible = k < 1;
    }
  }

  clear(): void { for (const b of this.built) this.drop(b); this.built.length = 0; }

  private drop(b: Built): void {
    for (const m of b.meshes) { this.group.remove(m); m.geometry.dispose(); }
  }

  private build(ch: Chunk, world: World): Built {
    const L = CFG.slope.chunkLength, S = CFG.slope;
    const meshes: THREE.Mesh[] = [];
    const look = LOOK[ch.zone];
    const rows = Math.round(L / ROW);
    const v = new THREE.Vector3();

    // ---- the run and the banks: one grid across, split by surface
    const pisteX: number[] = [];
    for (let i = 0; i <= 6; i++) pisteX.push(-S.piste + (2 * S.piste * i) / 6);
    const bankX: number[] = [];
    for (let i = 0; i <= 10; i++) bankX.push(S.piste + ((S.bank - S.piste) * i) / 10);
    for (const o of SKIRT) bankX.push(S.bank + o);
    const strip = (xs: number[], uScale: number, shade: (x: number, h: number) => number): THREE.BufferGeometry => {
      const pos: number[] = [], col: number[] = [], uv: number[] = [], idx: number[] = [];
      for (let r = 0; r <= rows; r++) {
        const s = ch.s0 + r * ROW;
        for (const x of xs) {
          const h = snowHeight(s, x);
          poseIn(ch, s, x, h, v);
          pos.push(v.x, v.y, v.z);
          uv.push(x / uScale, (s % 600) / 7);
          const k = shade(x, h);
          col.push(k * 0.97, k * 0.99, k);
        }
      }
      const w = xs.length;
      for (let r = 0; r < rows; r++) for (let i = 0; i < w - 1; i++) {
        const a = r * w + i, b = a + 1, c = a + w, d = c + 1;
        idx.push(a, b, c, b, d, c);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.setIndex(idx);
      g.computeVertexNormals();
      g.computeBoundingSphere();
      return g;
    };
    const runMesh = new THREE.Mesh(strip(pisteX, 7, x => 1 - Math.pow(Math.abs(x) / S.piste, 4) * 0.06), this.mats.snow[look.run]);
    runMesh.receiveShadow = true;
    meshes.push(runMesh);
    for (const side of [-1, 1]) {
      const xs = side < 0 ? bankX.map(x => -x).reverse() : bankX;
      // a cool blue shade in the trough where the bank meets the run
      const g = strip(xs, 9, (x, h) => 0.86 + Math.min(1, h / S.bankHeight) * 0.14);
      const m = new THREE.Mesh(g, this.mats.snow[look.bank]);
      m.receiveShadow = true;
      meshes.push(m);
    }

    // ---- scenery
    const decor = this.decorate(ch, world);
    let decorMesh: THREE.Mesh | null = null;
    if (decor) {
      const m = new THREE.Mesh(decor, this.mats.prop);
      decorMesh = m;
      m.castShadow = this.shadows; m.receiveShadow = true;
      meshes.push(m);
    }
    // the finish: arch, banner and the chequered line
    if (ch.feature === 'finish') {
      const fs = ch.s0 + L / 2;
      const head = poseIn(ch, fs, 0, 0, v);
      const banner = new THREE.Mesh(new THREE.PlaneGeometry(13.5, 1.7), this.bannerMat);
      banner.position.set(v.x, v.y + 5.95, v.z);
      banner.rotation.y = -head;
      banner.translateZ(0.62);
      meshes.push(banner);
      const line = new THREE.Mesh(new THREE.PlaneGeometry(S.piste * 2, 1.2), this.chequerMat);
      line.position.set(v.x, v.y + 0.03, v.z);
      line.rotation.set(-Math.PI / 2 - Math.atan(ch.grade), -head, 0, 'YXZ');
      meshes.push(line);
    }
    for (const m of meshes) this.group.add(m);
    return { index: ch.index, meshes, s0: ch.s0, decor: decorMesh };
  }

  /** Everything that stands on this segment's snow, merged. */
  private decorate(ch: Chunk, world: World): THREE.BufferGeometry | null {
    const L = CFG.slope.chunkLength, S = CFG.slope;
    const rng = new Rng((ch.index + 1) * 7919 ^ world.seed);
    const merge = new Merger();
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), v = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    const put = (name: string, s: number, x: number, scale: number, turn = 0, sink = 0.25, tint = 1) => {
      const geo = this.assets.part(name);
      if (!geo) return;
      const h = snowHeight(s, x);
      const head = poseIn(ch, s, x, h - sink * scale, v);
      q.setFromAxisAngle(up, -head + turn);
      sc.setScalar(scale);
      m.compose(v, q, sc);
      merge.add(geo, m, tint);
    };
    /** Somewhere on a bank: `near` and `far` are metres out from the edge of the run. */
    const onBank = (name: string, near: number, far: number, sMin: number, sMax: number, turn = true) => {
      const side = rng.chance(0.5) ? -1 : 1;
      const x = side * (S.piste + rng.range(near, far));
      put(name, ch.s0 + rng.range(sMin, sMax), x, rng.range(0.8, 1.3), turn ? rng.range(-Math.PI, Math.PI) : rng.range(-0.3, 0.3));
    };
    const along = () => [0, L] as const;
    const [a, b] = along();
    const late = ch.feature === 'finish' || ch.feature === 'runout';
    const nearCamp = late || (ch.zone === 'forest' && world.finishS < Infinity);

    switch (ch.zone) {
      case 'summit':
        for (let i = 0; i < 3; i++) onBank('PP_Decor_Outcrop', 3, 22, a, b);
        if (rng.chance(0.6)) onBank('PP_Decor_Serac', 6, 24, a, b);
        for (let i = 0; i < 2; i++) onBank('PP_Obstacle_Rocks', 1.5, 8, a, b);
        // cliffs out on the snowfield
        for (let i = 0; i < 2; i++) put('PP_Decor_Outcrop', ch.s0 + rng.range(a, b), (rng.chance(0.5) ? -1 : 1) * (S.bank + rng.range(10, 60)), rng.range(2.5, 4.5), rng.range(-3, 3), 0.6);
        break;
      case 'icefall':
        for (let i = 0; i < 4; i++) onBank('PP_Decor_Serac', 3, 24, a, b);
        for (let i = 0; i < 2; i++) onBank('PP_Obstacle_Serac', 2, 14, a, b);
        for (let i = 0; i < 2; i++) onBank('PP_Obstacle_Ice', 1, 6, a, b, false);
        for (let i = 0; i < 2; i++) put('PP_Decor_Serac', ch.s0 + rng.range(a, b), (rng.chance(0.5) ? -1 : 1) * (S.bank + rng.range(8, 50)), rng.range(2, 3.5), rng.range(-3, 3), 0.6);
        break;
      case 'snowfield':
        if (rng.chance(0.7)) onBank('PP_Decor_Outcrop', 4, 22, a, b);
        if (rng.chance(0.3)) onBank('PP_Decor_Tents', 6, 18, a, b, false);
        if (rng.chance(0.45)) onBank('PP_Obstacle_Chorten', 3, 14, a, b, false);
        if (rng.chance(0.3)) onBank('PP_Decor_PineTall', 8, 24, a, b);
        for (let i = 0; i < 2; i++) onBank('PP_Obstacle_Rocks', 1.5, 10, a, b);
        put('PP_Decor_Outcrop', ch.s0 + rng.range(a, b), (rng.chance(0.5) ? -1 : 1) * (S.bank + rng.range(10, 60)), rng.range(2, 3.5), rng.range(-3, 3), 0.6);
        break;
      case 'forest':
        for (let i = 0; i < 7; i++) onBank('PP_Decor_PineTall', 2.5, 26, a, b);
        for (let i = 0; i < 3; i++) onBank('PP_Obstacle_Pine', 1.5, 12, a, b);
        if (rng.chance(nearCamp ? 0.8 : 0.2)) onBank('PP_Decor_HouseSmall', 6, 20, a, b, false);
        if (nearCamp && rng.chance(0.6)) onBank('PP_Decor_House', 7, 22, a, b, false);
        // a forest out across the snowfield
        for (let i = 0; i < 5; i++) put('PP_Decor_PineTall', ch.s0 + rng.range(a, b), (rng.chance(0.5) ? -1 : 1) * (S.bank + rng.range(4, 60)), rng.range(1.1, 1.8), rng.range(-3, 3), 0.4);
        break;
    }
    // prayer flags strung right across the run
    if (ch.feature === 'flags') put('PP_Decor_FlagLine', ch.s0 + L / 2, 0, 1, 0, 0);
    // base camp: the arch, tents and the village round it, and the monastery up on the bank
    if (ch.feature === 'finish') {
      put('PP_Finish_Arch', ch.s0 + L / 2, 0, 1, 0, 0);
      put('PP_Decor_Tents', ch.s0 + L * 0.3, -(S.piste + 4), 1.1, 0.4, 0.2);
      put('PP_Decor_Tents', ch.s0 + L * 0.8, S.piste + 5, 1.1, -0.5, 0.2);
      put('PP_Decor_FlagLine', ch.s0 + L * 0.85, 0, 1, 0, 0);
    }
    if (ch.feature === 'runout') {
      const k = ch.index % 3;
      put(k === 0 ? 'PP_Decor_Monastery' : 'PP_Decor_House', ch.s0 + rng.range(5, 35), (k === 1 ? -1 : 1) * (S.piste + rng.range(9, 16)), 1, rng.range(-0.4, 0.4), 0.3);
      for (let i = 0; i < 3; i++) onBank('PP_Decor_Tents', 4, 16, a, b, false);
      onBank('PP_Decor_HouseSmall', 6, 18, a, b, false);
      if (k !== 2) put('PP_Decor_FlagLine', ch.s0 + L * 0.5, 0, 1, 0, 0);
    }
    return merge.build();
  }
}
