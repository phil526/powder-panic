// The mountainside: one set of meshes per 40 m segment of the run. The run itself is a flat strip of groomed snow
// (or blue ice in the icefall) with banks of powder rising either side, painted with the snow tiles from art
// sheet 5. Beyond the banks the snowfield carries on out to the mist, so the edge of the world never shows.
// Scenery from the Blender kit (rock outcrops, ice towers, pines, tents, village houses, prayer flags) is merged
// into one mesh per segment, so a segment costs four draw calls whatever is on it.

import * as THREE from 'three';
import { CFG } from '../core/config';
import { Rng } from '../core/rng';
import { localPoint, rollHeight, type Chunk } from '../world/SlopePath';
import type { World } from '../world/World';
import type { Assets } from './assets';
import { atmos } from './Atmos';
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

const GRID_X: number[] = (() => {
  const S = CFG.slope, xs: number[] = [];
  for (let i = 0; i <= 6; i++) xs.push(-S.piste + (2 * S.piste * i) / 6);
  const out: number[] = [];
  for (let i = 1; i <= 10; i++) out.push(S.piste + ((S.bank - S.piste) * i) / 10);
  for (const o of SKIRT) out.push(S.bank + o);
  return [...out.map(x => -x).reverse(), ...xs, ...out];
})();

/**
 * The height of the snow as it is actually drawn (0.4.0): the mesh is a grid of triangles, so between its
 * vertices it is lower or higher than `snowHeight` (by metres out on the snowfield). Things that stand on the
 * snow use this, so nothing floats above a hollow or hides under a bump.
 */
export function groundHeight(s: number, x: number): number {
  const r0 = Math.floor(s / ROW) * ROW, t = (s - r0) / ROW;
  let i = 0;
  while (i < GRID_X.length - 2 && GRID_X[i + 1] < x) i++;
  const x0 = GRID_X[i], x1 = GRID_X[i + 1], u = clamp01((x - x0) / (x1 - x0));
  const ha = snowHeight(r0, x0), hb = snowHeight(r0, x1), hc = snowHeight(r0 + ROW, x0), hd = snowHeight(r0 + ROW, x1);
  // the two triangles of each cell: (a, b, c) and (b, d, c)
  return u + t <= 1 ? ha + u * (hb - ha) + t * (hc - ha) : hd + (1 - u) * (hc - hd) + (1 - t) * (hb - hd);
}
const clamp01 = (v: number) => v < 0 ? 0 : v > 1 ? 1 : v;
/** Scenery that sits in a drift of snow (0.4.0). */
const DRIFTED = new Set(['PP_Decor_Outcrop', 'PP_Obstacle_Rocks', 'PP_Obstacle_Boulder', 'PP_Decor_Serac', 'PP_Obstacle_Serac', 'PP_Obstacle_Ice']);

/** 0.8.0: whether a chunk is part of a tight corridor (pairs of chunks, about a third of the run). */
export function corridorAt(index: number, seed: number): boolean {
  const i = index >> 1;
  return hash(Math.floor(hash(Math.imul(i, 2654435761), seed * 40503 + 17) * 1e6), i + seed) < 0.33;
}

