// 0.4.0, her board leaves a track (Philip: "more realistic", idea 2): a carved line in the snow behind her that
// stays where she rode, deeper and wider on hard carves, broken where she was in the air, with a crater where she
// lands. Positions are kept in the world, so the line stays put as the camera moves on.

import * as THREE from 'three';
import { atmos } from './Atmos';
import { clamp } from '../core/rng';
import type { World } from '../world/World';

const MAX = 420;                 // points kept (about 170 m of track)
const STEP = 0.4;                // metres between points
const CRATERS = 8;
const pose = { x: 0, y: 0, z: 0, heading: 0 };

function craterTexture(): THREE.Texture {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const r = g.createRadialGradient(32, 32, 4, 32, 32, 31);
  r.addColorStop(0, 'rgba(110,140,196,0.55)'); r.addColorStop(0.6, 'rgba(130,160,210,0.4)'); r.addColorStop(0.85, 'rgba(255,255,255,0.5)'); r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r; g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

export class TrackFX {
  readonly group = new THREE.Group();
  private pos = new Float32Array(MAX * 4 * 3);
  private col = new Float32Array(MAX * 4 * 4);
  private n = 0;                 // points in use (a ring buffer laid out in order by rebuild)
  private pts: { x: number; y: number; z: number; rx: number; rz: number; w: number; a: number }[] = [];
  private lastS = -Infinity;
  private mesh: THREE.Mesh;
  private craters: THREE.Mesh[] = [];
  private nextCrater = 0;
  private generation = -1;
  private wasGrounded = true;

  constructor() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 4));
    const idx: number[] = [];
    // four edges per point across the track: a bright lip of thrown-up snow, the dark groove, the other lip
    for (let i = 0; i < MAX - 1; i++) for (let k = 0; k < 3; k++) { const a = i * 4 + k; idx.push(a, a + 4, a + 1, a + 1, a + 4, a + 5); }
    g.setIndex(idx);
    g.setDrawRange(0, 0);
    this.mesh = new THREE.Mesh(g, atmos(new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }), 'plain'));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
    this.group.add(this.mesh);
    const ct = craterTexture();
    const cm = atmos(new THREE.MeshBasicMaterial({ map: ct, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }), 'plain');
    const cg = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    for (let i = 0; i < CRATERS; i++) { const m = new THREE.Mesh(cg, cm); m.visible = false; m.renderOrder = 2; this.group.add(m); this.craters.push(m); }
  }

  /** A crater where she lands (bigger for a heavy landing). */
  land(world: World, hard: boolean): void {
    const p = world.player;
    world.path.pose(p.s, p.x, 0.03, pose);
    const m = this.craters[this.nextCrater++ % CRATERS];
    m.position.set(pose.x, pose.y, pose.z);
    m.rotation.set(0, -pose.heading, 0);
    m.rotateX(-Math.atan(world.path.gradeAt(p.s)));
    const k = hard ? 2.0 : 1.4;
    m.scale.set(k * 0.9, 1, k * 1.5);
    m.visible = true;
  }

  update(world: World, show: boolean): void {
    const p = world.player, path = world.path;
    if (world.generation !== this.generation) {
      this.generation = world.generation; this.pts.length = 0; this.lastS = -Infinity;
      for (const c of this.craters) c.visible = false;
    }
    this.mesh.visible = show;
    if (!show) return;
    const grounded = p.grounded && p.y < 0.05 && p.alive;
    if (p.s - this.lastS >= STEP || grounded !== this.wasGrounded) {
      this.lastS = p.s;
      path.pose(p.s - 0.2, p.x, 0.022, pose);
      // across the run, in the world
      const rx = Math.cos(pose.heading), rz = Math.sin(pose.heading);
      const carve = clamp(Math.abs(p.vx) / 4, 0, 1);
      this.pts.push({ x: pose.x, y: pose.y, z: pose.z, rx, rz, w: 0.19 + carve * 0.16, a: grounded ? 0.62 + carve * 0.25 : 0 });
      if (this.pts.length > MAX) this.pts.shift();
      this.rebuild();
    }
    this.wasGrounded = grounded;
  }

  private rebuild(): void {
    const n = this.pts.length;
    for (let i = 0; i < n; i++) {
      const q = this.pts[i];
      // fades out far back, and the newest point fades in under her board
      const age = (n < MAX ? 1 : clamp(i / 40, 0, 1)) * clamp((n - 1 - i) / 2 + 0.3, 0, 1);
      for (let k = 0; k < 4; k++) {
        const across = [-1.9, -0.55, 0.55, 1.9][k], o = (i * 4 + k), lip = k === 0 || k === 3;
        this.pos[o * 3] = q.x + q.rx * q.w * across;
        this.pos[o * 3 + 1] = q.y;
        this.pos[o * 3 + 2] = q.z + q.rz * q.w * across;
        if (lip) { this.col[o * 4] = 1; this.col[o * 4 + 1] = 1; this.col[o * 4 + 2] = 1; this.col[o * 4 + 3] = q.a * age * 0.55; }
        else { this.col[o * 4] = 0.3; this.col[o * 4 + 1] = 0.42; this.col[o * 4 + 2] = 0.7; this.col[o * 4 + 3] = q.a * age; }
      }
    }
    const g = this.mesh.geometry;
    g.getAttribute('position').needsUpdate = true;
    g.getAttribute('color').needsUpdate = true;
    g.setDrawRange(0, Math.max(0, n - 1) * 18);
  }
}
