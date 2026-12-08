// The chase (0.2.0, Philip: "make it feel more realistic in terms of a chase away"). Things the avalanche does
// that are seen from the chase camera even though the wave itself is behind it:
//   - debris: rocks, logs, ice, a sledge, a pine and a tent it has swallowed, flung down the banks past her,
//   - cracks racing across the run ahead and slabs of snow breaking off the banks when it is close.
// Everything is pooled and kept off the three lanes (debris flies down the banks), so none of it can be mistaken
// for an obstacle she has to deal with.

import * as THREE from 'three';
import { atmos } from './Atmos';
import { CFG } from '../core/config';
import { Rng, clamp } from '../core/rng';
import type { World } from '../world/World';
import type { Assets } from './assets';
import type { Materials } from './Renderer';
import { snowHeight } from './SlopeView';

const pose = { x: 0, y: 0, z: 0, heading: 0 };

/** Debris kinds: the Blender part and how big it flies (it is a broken-off piece, not the whole thing). */
const DEBRIS: Record<string, { part: string; scale: number }> = {
  rocks: { part: 'PP_Obstacle_Rocks', scale: 0.7 },
  boulder: { part: 'PP_Obstacle_Boulder', scale: 0.38 },
  log: { part: 'PP_Obstacle_Log', scale: 0.8 },
  ice: { part: 'PP_Obstacle_Ice', scale: 0.7 },
  sledge: { part: 'PP_Obstacle_Sledge', scale: 0.75 },
  pine: { part: 'PP_Obstacle_Pine', scale: 0.4 },
  tent: { part: 'PP_Obstacle_Tent', scale: 0.55 },
  serac: { part: 'PP_Obstacle_Serac', scale: 0.3 },
  flagline: { part: 'PP_Obstacle_Flagline', scale: 0.45 },
};
/** What the mountain throws, by zone, when it is not something it has just swallowed. */
const ZONE_DEBRIS: Record<string, string[]> = {
  summit: ['rocks', 'boulder', 'ice', 'flagline'],
  icefall: ['ice', 'ice', 'serac', 'rocks'],
  snowfield: ['rocks', 'sledge', 'tent', 'log'],
  forest: ['log', 'pine', 'pine', 'rocks'],
};

interface Debris { mesh: THREE.Mesh; kind: string; s: number; x: number; y: number; vs: number; vx: number; vy: number; rx: number; ry: number; rz: number; wx: number; wy: number; wz: number; age: number; size: number; }
interface Crack { mesh: THREE.Mesh; s: number; side: number; age: number; }
interface Slab { mesh: THREE.Mesh; s: number; x: number; age: number; side: number; }

function crackTexture(rng: Rng): THREE.Texture {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 64;
  const g = c.getContext('2d')!;
  // one jagged path, stroked twice (a wide pale shadow, then the dark crack)
  const pts: [number, number][] = [];
  let py = 32;
  for (let x = 0; x <= 1024 + 30; x += 24 + rng.next() * 30) { pts.push([x, py]); py = clamp(py + (rng.next() - 0.5) * 22, 14, 50); }
  const line = (w: number, colour: string) => {
    g.strokeStyle = colour; g.lineWidth = w; g.lineJoin = 'miter'; g.beginPath();
    pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.stroke();
  };
  // a pale blue shadow in the snow either side of a thin dark line: a fresh crack, not a hole to hop
  line(30, 'rgba(110,140,195,0.45)');
  line(14, 'rgba(32,52,100,0.95)');
  // little branches
  g.strokeStyle = 'rgba(40,62,112,0.75)'; g.lineWidth = 5;
  for (let i = 0; i < 14; i++) {
    const x = rng.next() * 1024, y = 32;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + (rng.next() - 0.5) * 50, y + (rng.next() < 0.5 ? -1 : 1) * (12 + rng.next() * 18)); g.stroke();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  return t;
}

export class ChaseFX {
  readonly group = new THREE.Group();
  private rng = new Rng(31);
  private debris: Debris[] = [];
  private spare = new Map<string, THREE.Mesh[]>();
  private cracks: Crack[] = [];
  private slabs: Slab[] = [];
  private crackTex: THREE.Texture;
  private slabGeo = new THREE.BoxGeometry(3.6, 0.55, 2.6).translate(0, -0.27, 0);
  private slabMat = atmos(new THREE.MeshLambertMaterial({ color: 0xf1f5ff }), 'plain');
  private slabModelMat = atmos(new THREE.MeshLambertMaterial({ vertexColors: true }), 'plain');
  private nextDebris = 2;
  private nextCrack = 4;
  private generation = -1;
  /** Things that happen here, for sound and shakes (set by the game). */
  onCrack: (() => void) | null = null;
  onSlab: (() => void) | null = null;

