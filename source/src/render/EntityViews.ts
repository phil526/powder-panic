// Everything on the run that gameplay places: obstacles (Blender models), coins and power-up tokens.
// Views are pooled by kind and positioned from the simulation every frame.

import * as THREE from 'three';
import { POWERUPS, type PowerUpId } from '../world/PowerUpManager';
import type { Obstacle } from '../world/ObstacleManager';
import type { World } from '../world/World';
import type { Assets } from './assets';
import type { Materials } from './Renderer';
import iconRush from '../../assets/ui/pp_ui_icon_rush.webp?url';
import iconMagnet from '../../assets/ui/pp_ui_icon_magnet.webp?url';
import iconShield from '../../assets/ui/pp_ui_icon_shield.webp?url';
import iconDouble from '../../assets/ui/pp_ui_icon_double.webp?url';

/** The power-up pictures (Blender renders made for Rush Hour), for the HUD and How to play. */
export const POWERUP_ICON: Record<PowerUpId, string> = { rush: iconRush, magnet: iconMagnet, shield: iconShield, double: iconDouble };

/** 0.6.0: the power-up tokens in 3D, RUSH HOUR's Blender pickups (their pictures stay for the HUD). */
const TOKEN_MODEL: Record<PowerUpId, string> = { rush: 'LDN_Pickup_Rush', magnet: 'LDN_Pickup_Magnet', shield: 'LDN_Pickup_Shield', double: 'LDN_Pickup_Double' };
const CLOUDS = ['PP_Cloud_A', 'PP_Cloud_B', 'PP_Cloud_C'];
/** The avalanche's billows (0.6.0): soft white Blender clouds, bright even in shade. */
export function cloudMaterial(): THREE.MeshLambertMaterial {
  return new THREE.MeshLambertMaterial({ vertexColors: true, emissive: 0xb4c2e2, emissiveIntensity: 0.7 });
}

/** Which Blender object stands for each obstacle id. */
const MODEL: Record<string, string> = {
  log: 'PP_Obstacle_Log', rocks: 'PP_Obstacle_Rocks', ice: 'PP_Obstacle_Ice', sledge: 'PP_Obstacle_Sledge', crevasse: 'PP_Obstacle_Crevasse',
  flagline: 'PP_Obstacle_Flagline', iceArch: 'PP_Obstacle_IceArch', bough: 'PP_Obstacle_Bough',
  boulder: 'PP_Obstacle_Boulder', serac: 'PP_Obstacle_Serac', pine: 'PP_Obstacle_Pine', chorten: 'PP_Obstacle_Chorten',
  tent: 'PP_Obstacle_Tent', yak: 'PP_Obstacle_Yak', kicker: 'PP_Obstacle_Kicker', powder: 'PP_Obstacle_Powder',
};
/** These lie on the snow and tip with the slope; the rest stand upright. */
const LIES_FLAT = new Set(['log', 'rocks', 'ice', 'sledge', 'crevasse', 'kicker', 'powder']);

const MAX_COINS = 260;
const pose = { x: 0, y: 0, z: 0, heading: 0 };
const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(0, 0, 0, 'YXZ'), sc = new THREE.Vector3(), v3 = new THREE.Vector3();

