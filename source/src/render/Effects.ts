// Lightweight effects, all pooled: snow falling round the camera, snow sprayed up by the board and by knocks,
// and small gold stars for coins and tricks (Philip's arcade look: small gold hit stars, no big white bursts and
// no white speed lines). Three draw calls in total.

import * as THREE from 'three';
import { Rng } from '../core/rng';

const FLAKES = 260;
const SPRAY = 320;
const STARS = 90;
const DRIFT = 220;
const PLUME = 260;
const SKIM = 200;

function dotTexture(): THREE.Texture {
  const c = document.createElement('canvas'); c.width = c.height = 32;
  const g = c.getContext('2d')!;
  const grd = g.createRadialGradient(16, 16, 1, 16, 16, 15);
  grd.addColorStop(0, 'rgba(255,255,255,1)'); grd.addColorStop(0.55, 'rgba(255,255,255,0.85)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 32, 32);
  return new THREE.CanvasTexture(c);
}

function starTexture(): THREE.Texture {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d')!;
  g.translate(32, 32);
  g.beginPath();
  for (let i = 0; i < 10; i++) { const r = i % 2 ? 11 : 28, a = (i * Math.PI) / 5 - Math.PI / 2; g.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
  g.closePath();
  g.fillStyle = '#ffd23a'; g.fill();
  g.lineWidth = 4; g.strokeStyle = '#b86e06'; g.stroke();
  return new THREE.CanvasTexture(c);
}

class Pool {
  readonly points: THREE.Points;
  pos: Float32Array; col: Float32Array; vel: Float32Array; life: Float32Array; base: Float32Array;
  next = 0;
  constructor(readonly n: number, mat: THREE.PointsMaterial, readonly gravity: number, readonly drag = 1.5, readonly alpha = false) {
    this.pos = new Float32Array(n * 3); this.col = new Float32Array(n * (alpha ? 4 : 3)); this.vel = new Float32Array(n * 3);
    this.life = new Float32Array(n); this.base = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) this.pos[i * 3 + 1] = -1e5;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    // with `alpha` the colour carries an opacity, so a puff fades out instead of darkening
    g.setAttribute('color', new THREE.BufferAttribute(this.col, alpha ? 4 : 3));
    this.points = new THREE.Points(g, mat);
    this.points.frustumCulled = false;
  }
  emit(rng: Rng, x: number, y: number, z: number, colour: THREE.Color, count: number, speed: number, up: number, life: number, dx = 0, dz = 0): void {
    for (let k = 0; k < count; k++) {
      const i = this.next; this.next = (this.next + 1) % this.n;
      const a = rng.next() * Math.PI * 2, r = speed * (0.3 + rng.next() * 0.7);
      this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z;
      this.vel[i * 3] = Math.cos(a) * r + dx; this.vel[i * 3 + 1] = up * (0.4 + rng.next()); this.vel[i * 3 + 2] = Math.sin(a) * r + dz;
      this.life[i] = life * (0.6 + rng.next() * 0.4);
      this.base[i * 4] = colour.r; this.base[i * 4 + 1] = colour.g; this.base[i * 4 + 2] = colour.b; this.base[i * 4 + 3] = this.life[i];
    }
  }
  update(dt: number, fade: boolean): void {
    const p = this.pos, v = this.vel, c = this.col;
    for (let i = 0; i < this.n; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt;
      const j = i * 3;
      if (this.life[i] <= 0) { p[j + 1] = -1e5; continue; }
      v[j + 1] -= this.gravity * dt;
      v[j] *= 1 - dt * this.drag; v[j + 2] *= 1 - dt * this.drag;
      p[j] += v[j] * dt; p[j + 1] += v[j + 1] * dt; p[j + 2] += v[j + 2] * dt;
      const f = fade ? Math.min(1, this.life[i] / (this.base[i * 4 + 3] * 0.5)) : 1;
      if (this.alpha) {
        const k = i * 4, age = this.base[i * 4 + 3] - this.life[i];
        c[k] = this.base[i * 4]; c[k + 1] = this.base[i * 4 + 1]; c[k + 2] = this.base[i * 4 + 2]; c[k + 3] = f * Math.min(1, age * 3);
      } else { c[j] = this.base[i * 4] * f; c[j + 1] = this.base[i * 4 + 1] * f; c[j + 2] = this.base[i * 4 + 2] * f; }
    }
    this.points.geometry.getAttribute('position').needsUpdate = true;
    this.points.geometry.getAttribute('color').needsUpdate = true;
  }
}

export class Effects {
  readonly group = new THREE.Group();
  private rng = new Rng(9);
  private flakes: THREE.Points;
  private fPos = new Float32Array(FLAKES * 3);
  private spray: Pool;
  private stars: Pool;
  /** Spindrift (0.2.0): soft clouds of powder blown down the mountain ahead of the avalanche, and her breath. */
  private drifts: Pool;
  /** 0.7.0: the plume of powder thrown off the board's edge, lit by the sun. */
  private plumes: Pool;
  /** 0.7.0: loose snow skimming over the surface. */
  private skims: Pool;
  private c = new THREE.Color();
  enabled = true;
  /** 0..1: how hard it is snowing (heavier as the avalanche closes in). */
  snowfall = 0.4;

  constructor() {
    const dot = dotTexture();
    for (let i = 0; i < FLAKES; i++) this.fPos[i * 3 + 1] = -1e5;
    const fg = new THREE.BufferGeometry();
    fg.setAttribute('position', new THREE.BufferAttribute(this.fPos, 3));
    this.flakes = new THREE.Points(fg, new THREE.PointsMaterial({ map: dot, size: 0.16, color: 0xffffff, transparent: true, depthWrite: false, opacity: 0.9 }));
    this.flakes.frustumCulled = false;
    this.group.add(this.flakes);
    // snow thrown up: drawn normally (not added light), so it shows as white against blue shadow and sky
    this.spray = new Pool(SPRAY, new THREE.PointsMaterial({ map: dot, size: 0.34, vertexColors: true, transparent: true, depthWrite: false }), 9);
    this.group.add(this.spray.points);
    this.stars = new Pool(STARS, new THREE.PointsMaterial({ map: starTexture(), size: 0.3, vertexColors: true, transparent: true, depthWrite: false, alphaTest: 0.1 }), 4);
    this.group.add(this.stars.points);
    this.drifts = new Pool(DRIFT, new THREE.PointsMaterial({ map: dot, size: 1.5, vertexColors: true, transparent: true, depthWrite: false, opacity: 0.6 }), 0.4, 0.25, true);
    this.group.add(this.drifts.points);
    this.plumes = new Pool(PLUME, new THREE.PointsMaterial({ map: dot, size: 0.3, vertexColors: true, transparent: true, depthWrite: false, opacity: 0.6 }), 7, 1.6, true);
    this.group.add(this.plumes.points);
    this.skims = new Pool(SKIM, new THREE.PointsMaterial({ map: dot, size: 0.55, vertexColors: true, transparent: true, depthWrite: false, opacity: 0.4 }), 0, 0.3, true);
    this.group.add(this.skims.points);
  }

  /** Set the velocity of the particle a pool emitted last. */
  private aim(pool: Pool, n: number, vx: number, vy: number, vz: number): void {
    const i = (pool.next + n - 1) % n;
    pool.vel[i * 3] = vx; pool.vel[i * 3 + 1] = vy; pool.vel[i * 3 + 2] = vz;
  }

  /** A grain of the board's plume (0.7.0), thrown with velocity (`vx`, `vy`, `vz`): warm white where the sun catches it. */
  plume(x: number, y: number, z: number, vx: number, vy: number, vz: number, life = 0.7): void {
    if (!this.enabled) return;
    const k = 0.9 + this.rng.next() * 0.1;
    this.c.setRGB(k, k * 0.96, k * 0.88);
    this.plumes.emit(this.rng, x, y, z, this.c, 1, 0, 0, life);
    this.aim(this.plumes, PLUME, vx, vy, vz);
  }

  /** Loose snow skimming over the surface (0.7.0). */
  skim(x: number, y: number, z: number, vx: number, vz: number, life = 1.2): void {
    if (!this.enabled) return;
    this.c.setRGB(0.96, 0.97, 1);
    this.skims.emit(this.rng, x, y, z, this.c, 1, 0, 0, life);
    this.aim(this.skims, SKIM, vx, (this.rng.next() - 0.3) * 0.25, vz);
  }

  /** A soft cloud of blown powder moving with velocity (`vx`, `vy`, `vz`), fading as it goes. */
  drift(x: number, y: number, z: number, vx: number, vy: number, vz: number, life = 2.2, size = 1): void {
    if (!this.enabled) return;
    const k = 0.92 + this.rng.next() * 0.08;
    this.c.setRGB(k * 0.96, k * 0.98, k);
    this.drifts.emit(this.rng, x, y, z, this.c, 1, 0.6 * size, 0.3, life, vx, vz);
    const i = (this.drifts.next + DRIFT - 1) % DRIFT;
    this.drifts.vel[i * 3 + 1] = vy + (this.rng.next() - 0.5) * 0.6;
  }

  /** A breath in the cold air. */
  puff(x: number, y: number, z: number, vx: number, vz: number): void {
    if (!this.enabled) return;
    this.c.setRGB(0.9, 0.93, 0.98);
    this.spray.emit(this.rng, x, y, z, this.c, 2, 0.35, 0.9, 0.45, vx, vz);
  }

  /** A puff of snow. `dx`/`dz` add a drift (the board's direction of travel). */
  snow(x: number, y: number, z: number, count: number, speed: number, up: number, life = 0.6, dx = 0, dz = 0): void {
    if (!this.enabled) return;
    this.c.setRGB(0.97, 0.98, 1);
    this.spray.emit(this.rng, x, y, z, this.c, count, speed, up, life, dx, dz);
  }

  /** Small gold stars (coins, tricks, power-ups). */
  stars3(x: number, y: number, z: number, count: number, speed = 2.4, colour = 0xffffff): void {
    if (!this.enabled) return;
    this.c.set(colour);
    this.stars.emit(this.rng, x, y, z, this.c, count, speed, speed * 0.9, 0.55);
  }

  update(dt: number, cam: THREE.Vector3, fwdX: number, fwdZ: number, speed: number): void {
    // ---- snowfall: a box of flakes round the camera, drifting down and streaming past at the rider's speed
    const f = this.fPos, n = Math.floor(FLAKES * Math.min(1, 0.25 + this.snowfall * 0.75));
    for (let i = 0; i < FLAKES; i++) {
      const j = i * 3;
      if (i >= n) { f[j + 1] = -1e5; continue; }
      const dx = f[j] - cam.x, dy = f[j + 1] - cam.y, dz = f[j + 2] - cam.z;
      const along = dx * fwdX + dz * fwdZ;
      if (dy < -14 || dy > 14 || along < -4 || along > 40 || Math.abs(dx * fwdZ - dz * fwdX) > 16) {
        const a = this.rng.range(-2, 40), side = this.rng.range(-16, 16);
        f[j] = cam.x + fwdX * a + fwdZ * side;
        f[j + 2] = cam.z + fwdZ * a - fwdX * side;
        f[j + 1] = cam.y + this.rng.range(-8, 12);
      }
      const t = i * 1.37;
      f[j] += (Math.sin(t + performance.now() * 0.0011) * 0.6 - fwdX * speed * 0.25) * dt;
      f[j + 1] -= (1.6 + (i % 5) * 0.3) * dt;
      f[j + 2] += (Math.cos(t + performance.now() * 0.0009) * 0.6 - fwdZ * speed * 0.25) * dt;
    }
    this.flakes.geometry.getAttribute('position').needsUpdate = true;
    this.spray.update(dt, false);
    this.stars.update(dt, true);
    this.drifts.update(dt, true);
    this.plumes.update(dt, true);
    this.skims.update(dt, true);
  }
}
