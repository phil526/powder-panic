// Pema as a real 3D model (0.5.0): a skinned mesh generated from her four-view turnaround (tools/rider3d/README.md),
// the same way RUSH HOUR's rider, passenger and drivers were made. The model has an ordinary humanoid skeleton and no
// animation clips. BoarderView still works out her whole pose on its eleven-part stand-in (hidden once this model
// has loaded), and this class copies that pose onto the skeleton every frame:
//   - the pelvis goes where the stand-in's hip joints are and the torso turns as the stand-in's torso does,
//     shared down the spine so she bends rather than folds;
//   - the boots stay on the board with two-bone IK, knees over the toes;
//   - the arms point the way the stand-in's arms point (so every reaction, grab and wave carries over);
//   - the head turns as the stand-in's head turns.
// All the maths is done in "rig space": BoarderView's rig group, board along Z, up +Y, metres.
// The skeleton is walked by hand (a couple of dozen matrices), as in RUSH HOUR's RiderModel.

import * as THREE from 'three';
import { atmos } from './Atmos';

const WANTED: Record<string, RegExp> = {
  hips: /^(hips|pelvis)$/i,
  spine: /^spine$/i, spine1: /^spine0?1$/i, spine2: /^spine0?2$/i,
  neck: /^neck$/i, head: /^head$/i,
  lThigh: /^left(upleg|thigh)$/i, lShin: /^left(leg|shin|calf)$/i, lFoot: /^leftfoot$/i,
  rThigh: /^right(upleg|thigh)$/i, rShin: /^right(leg|shin|calf)$/i, rFoot: /^rightfoot$/i,
  lUpper: /^left(arm|upperarm)$/i, lFore: /^leftfore?arm$/i, lHand: /^lefthand$/i,
  rUpper: /^right(arm|upperarm)$/i, rFore: /^rightfore?arm$/i, rHand: /^righthand$/i,
};

/** What BoarderView hands over each frame, all in rig space. Index 0 is her left side, 1 her right. */
export interface PemaPose {
  /** Midpoint of the hip joints. */
  hip: THREE.Vector3;
  /** How the torso is turned from standing (the stand-in's torso rotation). */
  torso: THREE.Quaternion;
  /** How the head is turned from standing. */
  head: THREE.Quaternion;
  /** Ankle targets. */
  ankles: [THREE.Vector3, THREE.Vector3];
  /** Which way the knees point. */
  knees: [THREE.Vector3, THREE.Vector3];
  /** Directions of the upper arms and forearms. */
  upper: [THREE.Vector3, THREE.Vector3];
  fore: [THREE.Vector3, THREE.Vector3];
}

const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), v3 = new THREE.Vector3(), v4 = new THREE.Vector3();
const q1 = new THREE.Quaternion(), q2 = new THREE.Quaternion(), q3 = new THREE.Quaternion();
const qI = new THREE.Quaternion();
const m1 = new THREE.Matrix4();

export class PemaModel {
  readonly group = new THREE.Group();
  readonly ok: boolean;
  readonly triangles: number;
  /** Rest measurements in rig space after scaling. */
  ankleHeight = 0.08; hipWidth = 0.1;

  private bones: THREE.Bone[] = [];
  private parent: number[] = [];
  private restP: THREE.Vector3[] = []; private restQ: THREE.Quaternion[] = [];
  private mat: THREE.Matrix4[] = []; private rot: THREE.Quaternion[] = [];
  private prefix = new THREE.Matrix4(); private prefixQ = new THREE.Quaternion();
  private idx: Record<string, number> = {};
  private restRot: Record<string, THREE.Quaternion> = {};