  constructor(private mats: Materials, private assets: Assets) {
    this.crackTex = crackTexture(new Rng(5));
  }

  private take(kind: string): THREE.Mesh | null {
    const reuse = this.spare.get(kind)?.pop();
    if (reuse) { reuse.visible = true; return reuse; }
    const geo = this.assets.part(DEBRIS[kind].part);
    if (!geo) return null;
    const m = new THREE.Mesh(geo, this.mats.prop);
    m.userData.kind = kind;
    this.group.add(m);
    return m;
  }

  private give(m: THREE.Mesh): void {
    m.visible = false;
    const k = m.userData.kind as string;
    if (!this.spare.has(k)) this.spare.set(k, []);
    this.spare.get(k)!.push(m);
  }

  /** Throw a piece of debris out of the front of the wave. `kind` null = whatever this part of the mountain has. */
  fling(world: World, kind: string | null, s = world.avalanche.s - 1, xHint = 0): void {
    if (this.debris.length >= 14) return;
    const rng = this.rng;
    const k = kind && DEBRIS[kind] ? kind : rng.pick(ZONE_DEBRIS[world.path.chunkAt(Math.max(world.path.chunks[0]?.s0 ?? 0, s)).zone] ?? ZONE_DEBRIS.summit);
    const mesh = this.take(k);
    if (!mesh) return;
    // down the banks either side, never over the lanes
    const side = xHint ? Math.sign(xHint) : rng.chance(0.5) ? -1 : 1;
    const x = side * (CFG.slope.piste + 1.2 + rng.next() * 6);
    const p = world.player;
    const size = DEBRIS[k].scale * (0.8 + rng.next() * 0.4);
    this.debris.push({
      mesh, kind: k, s, x, y: snowHeight(s, x) + 1 + rng.next() * 2,
      vs: Math.max(world.avalanche.speed, p.speed) + 5 + rng.next() * 7, vx: -side * (0.3 + rng.next() * 1.2), vy: 3 + rng.next() * 5,
      rx: rng.next() * 6, ry: rng.next() * 6, rz: rng.next() * 6,
      wx: (rng.next() - 0.5) * 9, wy: (rng.next() - 0.5) * 5, wz: (rng.next() - 0.5) * 9, age: 0, size,
    });
  }