/** Track space to world space within one segment (it does not look at the neighbours, so it can be built early). */
function poseIn(ch: Chunk, s: number, x: number, y: number, out: THREE.Vector3): number {
  localPoint(ch.k, s - ch.s0, x, tmp);
  const c = Math.cos(ch.h0), sn = Math.sin(ch.h0);
  out.set(ch.x0 + tmp.x * c - tmp.z * sn, ch.e0 - ch.grade * (s - ch.s0) + rollHeight(ch, s) + y, ch.z0 + tmp.x * sn + tmp.z * c);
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
  bend: number[] = [];
  /** `flex` (0.7.0): how much it bends in the wind and the avalanche's air blast, per metre of its height. */
  add(geo: THREE.BufferGeometry, m: THREE.Matrix4, tint = 1, flex = 0): void {
    const p = geo.getAttribute('position'), n = geo.getAttribute('normal'), c = geo.getAttribute('color'), index = geo.getIndex();
    this.n3.getNormalMatrix(m);
    const base = this.pos.length / 3;
    const tall = flex * Math.hypot(m.elements[4], m.elements[5], m.elements[6]);
    for (let i = 0; i < p.count; i++) {
      this.bend.push(Math.max(0, p.getY(i)) * tall);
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
    g.setAttribute('bend', new THREE.Float32BufferAttribute(this.bend, 1));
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


// ---- 0.3.0: the three lanes, easy to read (Philip, 6 Dec: "the snow makes it a bit invisible")
/** Half the width of the lane overlay: just past the outer lanes' edges. */
const LANE_HALF = 4.8;
/** Metres of run one copy of the lane texture covers. */
const LANE_REPEAT = 6;

/**
 * The run's markings, painted once: raked corduroy down each lane with smooth snow between, two board grooves
 * down the middle of each, blue dye dashes on the two borders, the middle lane brighter and the outer two a
 * touch bluer. Returns the picture and a height map of the ridges (so the low sun catches them).
 */
function laneTextures(): { map: THREE.Texture; bump: THREE.Texture } {
  const W = 512, H = 512, pxm = W / (LANE_HALF * 2), pyv = H / LANE_REPEAT;
  const X = (m: number) => (m + LANE_HALF) * pxm;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d')!;
  const b = document.createElement('canvas'); b.width = W; b.height = H;
  const h = b.getContext('2d')!;
  h.fillStyle = '#808080'; h.fillRect(0, 0, W, H);
  const lanes = [-CFG.slope.laneWidth, 0, CFG.slope.laneWidth];
  lanes.forEach((cx, i) => {
    const x0 = X(cx - 1.3), x1 = X(cx + 1.3);
    // shade: the middle lane bright, the outer lanes a little bluer
    g.fillStyle = i === 1 ? 'rgba(255,255,255,0.22)' : 'rgba(92,140,228,0.14)';
    g.fillRect(x0, 0, x1 - x0, H);
    // corduroy: fine raked ridges down the lane
    for (let x = x0 + 3; x < x1 - 3; x += 7) {
      const edge = Math.min(1, Math.min(x - x0, x1 - x) / 14);
      g.fillStyle = `rgba(64,96,168,${0.2 * edge})`; g.fillRect(x, 0, 3, H);
      g.fillStyle = `rgba(255,255,255,${0.3 * edge})`; g.fillRect(x + 3.5, 0, 2, H);
      h.fillStyle = `rgba(30,30,30,${0.8 * edge})`; h.fillRect(x, 0, 3, H);
      h.fillStyle = `rgba(230,230,230,${0.8 * edge})`; h.fillRect(x + 3.5, 0, 2.5, H);
    }
    // two grooves cut by the boards before her, down the middle of the lane
    for (const o of [-0.16, 0.16]) {
      g.strokeStyle = 'rgba(44,72,140,0.42)'; g.lineWidth = 4; g.beginPath();
      for (let y = 0; y <= H; y += 16) { const x = X(cx + o) + Math.sin((y / H) * Math.PI * 2) * 2.5; y ? g.lineTo(x, y) : g.moveTo(x, y); }
      g.stroke();
      h.strokeStyle = '#000'; h.lineWidth = 5; h.beginPath(); h.moveTo(X(cx + o), 0); h.lineTo(X(cx + o), H); h.stroke();
    }
  });
  // blue dye dashes on the two borders between the lanes (3 m on, 3 m off)
  for (const bx of [-CFG.slope.laneWidth / 2, CFG.slope.laneWidth / 2]) {
    const x = X(bx);
    g.fillStyle = 'rgba(120,170,240,0.35)'; g.fillRect(x - 6, 0, 12, pyv * 3);
    g.fillStyle = 'rgba(26,104,232,0.85)'; g.fillRect(x - 3, 4, 6, pyv * 3 - 8);
  }
  const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; map.wrapT = THREE.RepeatWrapping; map.anisotropy = 8;
  const bump = new THREE.CanvasTexture(b); bump.wrapT = THREE.RepeatWrapping; bump.anisotropy = 8;
  return { map, bump };
}

/** Orange snow-fence netting (a picture with holes). */
function fenceTexture(): THREE.Texture {
  const c = document.createElement('canvas'); c.width = 128; c.height = 64;
  const g = c.getContext('2d')!;
  g.strokeStyle = '#ff6a12'; g.lineWidth = 3;
  for (let x = -64; x < 192; x += 12) { g.beginPath(); g.moveTo(x, 64); g.lineTo(x + 32, 0); g.stroke(); g.beginPath(); g.moveTo(x, 0); g.lineTo(x + 32, 64); g.stroke(); }
  g.fillStyle = '#ff6a12'; g.fillRect(0, 0, 128, 5); g.fillRect(0, 59, 128, 5);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; t.anisotropy = 4;
  return t;
}

/** Give a geometry one colour per vertex, from `colour(y)` (its height). */
function paint(geo: THREE.BufferGeometry, colour: (y: number) => number): THREE.BufferGeometry {
  const p = geo.getAttribute('position'), col: number[] = [], c = new THREE.Color();
  for (let i = 0; i < p.count; i++) { c.setHex(colour(p.getY(i))); col.push(c.r, c.g, c.b); }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return geo;
}
/** A piste marker pole: orange and black bands. */
const POLE_GEO = paint(new THREE.CylinderGeometry(0.05, 0.05, 1.3, 6, 6).translate(0, 0.55, 0), y => (Math.floor((y + 0.2) / 0.25) % 2 ? 0x1b1f2e : 0xff6a12));
/** A race gate: two poles and a panel between them, red or blue. */
const GATE_GEO = {
  red: paint(mergeKit([new THREE.CylinderGeometry(0.04, 0.04, 2.1, 6).translate(-0.5, 0.95, 0), new THREE.CylinderGeometry(0.04, 0.04, 2.1, 6).translate(0.5, 0.95, 0), new THREE.BoxGeometry(1, 0.8, 0.03).translate(0, 1.5, 0)]), y => (y > 1.08 && y < 1.92 ? 0xe2262e : 0x2a2f45)),
  blue: paint(mergeKit([new THREE.CylinderGeometry(0.04, 0.04, 2.1, 6).translate(-0.5, 0.95, 0), new THREE.CylinderGeometry(0.04, 0.04, 2.1, 6).translate(0.5, 0.95, 0), new THREE.BoxGeometry(1, 0.8, 0.03).translate(0, 1.5, 0)]), y => (y > 1.08 && y < 1.92 ? 0x1f62e8 : 0x2a2f45)),
};
const FENCE_POST = paint(new THREE.CylinderGeometry(0.05, 0.05, 1.15, 5).translate(0, 0.45, 0), () => 0x5a4a3a);
const IDENTITY = new THREE.Matrix4();
/** 0.7.0: what bends in the wind and the avalanche's air blast, and how much (per metre of height). */
const FLEX: Record<string, number> = {
  PP_Decor_PineTall: 0.2, PP_Decor_Pine: 0.22, PP_Obstacle_Pine: 0.22, PP_Decor_FlagLine: 0.5, PP_Decor_Tents: 0.7,
  PP_Decor_HighCamp: 0.6, PP_Decor_Tent: 0.7,
};
/**
 * A copy of a Blender piece laid along the run (0.6.0): its -Z (down the run) becomes distance down the run from
 * `s`, its X the distance across from `x`, its Y the height over the snow there. `stretch` shortens it.
 */
function bendAlong(geo: THREE.BufferGeometry, ch: Chunk, s: number, x: number, stretch = 1): THREE.BufferGeometry {
  const p = geo.getAttribute('position'), n = geo.getAttribute('normal');
  const pos = new Float32Array(p.count * 3), nor = new Float32Array(p.count * 3), w = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    const ss = s - p.getZ(i) * stretch, xx = x + p.getX(i);
    const head = poseIn(ch, ss, xx, snowHeight(ss, xx) + p.getY(i) - 0.05, w);
    pos[i * 3] = w.x; pos[i * 3 + 1] = w.y; pos[i * 3 + 2] = w.z;
    const c = Math.cos(-head), sn = Math.sin(-head), nx = n.getX(i), nz = n.getZ(i);
    nor[i * 3] = nx * c + nz * sn; nor[i * 3 + 1] = n.getY(i); nor[i * 3 + 2] = -nx * sn + nz * c;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  const col = geo.getAttribute('color');
  if (col) g.setAttribute('color', col);
  g.setIndex(geo.getIndex());
  return g;
}

/** Join a few simple shapes into one (position, normal and index only). */
function mergeKit(list: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [], idx: number[] = [];
  for (const geo of list) {
    const base = pos.length / 3, p = geo.getAttribute('position'), n = geo.getAttribute('normal'), ix = geo.getIndex()!;
    for (let i = 0; i < p.count; i++) { pos.push(p.getX(i), p.getY(i), p.getZ(i)); nor.push(n.getX(i), n.getY(i), n.getZ(i)); }
    for (let i = 0; i < ix.count; i++) idx.push(base + ix.getX(i));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setIndex(idx);
  return g;
}

export class SlopeView {
  readonly group = new THREE.Group();
  private built: Built[] = [];
  private generation = -1;
  private bannerMat = new THREE.MeshBasicMaterial({ map: bannerTexture(), side: THREE.DoubleSide });
  private chequerMat = new THREE.MeshLambertMaterial({ map: chequerTexture(), polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  /** Shadows from the scenery (High graphics). */
  shadows = true;
  private laneMat: THREE.MeshLambertMaterial;
  private fenceMat = new THREE.MeshLambertMaterial({ map: fenceTexture(), alphaTest: 0.5, side: THREE.DoubleSide });
  /** How many segments are built (for tests). */
  get count(): number { return this.built.length; }

  constructor(private mats: Materials, private assets: Assets) {
    const t = laneTextures();
    this.laneMat = atmos(new THREE.MeshLambertMaterial({ map: t.map, bumpMap: t.bump, bumpScale: 1.6, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), 'plain');
    atmos(this.fenceMat, 'plain');
  }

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

    // ---- the lane markings over the run (0.3.0), unless it is the flat at base camp
    if (ch.feature !== 'runout') {
      const pos: number[] = [], uv: number[] = [], idx: number[] = [];
      for (let r = 0; r <= rows; r++) {
        const s = ch.s0 + r * ROW;
        for (const x of [-LANE_HALF, LANE_HALF]) {
          poseIn(ch, s, x, 0.015, v);
          pos.push(v.x, v.y, v.z);
          uv.push(x < 0 ? 0 : 1, s / LANE_REPEAT);
        }
      }
      for (let r = 0; r < rows; r++) { const a = r * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.setIndex(idx); g.computeVertexNormals(); g.computeBoundingSphere();
      const lanes = new THREE.Mesh(g, this.laneMat);
      lanes.renderOrder = 1; lanes.receiveShadow = true;
      meshes.push(lanes);
      // orange snow fences along both outer edges, in sections with gaps (flat stand-in only when the Blender fence is missing)
      const fp: number[] = [], fu: number[] = [], fi: number[] = [];
      const FX = S.piste + 0.4;
      if (!this.assets.part('PP_Mark_Fence')) for (let s = ch.s0 + 1; s < ch.s0 + L - 1; s += 9) for (const side of [-1, 1]) {
        const s1 = Math.min(s + 6.5, ch.s0 + L - 0.5), base = fp.length / 3;
        for (const [ss, u] of [[s, 0], [s1, (s1 - s) / 1.6]] as const) for (const [y, vv] of [[0, 0], [0.95, 1]] as const) {
          poseIn(ch, ss, side * FX, snowHeight(ss, side * FX) + y - 0.05, v);
          fp.push(v.x, v.y, v.z); fu.push(u, vv);
        }
        fi.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
      }
      if (fp.length) {
        const fg = new THREE.BufferGeometry();
        fg.setAttribute('position', new THREE.Float32BufferAttribute(fp, 3));
        fg.setAttribute('uv', new THREE.Float32BufferAttribute(fu, 2));
        fg.setIndex(fi); fg.computeVertexNormals(); fg.computeBoundingSphere();
        const fence = new THREE.Mesh(fg, this.fenceMat);
        fence.receiveShadow = true;
        meshes.push(fence);
      }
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
      const bannerGeo = this.assets.part('PP_Finish_Banner');
      const banner = bannerGeo ? new THREE.Mesh(bannerGeo, this.mats.prop) : new THREE.Mesh(new THREE.PlaneGeometry(13.5, 1.7), this.bannerMat);
      banner.castShadow = this.shadows;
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
      // 0.4.0: stand on the snow as it is drawn, at the lowest point under the footprint, so nothing floats
      const bb = geo.boundingBox!;
      const r = Math.min(4, Math.max(bb.max.x - bb.min.x, bb.max.z - bb.min.z) * 0.3 * scale);
      let h = groundHeight(s, x);
      for (const [ds, dx] of [[r, 0], [-r, 0], [0, r], [0, -r]]) h = Math.min(h, groundHeight(s + ds, x + dx));
      // rocks and ice sit in a drift of snow, piled up on the uphill side
      if (DRIFTED.has(name)) {
        const dg = this.assets.part('PP_Decor_Drift');
        if (dg) {
          const dh = poseIn(ch, s, x, h - 0.05, v);
          q.setFromAxisAngle(up, -dh); sc.set(scale * Math.max(1, r * 1.1), scale * 1.1, scale * Math.max(1, r * 1.1));
          m.compose(v, q, sc);
          merge.add(dg, m, 1);
        }
      }
      const head = poseIn(ch, s, x, h - sink * scale, v);
      q.setFromAxisAngle(up, -head + turn);
      sc.setScalar(scale);
      m.compose(v, q, sc);
      merge.add(geo, m, tint, FLEX[name] ?? 0);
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
    // 0.4.0, the Everest route (Philip: "more realistic"): chances per segment of a fixed rope down the edge of
    // the run, a cairn with prayer flags, oxygen bottles, a high camp, a ladder over a crevasse, a yak train
    const everest = (rope: number, cairn: number, o2: number, camp: number, ladder: number, yaks: number) => {
      if (rng.chance(rope)) {
        const side = rng.chance(0.5) ? -1 : 1, s0 = ch.s0 + rng.range(6, L - 6);
        put('PP_Decor_FixedRope', s0, side * (S.piste + rng.range(1.2, 2.2)), 1, rng.range(-0.08, 0.08), 0.05);
      }
      if (rng.chance(cairn)) onBank('PP_Decor_Cairn', 2.5, 12, a, b);
      if (rng.chance(o2)) onBank('PP_Decor_Oxygen', 1.2, 6, a, b);
      if (rng.chance(camp)) onBank('PP_Decor_HighCamp', 5, 16, a, b, false);
      if (rng.chance(ladder)) onBank('PP_Decor_Ladder', 3, 12, a, b, false);
      if (rng.chance(yaks)) {
        // a string of three yaks plodding down beside the run
        const side = rng.chance(0.5) ? -1 : 1, x0 = side * (S.piste + rng.range(4, 9)), s0 = ch.s0 + rng.range(8, L - 10);
        for (let k = 0; k < 3; k++) put('PP_Obstacle_Yak', s0 + k * 3.2, x0 + rng.range(-0.4, 0.4), rng.range(0.85, 1.0), Math.PI + rng.range(-0.2, 0.2), 0.08);
      }
    };
    const nearCamp = late || (ch.zone === 'forest' && world.finishS < Infinity);

    // ---- 0.3.0: marker poles down both edges of the run every 10 m, fence posts, and a pair of race gates
    // (red on the left, blue on the right) every 40 m
    if (!late) {
      const kit = (geo: THREE.BufferGeometry, s: number, x: number, flex = 0.6, turn = 0) => {
        const head = poseIn(ch, s, x, snowHeight(s, x) - 0.12, v);
        q.setFromAxisAngle(up, -head + turn); sc.setScalar(1);
        m.compose(v, q, sc);
        merge.add(geo, m, 1, flex);
      };
      const pole = this.assets.part('PP_Mark_Pole') ?? POLE_GEO;
      const gates = { red: this.assets.part('PP_Mark_GateRed') ?? GATE_GEO.red, blue: this.assets.part('PP_Mark_GateBlue') ?? GATE_GEO.blue };
      for (let s = ch.s0 + 5; s < ch.s0 + L; s += 10) {
        const gate = Math.round(s - ch.s0 - 5) === 20;
        for (const side of [-1, 1]) {
          if (gate) kit(side < 0 ? gates.red : gates.blue, s, side * (S.piste - 0.35));
          else kit(pole, s, side * (S.piste - 0.9));
        }
      }
      // 0.7.0: bamboo wands with pennants half way between the poles, so something flicks past every 5 m
      const wands = [this.assets.part('PP_Mark_WandRed'), this.assets.part('PP_Mark_WandYellow')];
      if (wands[0] && wands[1]) for (let s = ch.s0 + 10, i = 0; s < ch.s0 + L; s += 10, i++) {
        for (const side of [-1, 1]) kit(wands[(i + (side > 0 ? 1 : 0)) % 2]!, s, side * (S.piste - 0.55), 1.2, side > 0 ? Math.PI : 0);
      }
      const fence = this.assets.part('PP_Mark_Fence');
      for (let s = ch.s0 + 1; s < ch.s0 + L - 1; s += 9) for (const side of [-1, 1]) {
        if (fence) {
          // the Blender fence section, bent over the snow so it follows the slope and the curve of the run
          const s1 = Math.min(s + 6.5, ch.s0 + L - 0.5);
          merge.add(bendAlong(fence, ch, s, side * (S.piste + 0.4), (s1 - s) / 6.5), IDENTITY);
        } else for (const d of [0, 3.25, 6.5]) {
          if (s + d < ch.s0 + L - 0.5) kit(FENCE_POST, s + d, side * (S.piste + 0.4));
        }
      }
    }

    // ---- 0.8.0 (Philip: "tight corridors"): stretches of about 80 m where pines, ice walls or seracs crowd right up
    // to the fence on both sides, so the speed shows against them streaming past
    if (!late && ch.index > 2 && corridorAt(ch.index, world.seed)) {
      const crng = new Rng((ch.index + 3) * 104729 ^ world.seed);
      const kinds: Record<string, [string, number, number, number][]> = {
        // model, spacing (m), scale min, scale max
        summit: [['PP_Decor_Outcrop', 7, 0.55, 0.85], ['PP_Decor_Serac', 9, 0.6, 0.9]],
        icefall: [['PP_Decor_Serac', 5.5, 0.7, 1.05], ['PP_Obstacle_Ice', 7, 1.3, 1.8]],
        snowfield: [['PP_Decor_PineTall', 5, 0.8, 1.15], ['PP_Decor_Outcrop', 12, 0.5, 0.7]],
        forest: [['PP_Decor_PineTall', 4.2, 0.85, 1.3]],
      };
      for (const side of [-1, 1]) for (const [name, gap, lo, hi] of kinds[ch.zone]) {
        for (let s = ch.s0 + crng.range(0, gap); s < ch.s0 + L; s += gap * crng.range(0.8, 1.2)) {
          const near = name === 'PP_Decor_Outcrop' || name === 'PP_Obstacle_Ice' ? 1.6 : 2.2;
          put(name, s, side * (S.piste + near + crng.range(0, 1.8)), crng.range(lo, hi), crng.range(-Math.PI, Math.PI), 0.3);
        }
      }
    }

    switch (ch.zone) {
      case 'summit':
        everest(0.45, 0.35, 0.2, 0.15, 0, 0);
        for (let i = 0; i < 3; i++) onBank('PP_Decor_Outcrop', 3, 22, a, b);
        if (rng.chance(0.6)) onBank('PP_Decor_Serac', 6, 24, a, b);
        for (let i = 0; i < 2; i++) onBank('PP_Obstacle_Rocks', 1.5, 8, a, b);
        // cliffs out on the snowfield
        for (let i = 0; i < 2; i++) put('PP_Decor_Outcrop', ch.s0 + rng.range(a, b), (rng.chance(0.5) ? -1 : 1) * (S.bank + rng.range(10, 60)), rng.range(2.5, 4.5), rng.range(-3, 3), 0.6);
        break;
      case 'icefall':
        everest(0.35, 0, 0, 0, 0.55, 0);
        for (let i = 0; i < 4; i++) onBank('PP_Decor_Serac', 3, 24, a, b);
        for (let i = 0; i < 2; i++) onBank('PP_Obstacle_Serac', 2, 14, a, b);
        for (let i = 0; i < 2; i++) onBank('PP_Obstacle_Ice', 1, 6, a, b, false);
        for (let i = 0; i < 2; i++) put('PP_Decor_Serac', ch.s0 + rng.range(a, b), (rng.chance(0.5) ? -1 : 1) * (S.bank + rng.range(8, 50)), rng.range(2, 3.5), rng.range(-3, 3), 0.6);
        break;
      case 'snowfield':
        everest(0.2, 0.4, 0.25, 0.3, 0, 0.15);
        if (rng.chance(0.7)) onBank('PP_Decor_Outcrop', 4, 22, a, b);
        if (rng.chance(0.3)) onBank('PP_Decor_Tents', 6, 18, a, b, false);
        if (rng.chance(0.45)) onBank('PP_Obstacle_Chorten', 3, 14, a, b, false);
        if (rng.chance(0.3)) onBank('PP_Decor_PineTall', 8, 24, a, b);
        for (let i = 0; i < 2; i++) onBank('PP_Obstacle_Rocks', 1.5, 10, a, b);
        put('PP_Decor_Outcrop', ch.s0 + rng.range(a, b), (rng.chance(0.5) ? -1 : 1) * (S.bank + rng.range(10, 60)), rng.range(2, 3.5), rng.range(-3, 3), 0.6);
        break;
      case 'forest':
        everest(0, 0.1, 0, 0, 0, nearCamp ? 0.7 : 0.25);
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
    if (ch.feature === 'runout' || ch.feature === 'finish') everest(0, 0, 0, 0, 0, 0.8);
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
