// 0.3.0, the avalanche you can see (Philip: "I don't currently like the wall at the bottom of the screen", then
// picked ideas 1, 2, 7 and 10): a real 3D wave of snow rolling down the run right behind her, seen over the
// camera's shoulder at the bottom of the screen, with a breaking curl along its top, powder smoking off the lip,
// and chunks and snowballs thrown out ahead of it that bounce past her and burst. It only shows once the
// avalanche is within about 15 m; further back the gauge and the roar tell the story.
//
// The camera rides a few metres up the slope from her, so a wave that is truly 12 m back would be behind the
// lens. While it closes in the wave is drawn just in front of the camera instead, rising as the gap shrinks, and
// takes its true place once it is closer than that (or when the camera turns round to look back at it).

import * as THREE from 'three';
import { Rng, clamp, damp } from '../core/rng';
import type { World } from '../world/World';
import type { Effects } from './Effects';
import { snowHeight } from './SlopeView';
import type { Art, Assets } from './assets';
import { cloudMaterial } from './EntityViews';

const pose = { x: 0, y: 0, z: 0, heading: 0 };
/** Shows from this gap (metres) in: idea 10. */
export const WAVE_FROM = 15;

// the wave's cross-section, back (up the mountain) to front, then curling under: (along the run, up), both
// scaled by the wave's size. The lip (points 7 to 9) hangs out over the front: the breaking curl.
const PROFILE: [number, number][] = [
  [-7.5, 0], [-5.2, 0.24], [-3.4, 0.52], [-2.0, 0.76], [-0.9, 0.92], [0.1, 1.0], [0.85, 0.96],
  [1.4, 0.83], [1.65, 0.66], [1.55, 0.5], [1.2, 0.42], [0.85, 0.33], [0.8, 0.2], [1.1, 0.08], [1.7, 0],
];
const NP = PROFILE.length;
const NX = 44;
const HALF = 17;               // metres either side of the centre line
const CHUNKS = 36;
const PUFFS = 9;

/** Tumbling snow: soft white with pale blue hollows, seamless both ways so it can roll over the crest. */
function waveTexture(): THREE.Texture {
  const N = 256, c = document.createElement('canvas'); c.width = N; c.height = N;
  const g = c.getContext('2d')!;
  g.fillStyle = '#f4f8ff'; g.fillRect(0, 0, N, N);
  const rng = new Rng(11);
  const blob = (x: number, y: number, r: number, col: string) => {
    for (const dx of [-N, 0, N]) for (const dy of [-N, 0, N]) {
      const gr = g.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, r);
      gr.addColorStop(0, col); gr.addColorStop(1, 'rgba(200,215,245,0)');
      g.fillStyle = gr; g.beginPath(); g.arc(x + dx, y + dy, r, 0, Math.PI * 2); g.fill();
    }
  };
  for (let i = 0; i < 60; i++) blob(rng.next() * N, rng.next() * N, 12 + rng.next() * 30, 'rgba(150,176,232,0.55)');
  for (let i = 0; i < 70; i++) blob(rng.next() * N, rng.next() * N, 8 + rng.next() * 26, 'rgba(255,255,255,0.75)');
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

interface Chunk { on: boolean; s: number; x: number; y: number; vs: number; vx: number; vy: number; r: number; hops: number; spin: number; ax: THREE.Vector3; }

export class WaveFX {
  readonly group = new THREE.Group();
  /** 0..1, how far the wave has risen (0 = not shown). The camera lifts a little with it. */
  k = 0;
  private mesh: THREE.Mesh;
  private pos: Float32Array;
  private tex: THREE.Texture;
  private balls: THREE.InstancedMesh;
  private chunks: Chunk[] = [];
  private puffs: THREE.Object3D[] = [];
  private solidPuffs = false;
  private rng = new Rng(5);
  private chunkAcc = 0;
  private smokeAcc = 0;
  private generation = -1;
  private m4 = new THREE.Matrix4(); private q = new THREE.Quaternion(); private v = new THREE.Vector3(); private sc = new THREE.Vector3();