  /** A crack racing across the run `ahead` metres in front of her, and a slab breaking off a bank beside it. */
  crack(world: World, ahead: number): void {
    const p = world.player;
    // not across an obstacle row, where it could read as one: try a few places
    let s = NaN;
    for (let tries = 0; tries < 8 && isNaN(s); tries++) {
      const at = p.s + ahead + tries * 3;
      if (!world.obstacles.active.some(ob => Math.abs(ob.s - at) < 4.5)) s = at;
    }
    if (isNaN(s)) return;
    let c = this.cracks.find(k => k.age < 0);
    if (!c) {
      if (this.cracks.length >= 4) return;
      const mat = new THREE.MeshBasicMaterial({ map: this.crackTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 });
      const W = CFG.slope.piste * 2 + 3;
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(W, 2.6).translate(W / 2, 0, 0).rotateX(-Math.PI / 2), mat);
      mesh.renderOrder = 2;
      this.group.add(mesh);
      c = { mesh, s: 0, side: 1, age: -1 };
      this.cracks.push(c);
    }
    c.s = s; c.side = this.rng.chance(0.5) ? -1 : 1; c.age = 0;
    (c.mesh.material as THREE.MeshBasicMaterial).map!.offset.x = this.rng.next();
    c.mesh.visible = true;
    this.onCrack?.();
    // a slab of the bank at the end the crack runs out to lets go
    let sl = this.slabs.find(k => k.age < 0);
    if (!sl && this.slabs.length < 4) {
      // 0.6.0: the Blender slab (jagged, an icy layer down its sides) when it loaded
      const sg = this.assets.part('PP_FX_Slab');
      const mesh = sg ? new THREE.Mesh(sg, this.slabModelMat) : new THREE.Mesh(this.slabGeo, this.slabMat);
      mesh.castShadow = false; mesh.receiveShadow = true;
      this.group.add(mesh);
      sl = { mesh, s: 0, x: 0, age: -1, side: 1 };
      this.slabs.push(sl);
    }
    if (sl) {
      sl.side = -c.side; sl.s = s + 1; sl.x = sl.side * (CFG.slope.piste + 3.2); sl.age = 0; sl.mesh.visible = true;
      this.onSlab?.();
    }
  }

  reset(): void {
    for (const d of this.debris) this.give(d.mesh);
    this.debris.length = 0;
    for (const c of this.cracks) { c.age = -1; c.mesh.visible = false; }
    for (const s of this.slabs) { s.age = -1; s.mesh.visible = false; }
    this.nextDebris = 2; this.nextCrack = 4;
  }

  /** `close` 0..1: how near the avalanche is. `running` false = nothing new starts (title screen, game over). */
  update(dt: number, world: World, close: number, running: boolean): void {
    if (world.generation !== this.generation) { this.reset(); this.generation = world.generation; }
    const path = world.path, rng = this.rng, p = world.player;
    const first = path.chunks[0]?.s0 ?? 0;

    // ---- new debris: more the closer it is
    if (running) {
      this.nextDebris -= dt;
      if (this.nextDebris <= 0) {
        this.fling(world, null);
        this.nextDebris = 3.4 - close * 2.6 + rng.next() * 1.2;
      }
      this.nextCrack -= dt;
      if (this.nextCrack <= 0) {
        if (close > 0.45) this.crack(world, 16 + rng.next() * 12);
        this.nextCrack = 5.5 - close * 3 + rng.next() * 2.5;
      }
    }

    // ---- debris: flies, tumbles, bounces down the bank
    for (let i = this.debris.length - 1; i >= 0; i--) {
      const d = this.debris[i];
      d.age += dt;
      d.s += d.vs * dt; d.x += d.vx * dt; d.vy -= 16 * dt; d.y += d.vy * dt;
      // keep to the banks
      const minX = CFG.slope.piste + 0.6;
      if (Math.abs(d.x) < minX) { d.x = Math.sign(d.x || 1) * minX; d.vx = -d.vx * 0.5; }
      const ground = snowHeight(d.s, d.x) + 0.25 * d.size;
      if (d.y < ground) {
        d.y = ground;
        if (d.vy < -1.5) { d.vy = -d.vy * 0.42; d.wx *= 0.8; d.wz *= 0.8; d.vs *= 0.94; }
        else d.vy = 0;
      }
      // it is carried down the mountain by the flow: it keeps overtaking her until it is well ahead
      if (d.s < p.s + 25) d.vs = Math.max(d.vs, p.speed + 3);
      d.rx += d.wx * dt; d.ry += d.wy * dt; d.rz += d.wz * dt;
      const gone = d.age > 7 || d.s > p.s + 60 || d.s < first;
      if (gone) { this.give(d.mesh); this.debris.splice(i, 1); continue; }
      path.pose(d.s, d.x, d.y, pose);
      d.mesh.position.set(pose.x, pose.y, pose.z);
      d.mesh.rotation.set(d.rx, d.ry - pose.heading, d.rz);
      const grow = Math.min(1, d.age * 4) * (d.s > p.s + 45 ? Math.max(0, (p.s + 60 - d.s) / 15) : 1);
      d.mesh.scale.setScalar(d.size * grow);
    }

    // ---- cracks: run across the run in about half a second, then fade
    for (const c of this.cracks) {
      if (c.age < 0) continue;
      c.age += dt;
      if (c.age > 3.2 || c.s < p.s - 12) { c.age = -1; c.mesh.visible = false; continue; }
      path.pose(c.s, c.side * (CFG.slope.piste + 1.5), 0.03, pose);
      c.mesh.position.set(pose.x, pose.y, pose.z);
      c.mesh.rotation.set(-Math.atan(path.gradeAt(c.s)), -pose.heading, 0, 'YXZ');
      const run = Math.min(1, c.age / 0.5);
      c.mesh.scale.set(-c.side * (run * (2 - run)), 1, 1);
      (c.mesh.material as THREE.MeshBasicMaterial).opacity = c.age > 2.4 ? Math.max(0, 1 - (c.age - 2.4) / 0.8) : 1;
    }

    // ---- slabs: a block of the bank breaks away, slides down towards the run and sinks
    for (const sl of this.slabs) {
      if (sl.age < 0) continue;
      sl.age += dt;
      if (sl.age > 3.5 || sl.s < p.s - 15) { sl.age = -1; sl.mesh.visible = false; continue; }
      const t = Math.min(1, sl.age / 1.6);
      const x = sl.x - sl.side * t * 2.2;
      path.pose(sl.s, x, snowHeight(sl.s, x) + 0.1 - Math.max(0, sl.age - 1.6) * 0.5, pose);
      sl.mesh.position.set(pose.x, pose.y, pose.z);
      sl.mesh.rotation.set(-Math.atan(path.gradeAt(sl.s)) + Math.sin(sl.age * 9) * 0.05 * (1 - t), -pose.heading, sl.side * (0.35 - t * 0.2), 'YXZ');
    }
  }
}
