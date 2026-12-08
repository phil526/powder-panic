// 0.9.0 (Philip 8 Dec: "Set-piece moments. Scripted scares, like an ice bridge collapsing behind her or a crevasse
// opening that she has to jump as the snow breaks up"). The look of the four set pieces; the rules are in
// ObstacleManager (scripted obstacles) and World (the warn / go / done events).
//   crevasse: a dark crack across the whole run that splits open into a crevasse as she comes up to it, snow
//             breaking off its lips, and keeps opening behind her
//   bridge:   a chasm across the run with an ice bridge down the middle lane; the bridge falls in behind her
//   pine:     a tall pine on the bank creaks, then topples across the run in front of her; she hops the trunk
//   slides:   the usual side slides (drawn by EntityViews), from both banks at once

import * as THREE from 'three';
import { CFG } from '../core/config';
import type { Pose } from '../core/types';
import type { SetPiece } from '../world/ObstacleManager';
import type { World } from '../world/World';
import type { Assets } from './assets';
import { atmos } from './Atmos';
import type { Effects } from './Effects';
import type { Materials } from './Renderer';
import { snowHeight } from './SlopeView';

const pose: Pose = { x: 0, y: 0, z: 0, heading: 0 };
const BRIDGE_SEGS = 10;
const DEEP = 0x0e2c66, LIP = 0xa8dcff, SNOW = 0xf2f7ff, ICE = 0x7cc6f2, BARK = 0x5e3b22;

interface View {
  sp: SetPiece;
  root: THREE.Group;
  /** The dark hole (crevasse / chasm), scaled along the run as it opens. */
  hole?: THREE.Mesh;
  lips?: THREE.Mesh[];
  /** The ice bridge: a piece per 3 m, each with its own bit of chasm, laid on the run where it is (rollers too). */
  segs?: { pivot: THREE.Group; mesh: THREE.Mesh; under: THREE.Mesh; s: number; fall: number; spin: THREE.Vector3 }[];
  tree?: THREE.Group;
  fallT: number;
  open: number;
  landed: boolean;
}

export class SetPieceFX {
  readonly group = new THREE.Group();
  private views = new Map<SetPiece, View>();
  // drawn over the run's lane markings and tracks (they are pulled forward with a polygon offset too)
  private deep = new THREE.MeshBasicMaterial({ color: DEEP, polygonOffset: true, polygonOffsetFactor: -8, polygonOffsetUnits: -8 });
  private lip = atmos(new THREE.MeshLambertMaterial({ color: LIP, emissive: 0x2a5a8a, emissiveIntensity: 0.35 }), 'plain');
  private segMats = [ICE, ICE, SNOW, ICE, ICE, ICE].map(c => atmos(new THREE.MeshLambertMaterial({ color: c }), 'plain'));
  private bark = atmos(new THREE.MeshLambertMaterial({ color: BARK }), 'plain');
  private snowMat = atmos(new THREE.MeshLambertMaterial({ color: SNOW }), 'plain');
  private box = new THREE.BoxGeometry(1, 1, 1);
  /** Called with the kind and a strength when something dramatic happens (camera, sound, pad). */
  onImpact: ((kind: string, amount: number) => void) | null = null;

  constructor(private mats: Materials, private assets: Assets) {}

  update(dt: number, world: World, fx: Effects): void {
    const live = new Set<SetPiece>();
    for (const sp of world.obstacles.setPieces) {
      if (sp.kind === 'slides') continue;
      live.add(sp);
      let v = this.views.get(sp);
      if (!v) { v = this.build(sp); this.views.set(sp, v); this.group.add(v.root); }
      this.place(v, world, dt, fx);
    }
    for (const [sp, v] of this.views) if (!live.has(sp)) { this.drop(v); this.views.delete(sp); }
  }

  clear(): void { for (const v of this.views.values()) this.drop(v); this.views.clear(); }

  private drop(v: View): void {
    this.group.remove(v.root);
    for (const seg of v.segs ?? []) this.group.remove(seg.pivot);
  }