  constructor(art: Art, assets?: Assets) {
    this.pos = new Float32Array(NX * NP * 3);
    const uv: number[] = [], col: number[] = [], idx: number[] = [];
    // arc length down the profile, for the texture
    const arc: number[] = [0];
    for (let j = 1; j < NP; j++) arc.push(arc[j - 1] + Math.hypot(PROFILE[j][0] - PROFILE[j - 1][0], (PROFILE[j][1] - PROFILE[j - 1][1]) * 3));
    for (let i = 0; i < NX; i++) for (let j = 0; j < NP; j++) {
      const x = -HALF + (i / (NX - 1)) * HALF * 2;
      uv.push(x / 2.6, arc[j] / 2.6);
      // white on top, cool blue in the hollow under the curl and down the front
      const under = j >= 9 ? 1 : j === 8 ? 0.4 : 0;
      col.push(1 - under * 0.1, 1 - under * 0.06, 1);
    }
    for (let i = 0; i < NX - 1; i++) for (let j = 0; j < NP - 1; j++) {
      const a = i * NP + j, b = a + 1, c = a + NP, d = c + 1;
      idx.push(a, b, c, b, d, c);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    this.tex = waveTexture();
    this.mesh = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ map: this.tex, vertexColors: true, side: THREE.DoubleSide, fog: false, emissive: 0x8694b4, emissiveIntensity: 0.6 }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 4;
    this.group.add(this.mesh);

    // 0.6.0: Blender lumps of snow and Blender billows when they loaded
    const chunk = assets?.part('PP_FX_Chunk');
    this.balls = new THREE.InstancedMesh(chunk ?? new THREE.IcosahedronGeometry(1, 1), chunk ? new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, emissive: 0x404a66, emissiveIntensity: 0.4 }) : new THREE.MeshLambertMaterial({ color: 0xf2f6ff, flatShading: true }), CHUNKS);
    this.balls.frustumCulled = false;
    this.balls.count = 0;
    this.group.add(this.balls);
    // the painted powder cloud (art sheet 5) boiling up off the crest
    const ptex = new THREE.Texture();
    if (art.avalanche) { ptex.image = art.avalanche; ptex.needsUpdate = true; }
    ptex.colorSpace = THREE.SRGBColorSpace;
    const pmat = new THREE.SpriteMaterial({ map: ptex, transparent: true, depthWrite: false, fog: false, opacity: 0.95 });
    const clouds = ['PP_Cloud_A', 'PP_Cloud_B', 'PP_Cloud_C'].map(n => assets?.part(n) ?? null);
    if (clouds.every(c => c)) {
      this.solidPuffs = true;
      const cmat = cloudMaterial();
      cmat.fog = false;
      for (let i = 0; i < PUFFS; i++) {
        const m = new THREE.Mesh(clouds[i % 3]!, cmat);
        m.frustumCulled = false;
        this.group.add(m); this.puffs.push(m);
      }
    } else if (art.avalanche) for (let i = 0; i < PUFFS; i++) {
      const sp = new THREE.Sprite(pmat);
      sp.center.set(0.5, 0.12);
      sp.renderOrder = 5;
      this.group.add(sp); this.puffs.push(sp);
    }
    for (let i = 0; i < CHUNKS; i++) this.chunks.push({ on: false, s: 0, x: 0, y: 0, vs: 0, vx: 0, vy: 0, r: 0, hops: 0, spin: 0, ax: new THREE.Vector3(1, 0, 0) });
  }

  /**
   * `camS` = where the chase camera sits on the run, `camH` its height over the snow, `lookBack` 0..1 = the camera turned round to face the wave,
   * `show` = a live run.
   */
  update(dt: number, time: number, world: World, camS: number, camH: number, lookBack: number, show: boolean, fx: Effects): void {
    const p = world.player, a = world.avalanche, path = world.path;
    if (world.generation !== this.generation) { this.generation = world.generation; this.k = 0; for (const c of this.chunks) c.on = false; }
    const target = show ? clamp((WAVE_FROM - world.gap) / (WAVE_FROM - 4), 0, 1) : 0;
    this.k = damp(this.k, target, target > this.k ? 3 : 1.6, dt);
    const k = this.k;
    const on = k > 0.01;
    this.mesh.visible = on;
    if (!on) for (const sp of this.puffs) sp.visible = false;
    if (on) {
      // where it is drawn: just in front of the lens while it is still a few metres back, its true place once it
      // is closer than that, and its true place whenever the camera swings round to look at it
      const near = camS + 0.6 + k * 1.9;
      const front = a.s + (Math.max(a.s, near) - a.s) * (1 - lookBack);
      const H = (1.1 + k * 2.1) * (1 + lookBack * 0.35);
      const L = 0.55 + H * 0.85;
      // never hide her: in the chase view the snow stays under the line from the lens to her board (more freedom
      // out to the sides, so it rises round her)
      const span = Math.max(1, p.s - camS);
      const cap = (sAt: number, x: number) => lookBack > 0.5 ? 99 : camH * (1 - (sAt - camS) / span) - 0.25 + Math.max(0, Math.abs(x - p.x) - 2.2) * 0.4;
      const surge = a.surging;
      for (let i = 0; i < NX; i++) {
        const x = -HALF + (i / (NX - 1)) * HALF * 2;
        // a ragged crest that heaves, and bulges that run ahead and fall back
        const bulge = (Math.sin(x * 0.41 + time * 1.3) * 0.35 + Math.sin(x * 1.13 - time * 2.6) * 0.12) * L;
        const hx = Math.max(0.5, Math.min(H * (1 + 0.13 * Math.sin(x * 0.62 + time * 2.1) + 0.08 * Math.sin(x * 1.7 - time * 3.4) + surge * 0.2), cap(front + bulge + L * 0.6, x) / 1.05));
        const curl = 1 + 0.25 * Math.sin(x * 0.9 + time * 4.2);
        for (let j = 0; j < NP; j++) {
          const [u, v] = PROFILE[j];
          const lip = j >= 6 && j <= 10 ? curl : 1;
          // cauliflower billows that tumble forward over the crest
          const lump = j > 0 && j < NP - 1 ? (Math.sin(x * 1.9 + j * 1.3 - time * 5.2) * 0.6 + Math.sin(x * 0.8 - j * 2.1 - time * 3.1) * 0.4) * 0.09 * hx : 0;
          const s = front + bulge + u * L * (u > 0 ? lip : 1) + lump * 0.6;
          path.pose(s, x, Math.min(v * hx + lump, Math.max(0.15, cap(s, x))) + snowHeight(s, x) * (1 - v * 0.2), pose);
          const o = (i * NP + j) * 3;
          this.pos[o] = pose.x; this.pos[o + 1] = pose.y; this.pos[o + 2] = pose.z;
        }
      }
      // looking back the camera faces the shaded front of the wave: lift it so it still reads as snow
      (this.mesh.material as THREE.MeshLambertMaterial).emissiveIntensity = 0.6 + 0.35 * lookBack;
      const geo = this.mesh.geometry;
      geo.getAttribute('position').needsUpdate = true;
      geo.computeVertexNormals();
      // the snow rolls forward over the crest and down the face
      this.tex.offset.y = -time * 0.55 - (surge * 0.4);

      // the painted cloud rides the crest, heaving
      for (let i = 0; i < this.puffs.length; i++) {
        const sp = this.puffs[i];
        const x = -13 + (i / (this.puffs.length - 1)) * 26 + Math.sin(time * 0.7 + i * 2.3) * 1.2;
        // on the crest in the chase view; looking back, a plume of powder boiling up behind the breaking curl
        const s = front + L * ((0.15 + (i % 3) * 0.22) * (1 - lookBack) - (0.5 + (i % 3) * 0.3) * lookBack) + Math.sin(time * 1.6 + i) * 0.25;
        // never in the lens: in the chase view only the ones well out in front of the camera show
        sp.visible = lookBack > 0.3 || s > camS + 1.6 + H * 0.4;
        if (!sp.visible) continue;
        const base = H * (0.6 + (i % 2) * 0.1 + lookBack * 0.2);
        const sw = 1 + Math.sin(time * 2.3 + i * 1.7) * 0.07;
        const room = cap(s, x) - base;
        const sh = Math.min(H * (0.95 + lookBack * 0.75) * sw, room / 0.88);
        if (sh < 0.35) { sp.visible = false; continue; }
        path.pose(s, x, base + snowHeight(s, x), pose);
        sp.position.set(pose.x, pose.y, pose.z);
        if (this.solidPuffs) {
          // the Blender billow stands on its foot (the sprite's foot was 12% up)
          sp.position.y -= sh * 0.12;
          sp.rotation.set(0, -pose.heading + (i % 2 ? Math.PI : 0), 0);
          sp.scale.set(H * (2.3 + lookBack * 1.2) * sw, sh, H * 1.1);
        } else sp.scale.set(H * (2.3 + lookBack * 1.2) * sw, sh, 1);
      }

      // powder smoking off the lip and blown ahead (part of the breaking curl)
      const fwdV = p.speed + 3;
      this.smokeAcc += dt * (8 + k * 22);
      while (this.smokeAcc >= 1) {
        this.smokeAcc -= 1;
        const x = (this.rng.next() - 0.5) * 16;
        const s = front + L * 1.5;
        path.pose(s, x, H * (0.75 + this.rng.next() * 0.3) + snowHeight(s, x), pose);
        const fx0 = Math.sin(pose.heading), fz0 = -Math.cos(pose.heading);
        fx.drift(pose.x, pose.y, pose.z, fx0 * fwdV, 0.8 + this.rng.next() * 1.6, fz0 * fwdV, 0.7 + this.rng.next() * 0.5, 0.6 + k * 0.7);
      }

      // chunks and snowballs thrown out ahead (idea 7)
      if (show && p.alive) {
        this.chunkAcc += dt * (1.5 + k * 7);
        while (this.chunkAcc >= 1) {
          this.chunkAcc -= 1;
          const c = this.chunks.find(c => !c.on);
          if (!c) break;
          c.on = true;
          c.x = (this.rng.next() - 0.5) * 14;
          c.s = front + L * 1.2;
          c.y = H * (0.8 + this.rng.next() * 0.25);
          c.vs = p.speed + 3 + this.rng.next() * 7;
          c.vx = (this.rng.next() - 0.5) * 3;
          c.vy = 1.5 + this.rng.next() * 4;
          c.r = 0.13 + this.rng.next() * this.rng.next() * 0.45;
          c.hops = 0; c.spin = 0;
          c.ax.set(this.rng.next() - 0.5, this.rng.next() - 0.5, this.rng.next() - 0.5).normalize();
        }
      }
    }

    let n = 0;
    for (const c of this.chunks) {
      if (!c.on) continue;
      c.s += c.vs * dt; c.x += c.vx * dt; c.vy -= 13 * dt; c.y += c.vy * dt; c.spin += dt * (c.vs - p.speed + 4) / Math.max(0.1, c.r) * 0.3;
      const ground = snowHeight(c.s, c.x);
      if (c.y - c.r < ground) {
        path.pose(c.s, c.x, ground + 0.05, pose);
        const fx0 = Math.sin(pose.heading), fz0 = -Math.cos(pose.heading);
        if (c.hops++ >= 1 || c.r < 0.2) {
          // it bursts into powder
          fx.snow(pose.x, pose.y, pose.z, 4 + Math.round(c.r * 14), 1.6 + c.r * 3, 1.8, 0.55, fx0 * c.vs * 0.6, fz0 * c.vs * 0.6);
          c.on = false; continue;
        }
        fx.snow(pose.x, pose.y, pose.z, 3, 1.2, 1.2, 0.4, fx0 * c.vs * 0.5, fz0 * c.vs * 0.5);
        c.y = ground + c.r; c.vy = Math.abs(c.vy) * 0.45; c.vs *= 0.85;
      }
      if (c.s > p.s + 28 || c.s < p.s - 20) { c.on = false; continue; }
      path.pose(c.s, c.x, c.y, pose);
      this.v.set(pose.x, pose.y, pose.z);
      this.q.setFromAxisAngle(c.ax, c.spin);
      this.sc.set(c.r, c.r * 0.85, c.r);
      this.m4.compose(this.v, this.q, this.sc);
      this.balls.setMatrixAt(n++, this.m4);
    }
    this.balls.count = n;
    this.balls.instanceMatrix.needsUpdate = true;
  }
}