/** A gold coin with a snowflake struck on it. */
function coinTexture(): THREE.Texture {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const grd = g.createRadialGradient(46, 40, 8, 64, 64, 64);
  grd.addColorStop(0, '#fff6c2'); grd.addColorStop(0.35, '#ffd23a'); grd.addColorStop(1, '#d48a0c');
  g.fillStyle = grd; g.beginPath(); g.arc(64, 64, 62, 0, Math.PI * 2); g.fill();
  g.lineWidth = 7; g.strokeStyle = '#b86e06'; g.beginPath(); g.arc(64, 64, 52, 0, Math.PI * 2); g.stroke();
  g.strokeStyle = '#ffffff'; g.lineWidth = 7; g.lineCap = 'round';
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3, cx = 64 + Math.cos(a) * 34, cy = 64 + Math.sin(a) * 34;
    g.beginPath(); g.moveTo(64, 64); g.lineTo(cx, cy); g.stroke();
    for (const s of [-1, 1]) { g.beginPath(); g.moveTo(64 + Math.cos(a) * 20, 64 + Math.sin(a) * 20); g.lineTo(64 + Math.cos(a) * 20 + Math.cos(a + s * 0.9) * 12, 64 + Math.sin(a) * 20 + Math.sin(a + s * 0.9) * 12); g.stroke(); }
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class EntityViews {
  readonly group = new THREE.Group();
  private obstacleViews = new Map<number, THREE.Object3D>();
  private pools = new Map<string, THREE.Object3D[]>();
  private coins: THREE.InstancedMesh;
  private tokens = new Map<number, THREE.Object3D>();
  private tokenPool = new Map<PowerUpId, THREE.Object3D[]>();
  private tokenMats = new Map<PowerUpId, THREE.SpriteMaterial>();
  private tokenGeos = new Map<PowerUpId, THREE.BufferGeometry>();
  private tokenMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, metalness: 0.05, emissive: 0x1a1a22 });
  private cloudMat = cloudMaterial();
  private generation = -1;
  shadows = true;
  /** The avalanche has just swallowed this obstacle (0.2.0): the game flings a piece of it down the bank. */
  onSwallow: ((ob: Obstacle) => void) | null = null;
  private slideMat: THREE.MeshBasicMaterial;

  constructor(private mats: Materials, private assets: Assets) {
    // a side slide is drawn with the avalanche's own painting, pouring in off the bank
    const at = new THREE.Texture();
    if (assets.art.avalanche) { at.image = assets.art.avalanche; at.needsUpdate = true; }
    at.colorSpace = THREE.SRGBColorSpace;
    this.slideMat = new THREE.MeshBasicMaterial({ map: at, transparent: true, alphaTest: 0.05, depthWrite: false, side: THREE.DoubleSide, color: assets.art.avalanche ? 0xffffff : 0xeef4ff });
    const coinGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.09, 20);
    coinGeo.rotateX(Math.PI / 2);
    const tex = coinTexture();
    const face = new THREE.MeshBasicMaterial({ map: tex });
    const rim = new THREE.MeshBasicMaterial({ color: 0xd99a14 });
    // RUSH HOUR's Blender coin under its polished-gold matcap; the snowflake coin only if that failed to load
    this.coins = assets.coin
      ? new THREE.InstancedMesh(assets.coin.geometry, new THREE.MeshMatcapMaterial({ matcap: assets.coin.matcap, vertexColors: true }), MAX_COINS)
      : new THREE.InstancedMesh(coinGeo, [rim, face, face], MAX_COINS);
    this.coins.count = 0;
    this.coins.frustumCulled = false;
    this.group.add(this.coins);
    for (const id of Object.keys(POWERUP_ICON) as PowerUpId[]) {
      const t = new THREE.TextureLoader().load(POWERUP_ICON[id]);
      t.colorSpace = THREE.SRGBColorSpace;
      this.tokenMats.set(id, new THREE.SpriteMaterial({ map: t, fog: false }));
      const g = assets.part(TOKEN_MODEL[id]);
      if (g) {
        // centred on its middle and 1.3 m tall
        const geo = g.clone(); geo.computeBoundingBox();
        const b = geo.boundingBox!, c = b.getCenter(new THREE.Vector3()), h = b.max.y - b.min.y;
        geo.translate(-c.x, -c.y, -c.z); geo.scale(1.3 / h, 1.3 / h, 1.3 / h);
        this.tokenGeos.set(id, geo);
      }
    }
  }

  private take(id: string): THREE.Object3D {
    const pool = this.pools.get(id);
    const reuse = pool?.pop();
    if (reuse) { reuse.visible = true; return reuse; }
    const geo = id === 'slide' ? null : this.assets.part(MODEL[id]);
    let obj: THREE.Object3D;
    if (id === 'slide') obj = this.makeSlide();
    else if (geo) obj = new THREE.Mesh(geo, this.mats.prop);
    else {
      // no model: a plain block the size of the collision box
      const d = { width: 2.4, height: 1 };
      obj = new THREE.Mesh(new THREE.BoxGeometry(d.width, d.height, 1).translate(0, d.height / 2, 0), new THREE.MeshLambertMaterial({ color: 0x6d6a72 }));
    }
    obj.userData.kind = id;
    (obj as THREE.Mesh).castShadow = this.shadows && id !== 'crevasse' && id !== 'powder';
    (obj as THREE.Mesh).receiveShadow = true;
    this.group.add(obj);
    return obj;
  }

  /** A side slide: billows of the painted avalanche over a heap of fresh snow, pouring in from the bank. */
  private makeSlide(): THREE.Object3D {
    const g = new THREE.Group();
    const heapGeo = this.assets.part('PP_Slide_Heap');
    const heap = heapGeo ? new THREE.Mesh(heapGeo, this.mats.prop)
      : new THREE.Mesh(new THREE.SphereGeometry(1, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2).scale(1.7, 1.3, 4.2), new THREE.MeshLambertMaterial({ color: 0xeef3ff }));
    heap.receiveShadow = true;
    g.add(heap);
    for (let i = 0; i < 3; i++) {
      // 0.6.0: Blender billows of snow, or the painted ones if the models are missing
      const cg = this.assets.part(CLOUDS[i]);
      const m = cg ? new THREE.Mesh(cg, this.cloudMat) : new THREE.Mesh(new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0), this.slideMat);
      if (cg) { m.userData.depth = 1; m.castShadow = this.shadows; } else m.renderOrder = 3;
      m.name = 'puff' + i;
      g.add(m);
    }
    return g;
  }

  private give(obj: THREE.Object3D): void {
    obj.visible = false;
    const id = obj.userData.kind as string;
    let pool = this.pools.get(id);
    if (!pool) { pool = []; this.pools.set(id, pool); }
    pool.push(obj);
  }

  /** Throw away every view (a new run, or 3D models switched on or off). */
  rebuild(): void {
    for (const o of this.obstacleViews.values()) this.give(o);
    this.obstacleViews.clear();
    for (const [, t] of this.tokens) { t.visible = false; this.tokenPool.get(t.userData.kind)!.push(t); }
    this.tokens.clear();
  }

  setShadows(on: boolean): void {
    this.shadows = on;
    this.group.traverse(o => { const m = o as THREE.Mesh; if (m.isMesh && m !== this.coins) m.castShadow = on && m.userData.kind !== 'crevasse' && m.userData.kind !== 'powder'; });
  }

  sync(world: World, time: number): void {
    if (world.generation !== this.generation) { this.rebuild(); this.generation = world.generation; }
    const path = world.path;

    // ---- obstacles
    const seen = new Set<number>();
    for (const ob of world.obstacles.active) {
      if (ob.scripted) continue;     // 0.9.0: drawn by its set piece
      seen.add(ob.id);
      let view = this.obstacleViews.get(ob.id);
      if (!view) { view = this.take(ob.def.id); this.obstacleViews.set(ob.id, view); view.userData.knock = 0; view.userData.swallowed = false; }
      this.place(view, ob, world, time);
    }
    for (const [id, view] of this.obstacleViews) if (!seen.has(id)) { this.give(view); this.obstacleViews.delete(id); }

    // ---- coins: spinning, bobbing gold
    const list = world.coins.active;
    let n = 0;
    const behind = world.player.s - 2.5;
    for (const c of list) {
      if (n >= MAX_COINS) break;
      // a coin left behind is not drawn once it is past her (it would fill the screen going past the camera)
      if (c.s < behind) continue;
      path.pose(c.s, c.x, c.y + Math.sin(time * 3 + c.s * 0.4) * 0.06, pose);
      e.set(0, -pose.heading + time * 3.2 + c.s * 0.25, 0);
      q.setFromEuler(e);
      v3.set(pose.x, pose.y, pose.z);
      sc.setScalar(1);
      m4.compose(v3, q, sc);
      this.coins.setMatrixAt(n++, m4);
    }
    this.coins.count = n;
    this.coins.instanceMatrix.needsUpdate = true;

    // ---- power-up tokens: the Blender badge, bobbing over the snow
    const want = new Set<number>();
    for (const k of world.powerups.pickups) {
      want.add(k.id);
      let t = this.tokens.get(k.id);
      if (!t) {
        const pool = this.tokenPool.get(k.kind) ?? [];
        this.tokenPool.set(k.kind, pool);
        t = pool.pop();
        if (!t) {
          const geo = this.tokenGeos.get(k.kind);
          let s: THREE.Object3D;
          if (geo) { const mesh = new THREE.Mesh(geo, this.tokenMat); mesh.castShadow = this.shadows; s = mesh; }
          else { s = new THREE.Sprite(this.tokenMats.get(k.kind)!); s.scale.set(1.5, 1.5, 1); }
          t = new THREE.Group(); t.add(s);
          // a soft ring of the token's colour on the snow below it
          const ring = new THREE.Mesh(new THREE.RingGeometry(0.55, 0.8, 28).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: POWERUPS[k.kind].colour, transparent: true, opacity: 0.5, depthWrite: false }));
          ring.name = 'ring';
          t.add(ring);
          t.userData.kind = k.kind;
          this.group.add(t);
        }
        t.visible = true;
        this.tokens.set(k.id, t);
      }
      path.pose(k.s, k.x, 0, pose);
      t.position.set(pose.x, pose.y, pose.z);
      const sprite = t.children[0];
      sprite.position.y = k.y + 0.35 + Math.sin(time * 2.6 + k.id) * 0.15;
      // the 3D token turns to and fro, facing up the run
      sprite.rotation.set(0, -pose.heading + Math.sin(time * 1.8 + k.id) * 0.7, 0);
      const ring = t.getObjectByName('ring')!;
      ring.position.y = 0.05;
      ring.scale.setScalar(1 + Math.sin(time * 4) * 0.08);
    }
    for (const [id, t] of this.tokens) if (!want.has(id)) { t.visible = false; this.tokenPool.get(t.userData.kind)!.push(t); this.tokens.delete(id); }
  }

  private place(view: THREE.Object3D, ob: Obstacle, world: World, time: number): void {
    const path = world.path;
    path.pose(ob.s, ob.x, 0, pose);
    const grade = path.gradeAt(ob.s);
    const flat = LIES_FLAT.has(ob.def.id);
    let y = pose.y, tilt = flat ? -Math.atan(grade) : 0, roll = 0, yaw = -pose.heading;
    if (ob.def.id === 'yak') {
      // the yak plods across its lane, chewing
      yaw += Math.sin(time * 0.7 + ob.id) * 0.25;
      y += Math.abs(Math.sin(time * 3 + ob.id)) * 0.03;
    }
    if (ob.def.id === 'flagline' || ob.def.id === 'bough') roll = Math.sin(time * 2.2 + ob.id) * 0.04;
    if (ob.smashed) {
      // smashed aside by a rider on turbo wax: it tumbles away off the run
      view.userData.knock = Math.min(1.5, (view.userData.knock as number) + 1 / 60);
      const k = view.userData.knock as number;
      y += k * 3 - k * k * 2.2;
      roll += k * 4 * (ob.x >= 0 ? -1 : 1);
      pose.x += Math.cos(pose.heading) * k * 6 * (ob.x >= 0 ? 1 : -1);
      pose.z += Math.sin(pose.heading) * k * 6 * (ob.x >= 0 ? 1 : -1);
    }
    if (ob.def.id === 'slide') {
      // pouring in from the outside bank: the billows lean in and roll, the heap shivers
      const side = ob.x < 0 ? -1 : 1;
      for (let i = 0; i < 3; i++) {
        const m = view.getObjectByName('puff' + i)!;
        const ph = time * (2.4 + i * 0.7) + ob.id + i * 2.1;
        m.position.set(side * (0.6 + i * 0.5) + Math.sin(ph) * 0.15, -0.3, (i - 1) * 2.4);
        m.scale.set(3.4 + Math.sin(ph * 0.8) * 0.3, 2.8 + i * 0.35 + Math.sin(ph) * 0.25, m.userData.depth ? 3.2 : 1);
        m.rotation.set(0, 0, -side * (0.12 + Math.sin(ph * 0.5) * 0.05));
      }
      const heap = view.children[0];
      heap.scale.set(1 + Math.sin(time * 9 + ob.id) * 0.03, 1, 1);
      heap.position.x = side * 0.3;
    }
    // swallowed by the avalanche behind her (0.2.0): it tips over and sinks into the snow
    const front = world.avalanche.s;
    if (world.mode !== 'attract' && ob.s < front + 1.5) {
      if (!view.userData.swallowed) { view.userData.swallowed = true; this.onSwallow?.(ob); }
      const k = Math.max(0, Math.min(1, (front + 1.5 - ob.s) / 7));
      y -= k * 3.2;
      tilt += k * 1.1;
      roll += k * 0.8 * (ob.x >= 0 ? 1 : -1);
    }
    view.position.set(pose.x, y, pose.z);
    view.rotation.set(tilt, yaw, roll, 'YXZ');
    // gentle variety: the same rock pile is not always the same way round
    if ((ob.def.id === 'rocks' || ob.def.id === 'boulder') && ob.variant === 1) view.rotation.y += Math.PI;
  }
}