  private build(sp: SetPiece): View {
    const root = new THREE.Group();
    const v: View = { sp, root, fallT: 0, open: 0, landed: false };
    const W = CFG.slope.piste * 2 + 0.6;
    if (sp.kind === 'crevasse') {
      // the hole: a deep dark box whose top sits a hair above the snow, so it reads as a gap in it
      v.hole = new THREE.Mesh(this.box, this.deep);
      v.hole.scale.set(W, 4, 1);
      v.hole.position.y = -2 + 0.04;
      root.add(v.hole);
      v.lips = [0, 1].map(() => { const m = new THREE.Mesh(this.box, this.lip); m.scale.set(W, 0.16, 0.35); root.add(m); return m; });
    }
    if (sp.kind === 'bridge') {
      const len = 30 / BRIDGE_SEGS;
      v.segs = [];
      for (let i = 0; i < BRIDGE_SEGS; i++) {
        const pivot = new THREE.Group();
        // the chasm either side of the bridge; the bit under the bridge only shows once that piece has fallen
        // (the hole is pulled forward over the run's lane paint, so it would draw over the bridge's top too)
        const bw = CFG.slope.laneWidth - 0.1, sideW = (W - bw) / 2;
        for (const sx of [-1, 1]) {
          const hole = new THREE.Mesh(this.box, this.deep);
          hole.scale.set(sideW, 4, len + 0.05);
          hole.position.set(sx * (bw / 2 + sideW / 2), -2 + 0.04, 0);
          pivot.add(hole);
        }
        const under = new THREE.Mesh(this.box, this.deep);
        under.scale.set(bw + 0.02, 4, len + 0.05);
        under.position.y = -2 + 0.04;
        under.visible = false;
        pivot.add(under);
        // icy lips where the chasm starts and ends
        if (i === 0 || i === BRIDGE_SEGS - 1) {
          const lip = new THREE.Mesh(this.box, this.lip);
          lip.scale.set(W, 0.16, 0.35);
          lip.position.set(0, 0.04, i === 0 ? len / 2 + 0.12 : -len / 2 - 0.12);
          pivot.add(lip);
        }
        const m = new THREE.Mesh(this.box, this.segMats);
        m.scale.set(CFG.slope.laneWidth - 0.1, 0.7, len + 0.02);
        m.castShadow = true;
        pivot.add(m);
        this.group.add(pivot);
        v.segs.push({ pivot, mesh: m, under, s: sp.s + (i + 0.5) * len, fall: 0, spin: new THREE.Vector3((Math.random() - 0.5) * 2, (Math.random() - 0.5) * 0.6, (Math.random() - 0.5) * 2) });
      }
    }
    if (sp.kind === 'pine') {
      // pivot at its foot on the bank; the trunk reaches right across the run and the crown lands on the far bank
      const tree = new THREE.Group();
      const trunkLen = CFG.slope.piste * 2 + 2.6;
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.34, trunkLen, 9).translate(0, trunkLen / 2, 0), this.bark);
      trunk.castShadow = true;
      tree.add(trunk);
      // snow along the top of the trunk once it lies across the run (it is on the side that ends up uppermost)
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.22, trunkLen * 0.9, 7).translate(0, trunkLen * 0.48, 0), this.snowMat);
      cap.position.x = 0.18 * -1;
      cap.name = 'cap';
      tree.add(cap);
      const crown = this.assets.part('PP_Decor_PineTall');
      if (crown) {
        const c = new THREE.Mesh(crown, this.mats.prop);
        c.scale.setScalar(1.05);
        c.position.y = trunkLen - 1.2;
        c.castShadow = true;
        tree.add(c);
      }
      // a few broken branch stubs
      for (let i = 0; i < 5; i++) {
        const b = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.08, 0.9, 5), this.bark);
        b.position.set(0, 2.2 + i * 2.1, 0);
        b.rotation.set(0.9 * (i % 2 ? 1 : -1), 0, 0.6);
        tree.add(b);
      }
      v.tree = tree;
      root.add(tree);
    }
    return v;
  }

  private place(v: View, world: World, dt: number, fx: Effects): void {
    const sp = v.sp, p = world.player, path = world.path;
    const d = sp.s - p.s;
    const at = sp.kind === 'crevasse' ? sp.s + 0.9 : sp.s;
    path.pose(at, 0, 0, pose);
    v.root.position.set(pose.x, pose.y, pose.z);
    v.root.rotation.set(-Math.atan(path.gradeAt(at)), -pose.heading, 0, 'YXZ');
    const fwdX = Math.sin(pose.heading), fwdZ = -Math.cos(pose.heading);

    if (sp.kind === 'crevasse') {
      // a hairline crack until she is close, then it splits open (the hop clears it at any width shown)
      const target = d > 60 ? 0.05 : d > 26 ? 0.05 + (60 - d) / 34 * 1.75 : p.s < sp.s + 2 ? 1.8 : Math.min(5, 1.8 + (p.s - sp.s - 2) * 0.12);
      const was = v.open;
      v.open += (target - v.open) * Math.min(1, dt * 6);
      this.setHole(v, v.open);
      // snow breaking off the lips while it opens
      if (v.open - was > 0.002 || (d < 26 && Math.random() < dt * 8)) {
        for (let i = 0; i < 2; i++) {
          const x = (Math.random() - 0.5) * CFG.slope.piste * 2, side = Math.random() < 0.5 ? -1 : 1;
          path.pose(sp.s + 0.9 + side * v.open / 2, x, 0.1, pose);
          fx.snow(pose.x, pose.y, pose.z, 2, 1.6, 1.4, 0.7, fwdX * side * 0.8, fwdZ * side * 0.8);
        }
      }
      if (d < 30 && !v.landed) { v.landed = true; this.onImpact?.('crevasse', 0.5); }
    }

    if (sp.kind === 'bridge') {
      const len = 30 / BRIDGE_SEGS;
      for (const seg of v.segs!) {
        path.pose(seg.s, 0, 0, pose);
        seg.pivot.position.set(pose.x, pose.y, pose.z);
        seg.pivot.rotation.set(-Math.atan(path.gradeAt(seg.s)), -pose.heading, 0, 'YXZ');
        // each piece of the bridge goes a moment after she is off it (or once the avalanche reaches it)
        const gone = p.s > seg.s + len / 2 + 2.5 || world.avalanche.s > seg.s - 4;
        if (gone && seg.fall === 0) {
          seg.fall = 0.0001;
          path.pose(seg.s, 0, 0.2, pose);
          fx.snow(pose.x, pose.y, pose.z, 10, 2.6, 2.2, 0.8);
          if (p.s - seg.s < 12) this.onImpact?.('bridge', 0.22);
        }
        if (seg.fall > 0) seg.fall += dt;
        const t = seg.fall;
        seg.mesh.position.set(0, -0.3 - 6 * t * t, 0);
        seg.mesh.rotation.set(seg.spin.x * t, seg.spin.y * t, seg.spin.z * t);
        seg.mesh.visible = t < 2.2;
        seg.under.visible = t > 0.12;
      }
    }

    if (sp.kind === 'pine') {
      const side = sp.side, tree = v.tree!;
      const footX = side * (CFG.slope.piste + 1.2);
      tree.position.set(footX, snowHeight(sp.s, footX) - 0.2, -0.5);
      // upright and creaking until she is in range, then it goes over across the run, bounces once, and settles
      if (sp.started) v.fallT += dt;
      const t = v.fallT;
      let a = Math.min(Math.PI / 2, 0.5 * 3.4 * t * t);
      if (a >= Math.PI / 2) {
        if (!v.landed) {
          v.landed = true;
          this.onImpact?.('pine', 0.45);
          for (let i = 0; i < 14; i++) {
            const x = -side * (Math.random() * CFG.slope.piste * 2 - CFG.slope.piste);
            path.pose(sp.s + 0.5, x, 0.3, pose);
            fx.snow(pose.x, pose.y, pose.z, 3, 3.2, 2.6, 0.7);
          }
        }
        const after = t - Math.sqrt(Math.PI / 3.4);
        a = Math.PI / 2 - Math.abs(Math.sin(after * 9)) * Math.exp(-after * 6) * 0.12;
      } else if (!sp.started && d < 75) a = Math.sin(performance.now() * 0.006) * 0.025;   // the creak before it goes
      // it falls towards the run: from the left bank (side -1) that is towards +x
      tree.rotation.set(0, 0, side * a);
      // the trunk lies on the snow: lift so it rests on it rather than in it
      tree.position.y += Math.sin(a) * 0.36;
      const cap = tree.getObjectByName('cap')!;
      cap.position.x = 0.18 * side;
    }
  }

  /** Open the crevasse (and its icy lips) to `len` metres across, centred on the root. */
  private setHole(v: View, len: number): void {
    const z = 0;
    v.hole!.scale.z = Math.max(0.02, len);
    v.hole!.position.z = z;
    v.lips![0].position.set(0, 0.04, z + len / 2 + 0.12);
    v.lips![1].position.set(0, 0.04, z - len / 2 - 0.12);
  }
}
