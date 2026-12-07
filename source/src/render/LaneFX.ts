// 0.3.0, lanes you can read: a soft glow on the snow down the lane Pema is in, and painted arrows on the snow
// a little before each row of obstacles, in the lanes that are clear.

import * as THREE from 'three';
import { CFG, LANE_X } from '../core/config';
import { damp } from '../core/rng';
import type { Row } from '../world/ObstacleManager';
import type { World } from '../world/World';

const pose = { x: 0, y: 0, z: 0, heading: 0 };
const ROWS = 18;
const AHEAD = 30, BEHIND = 2.5;

/** Two chevrons pointing down the run, in the blue of the lane markings. */
function arrowTexture(): THREE.Texture {
  const c = document.createElement('canvas'); c.width = 128; c.height = 192;
  const g = c.getContext('2d')!;
  g.lineJoin = 'round'; g.lineCap = 'round';
  for (const y of [40, 104]) {
    g.strokeStyle = 'rgba(255,255,255,0.9)'; g.lineWidth = 30;
    g.beginPath(); g.moveTo(18, y + 50); g.lineTo(64, y); g.lineTo(110, y + 50); g.stroke();
    g.strokeStyle = 'rgba(26,104,232,0.95)'; g.lineWidth = 18;
    g.beginPath(); g.moveTo(18, y + 50); g.lineTo(64, y); g.lineTo(110, y + 50); g.stroke();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

export class LaneFX {
  readonly group = new THREE.Group();
  private glow: THREE.Mesh;
  private gPos: Float32Array;
  private gx = 0;
  private arrowMat = new THREE.MeshBasicMaterial({ map: arrowTexture(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
  private arrowGeo = new THREE.PlaneGeometry(1.5, 2.25).rotateX(-Math.PI / 2);
  private arrows: THREE.Mesh[] = [];
  private generation = -1;

  constructor() {
    // the glow: a strip down her lane, warm gold, strongest just ahead of her and fading out down the run
    this.gPos = new Float32Array((ROWS + 1) * 3 * 3);
    const col: number[] = [], idx: number[] = [];
    for (let r = 0; r <= ROWS; r++) {
      const t = r / ROWS, a = Math.min(1, (t * (AHEAD + BEHIND)) / 3) * Math.pow(1 - t, 1.3) * 0.34;
      for (let k = 0; k < 3; k++) col.push(1, 0.84, 0.36, k === 1 ? a : 0);
    }
    for (let r = 0; r < ROWS; r++) for (let k = 0; k < 2; k++) {
      const a = r * 3 + k, b = a + 1, c = a + 3, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.gPos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
    g.setIndex(idx);
    this.glow = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
    this.glow.frustumCulled = false;
    this.glow.renderOrder = 2;
    this.group.add(this.glow);
  }

  update(dt: number, world: World, show: boolean): void {
    const p = world.player, path = world.path;
    // ---- the glow under her lane
    this.glow.visible = show && p.alive && !p.finished;
    if (this.glow.visible) {
      this.gx = damp(this.gx, LANE_X[p.lane], 12, dt);
      const half = CFG.slope.laneWidth * 0.43;
      for (let r = 0; r <= ROWS; r++) {
        const s = p.s - BEHIND + (r / ROWS) * (AHEAD + BEHIND);
        for (let k = 0; k < 3; k++) {
          path.pose(s, this.gx + (k - 1) * half, 0.03, pose);
          const i = (r * 3 + k) * 3;
          this.gPos[i] = pose.x; this.gPos[i + 1] = pose.y; this.gPos[i + 2] = pose.z;
        }
      }
      this.glow.geometry.getAttribute('position').needsUpdate = true;
      this.glow.geometry.computeBoundingSphere();
    }

    // ---- arrows in the clear lanes before each row that has one
    if (world.generation !== this.generation) { this.generation = world.generation; for (const a of this.arrows) a.visible = false; }
    let n = 0;
    if (show) {
      for (const row of world.obstacles.rows) {
        if (row.s < p.s + 4) continue;
        if (row.s > p.s + 95) break;
        if (!this.wanted(row)) continue;
        for (let l = 0; l < 3; l++) {
          if (row.cells[l]) continue;
          const a = this.arrow(n++);
          const s = row.s - 8;
          path.pose(s, LANE_X[l], 0.025, pose);
          a.position.set(pose.x, pose.y, pose.z);
          a.rotation.set(Math.atan(path.gradeAt(s)), -pose.heading, 0, 'YXZ');   // chevrons point down the run (0.3.2)
        }
      }
    }
    for (let i = n; i < this.arrows.length; i++) this.arrows[i].visible = false;
  }

  /** Only rows that block something get arrows: an empty row needs none. */
  private wanted(row: Row): boolean {
    let clear = 0;
    for (const c of row.cells) if (!c || c.def.response === 'none') clear++;
    return clear > 0 && clear < 3;
  }

  private arrow(i: number): THREE.Mesh {
    let a = this.arrows[i];
    if (!a) { a = new THREE.Mesh(this.arrowGeo, this.arrowMat); a.renderOrder = 2; this.group.add(a); this.arrows.push(a); }
    a.visible = true;
    return a;
  }
}