  /**
   * `scene` is the loaded GLB scene: the model standing, facing +Z, feet on the ground. `facing` is the rig-space
   * direction her chest should face; `legLength` (hip joint to ankle) sets the scale.
   */
  constructor(scene: THREE.Object3D, texture: THREE.Texture | null, legLength: number, facingYaw: number) {
    let skinned: THREE.SkinnedMesh | null = null, tris = 0;
    scene.traverse(o => {
      const m = o as THREE.SkinnedMesh;
      if (!m.isMesh) return;
      tris += (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3;
      if (m.isSkinnedMesh && !skinned) skinned = m;
      m.castShadow = true;
      m.frustumCulled = false;
      const old = m.material as THREE.MeshStandardMaterial;
      m.material = atmos(new THREE.MeshLambertMaterial({ map: texture ?? old.map ?? null, color: 0xffffff }), 'plain');
    });
    this.triangles = tris;
    const sk = skinned as THREE.SkinnedMesh | null;
    if (!sk) { this.ok = false; return; }
    this.group.add(scene);
    scene.rotation.y = facingYaw;

    const order: THREE.Bone[] = [];
    const rootBones = sk.skeleton.bones.filter(b => !(b.parent as THREE.Bone)?.isBone);
    const walk = (b: THREE.Object3D) => { if ((b as THREE.Bone).isBone) order.push(b as THREE.Bone); for (const c of b.children) walk(c); };
    rootBones.forEach(walk);
    this.bones = order;
    for (const b of order) {
      this.parent.push(order.indexOf(b.parent as THREE.Bone));
      this.restP.push(b.position.clone()); this.restQ.push(b.quaternion.clone());
      this.mat.push(new THREE.Matrix4()); this.rot.push(new THREE.Quaternion());
    }
    for (const key of Object.keys(WANTED)) {
      const i = order.findIndex(b => WANTED[key].test(b.name.replace(/[^a-z0-9]/gi, '').replace(/^mixamorig/i, '')));
      if (i >= 0) this.idx[key] = i;
    }
    const need = ['hips', 'head', 'lThigh', 'lShin', 'lFoot', 'rThigh', 'rShin', 'rFoot', 'lUpper', 'lFore', 'lHand', 'rUpper', 'rFore', 'rHand'];
    this.ok = need.every(k => this.idx[k] !== undefined);
    if (!this.ok) return;

    this.setPrefix(order[0]);
    this.fk();
    const P = (k: string, out = new THREE.Vector3()) => out.setFromMatrixPosition(this.mat[this.idx[k]]);
    const raw = P('lThigh').distanceTo(P('lShin')) + P('lShin').distanceTo(P('lFoot'));
    scene.scale.setScalar(legLength / raw);
    this.setPrefix(order[0]);
    this.fk();
    this.ankleHeight = (P('lFoot').y + P('rFoot').y) / 2;
    this.hipWidth = P('lThigh').distanceTo(P('rThigh')) / 2;
    for (const k of Object.keys(this.idx)) this.restRot[k] = this.rot[this.idx[k]].clone();
  }

  private setPrefix(rootBone: THREE.Bone): void {
    this.prefix.identity();
    const chain: THREE.Object3D[] = [];
    for (let o = rootBone.parent; o && o !== this.group; o = o.parent) chain.unshift(o);
    for (const o of chain) { o.updateMatrix(); this.prefix.multiply(o.matrix); }
    this.prefix.decompose(v1, this.prefixQ, v2);
  }

  private fk(from = 0): void {
    for (let i = from; i < this.bones.length; i++) {
      const b = this.bones[i], p = this.parent[i];
      m1.compose(b.position, b.quaternion, b.scale);
      if (p < 0) { this.mat[i].multiplyMatrices(this.prefix, m1); this.rot[i].multiplyQuaternions(this.prefixQ, b.quaternion); }
      else { this.mat[i].multiplyMatrices(this.mat[p], m1); this.rot[i].multiplyQuaternions(this.rot[p], b.quaternion); }
    }
  }

  private pos(key: string, out: THREE.Vector3): THREE.Vector3 { return out.setFromMatrixPosition(this.mat[this.idx[key]]); }

  private setRot(key: string, q: THREE.Quaternion): void {
    const i = this.idx[key], p = this.parent[i];
    q2.copy(p < 0 ? this.prefixQ : this.rot[p]).invert();
    this.bones[i].quaternion.multiplyQuaternions(q2, q);
    this.fk(i);
  }

  private turn(key: string, by: THREE.Quaternion): void {
    q3.multiplyQuaternions(by, this.rot[this.idx[key]]);
    this.setRot(key, q3.clone());
  }

  /** Swing a bone so its child lies in direction `dir` from it. */
  private point(key: string, child: string, dir: THREE.Vector3): void {
    this.pos(key, v1); this.pos(child, v2);
    v2.sub(v1).normalize();
    v3.copy(dir).normalize();
    if (v3.lengthSq() < 1e-6) return;
    q1.setFromUnitVectors(v2, v3);
    this.turn(key, q1);
  }

  private reach(a: string, b: string, c: string, target: THREE.Vector3, pole: THREE.Vector3): void {
    const root = this.pos(a, new THREE.Vector3());
    const l1 = root.distanceTo(this.pos(b, v1)), l2 = v1.distanceTo(this.pos(c, v2));
    const d = v4.subVectors(target, root);
    const dist = Math.min(Math.max(d.length(), 0.001), l1 + l2 - 0.002);
    d.normalize();
    const along = (l1 * l1 - l2 * l2 + dist * dist) / (2 * dist);
    const h = Math.sqrt(Math.max(0, l1 * l1 - along * along));
    const side = new THREE.Vector3().copy(pole).addScaledVector(d, -pole.dot(d)).normalize();
    const mid = new THREE.Vector3().copy(root).addScaledVector(d, along).addScaledVector(side, h);
    const end = new THREE.Vector3().copy(root).addScaledVector(d, dist);
    this.point(a, b, mid.sub(root));
    this.pos(b, v1);
    this.point(b, c, end.sub(v1));
  }

  pose(t: PemaPose): void {
    if (!this.ok) return;
    for (let i = 0; i < this.bones.length; i++) { this.bones[i].position.copy(this.restP[i]); this.bones[i].quaternion.copy(this.restQ[i]); }
    this.fk();

    // torso: the pelvis takes a third of the turn, the spine the rest, so she bends at the waist
    const spines = ['spine', 'spine1', 'spine2'].filter(k => this.idx[k] !== undefined).sort((a, b) => this.idx[a] - this.idx[b]);   // parent first
    q1.slerpQuaternions(qI, t.torso, 0.35);
    this.turn('hips', q1.clone());
    for (const k of spines) {
      // each spine bone is set to its share of the whole turn, measured from its own rest
      const share = 0.35 + 0.65 * (spines.indexOf(k) + 1) / spines.length;
      q1.slerpQuaternions(qI, t.torso, share);
      this.setRot(k, q3.multiplyQuaternions(q1, this.restRot[k]).clone());
    }
    // pelvis onto the hip target
    const hi = this.idx.hips;
    this.pos('lThigh', v1).add(this.pos('rThigh', v2)).multiplyScalar(0.5);
    v3.subVectors(t.hip, v1);
    v1.setFromMatrixPosition(this.mat[hi]).add(v3);
    const p = this.parent[hi];
    m1.copy(p < 0 ? this.prefix : this.mat[p]).invert();
    this.bones[hi].position.copy(v1.applyMatrix4(m1));
    this.fk();

    // head and neck
    q1.multiplyQuaternions(t.head, this.restRot.head);
    if (this.idx.neck !== undefined) {
      q2.multiplyQuaternions(t.torso, this.restRot.neck);
      q3.multiplyQuaternions(t.head, this.restRot.neck);
      this.setRot('neck', q2.slerp(q3, 0.5).clone());
    }
    this.setRot('head', q1);

    for (let s = 0; s < 2; s++) {
      const L = s === 0;
      const thigh = L ? 'lThigh' : 'rThigh', shin = L ? 'lShin' : 'rShin', foot = L ? 'lFoot' : 'rFoot';
      this.reach(thigh, shin, foot, t.ankles[s], t.knees[s]);
      this.setRot(foot, this.restRot[foot]);                   // boots flat on the board
      const upper = L ? 'lUpper' : 'rUpper', fore = L ? 'lFore' : 'rFore', hand = L ? 'lHand' : 'rHand';
      this.point(upper, fore, t.upper[s]);
      this.point(fore, hand, t.fore[s]);
    }
  }

  joint(key: string, out = new THREE.Vector3()): THREE.Vector3 { return this.idx[key] === undefined ? out.set(0, 0, 0) : this.pos(key, out); }
}
