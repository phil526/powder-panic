// Pema on her board: the Blender model in eleven parts (tools/blender/make_models.py), posed every frame from
// the rider's gameplay state. She rides regular, side-on to the run, chest to the right; her knees bend over the
// board with a little two-bone solver so her boots stay on it however low she crouches.

import * as THREE from 'three';
import { clamp, damp } from '../core/rng';
import type { PlayerController } from '../world/PlayerController';
import type { Assets } from './assets';
import type { Materials } from './Renderer';
import { PemaModel, type PemaPose } from './PemaModel';

const THIGH = 0.426, SHIN = 0.404;
const FOOT_Y = 0.1;
/** For the rigged model: the top of the board, and how far apart her boots are along it. */
const BOARD_TOP = 0.05, STANCE = 0.21;
const V1 = new THREE.Vector3(), V2 = new THREE.Vector3(), V3 = new THREE.Vector3();
const M1 = new THREE.Matrix4();

export class BoarderView {
  /** On the snow, turned to the run. */
  readonly root = new THREE.Group();
  /** Tips with the slope. */
  private pitch = new THREE.Group();
  /** Height above the snow. */
  private lift = new THREE.Group();
  /** Turns about her middle: leans, spins, flips and tumbles. */
  private spin = new THREE.Group();
  private rig = new THREE.Group();
  private hips = new THREE.Group();
  private head = new THREE.Group();
  private parts = new Map<string, THREE.Object3D>();
  private blob: THREE.Mesh;
  private shield: THREE.Mesh;
  private c = 0.12;              // crouch, 0 standing .. 1 right down
  private bend = -0.2;           // torso bent over the board
  private carve = 0;
  private tumble = 0;
  private sink = 0;
  private wobble = 0;
  private lastHearts = 3;
  /** The menu's slow S-turns (the title screen). */
  menu = false;
  /** 0..1: how close the avalanche is (0.2.0): she rides lower and tenser with it on her heels. */
  fear = 0;
  private glanceT = 0;
  private glanceLen = 0;
  // 0.4.0, Pema comes to life (Philip: "the character needs more animations to bring him to life", then "add All 10")
  private popT = 0;              // the pop off the snow at take-off
  private air = 0;               // 0..1 how far her knees are pulled up in the air
  private hardLand = 0;          // arms thrown out by a heavy landing
  private pumpT = 0;             // a fist pump (coin streak)
  private cheerT = 0;            // both arms up (multiplier up)
  private flinchT = 0;           // ducking past something (near miss)
  private stumbleT = 0;          // windmilling arms after a knock
  private startT = 0;            // strapping in and pushing off at the start
  private stopT = 0;             // seconds stopped at base camp (turn round and wave)
  private look = 0;              // head turned towards what is coming (radians)
  /** Where her eyes go: a coin or power-up ahead, as a yaw (radians, + = to her left of the run). Set each frame. */
  lookTo = 0;
  private scarf: THREE.Group[][] = [];
  private neck = new THREE.Vector3();
  /** 0.5.0: the rigged 3D Pema (null: the eleven-part stand-in shows). The stand-in is still posed, hidden, and the model copies it. */
  model: PemaModel | null = null;
  private scarfRoot = new THREE.Group();
  private handLocal = new THREE.Vector3(0, -0.27, 0);
  private side: [string, string] = ['L', 'R'];
  private pp: PemaPose = {
    hip: new THREE.Vector3(), torso: new THREE.Quaternion(), head: new THREE.Quaternion(),
    ankles: [new THREE.Vector3(), new THREE.Vector3()], knees: [new THREE.Vector3(), new THREE.Vector3()],
    upper: [new THREE.Vector3(), new THREE.Vector3()], fore: [new THREE.Vector3(), new THREE.Vector3()],
  };
  /** Something happened: she reacts. */
  cue(kind: 'pump' | 'cheer' | 'flinch' | 'stumble' | 'pop' | 'start' | 'hardLand'): void {
    switch (kind) {
      case 'pump': if (this.cheerT <= 0) this.pumpT = 0.6; break;
      case 'cheer': this.cheerT = 1.0; this.pumpT = 0; break;
      case 'flinch': this.flinchT = 0.55; break;
      case 'stumble': this.stumbleT = 1.0; break;
      case 'pop': this.popT = 0.22; break;
      case 'start': this.startT = 1.6; break;
      case 'hardLand': this.hardLand = 1; break;
    }
  }
  /** Look back over her shoulder at the avalanche for a moment. */
  glanceBack(seconds = 0.9): void { if (this.glanceT <= 0) { this.glanceT = seconds; this.glanceLen = seconds; } }
  /** Where her mouth is, in the world (for her breath in the cold). */
  mouth(out: THREE.Vector3): THREE.Vector3 {
    if (this.model) {
      this.rig.updateWorldMatrix(true, false);
      return this.model.joint('head', out).add(V3.set(0.1, 0.08, 0).applyQuaternion(this.pp.head)).applyMatrix4(this.rig.matrixWorld);
    }
    this.head.updateWorldMatrix(true, false); return out.set(0, 0.14, 0.09).applyMatrix4(this.head.matrixWorld);
  }

  constructor(private assets: Assets, mats: Materials) {
    const add = (name: string, parent: THREE.Object3D, at: THREE.Vector3) => {
      const geo = assets.part('PP_Pema_' + name);
      const holder = new THREE.Group();
      holder.position.copy(at);
      if (geo) {
        const mesh = new THREE.Mesh(geo, mats.rider);
        mesh.castShadow = true;
        holder.add(mesh);
      }
      parent.add(holder);
      this.parts.set(name, holder);
      return holder;
    };
    const j = (name: string) => assets.joints.get('PP_Pema_' + name) ?? new THREE.Vector3();
    const waist = j('Torso');
    this.root.add(this.pitch); this.pitch.add(this.lift); this.lift.add(this.spin);
    this.spin.position.y = 0.85;
    this.rig.position.y = -0.85;
    this.spin.add(this.rig);
    add('Board', this.rig, j('Board'));
    for (const side of ['L', 'R']) { add('Thigh' + side, this.rig, j('Thigh' + side)); add('Shin' + side, this.rig, j('Shin' + side)); }
    this.hips.position.copy(waist);
    this.hips.rotation.order = 'YXZ';
    this.rig.add(this.hips);
    add('Torso', this.hips, new THREE.Vector3());
    const neck = j('Head').clone().sub(waist);
    this.head.position.copy(neck); this.head.rotation.order = 'YXZ';
    this.hips.add(this.head);
    add('Head', this.head, new THREE.Vector3());
    for (const side of ['L', 'R']) {
      const sh = add('UpperArm' + side, this.hips, j('UpperArm' + side).clone().sub(waist));
      add('Forearm' + side, sh, j('Forearm' + side).clone().sub(j('UpperArm' + side)));
    }

    this.blob = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 2.0).rotateX(-Math.PI / 2), mats.blob);
    this.blob.renderOrder = 2;
    this.root.add(this.blob);
    this.shield = new THREE.Mesh(new THREE.SphereGeometry(1.25, 20, 14), new THREE.MeshBasicMaterial({ color: 0x8fd8ff, transparent: true, opacity: 0.22, depthWrite: false }));
    this.shield.position.y = 0.95;
    this.shield.visible = false;
    this.lift.add(this.shield);

    // her red scarf: two tails from the back of her neck that stream out behind her and flap (0.4.0)
    this.neck.copy(j('Head')).sub(waist).add(new THREE.Vector3(0, -0.04, 0));
    const scarfMat = new THREE.MeshStandardMaterial({ color: 0xd9282b, roughness: 0.8, side: THREE.DoubleSide });
    const seg = new THREE.BoxGeometry(0.035, 0.16, 0.11).translate(0, -0.08, 0);
    for (const dz of [-0.03, 0.04]) {
      const chain: THREE.Group[] = [];
      let parent: THREE.Object3D = this.scarfRoot;
      for (let i = 0; i < 4; i++) {
        const g = new THREE.Group();
        if (i === 0) g.position.set(0.1, -0.02, dz);   // the back of her neck (her back is +X in her own space)
        else g.position.y = -0.15;
        const m = new THREE.Mesh(seg, scarfMat);
        m.castShadow = true;
        m.scale.z = 1 - i * 0.12;
        g.add(m);
        parent.add(g);
        chain.push(g);
        parent = g;
      }
      this.scarf.push(chain);
    }
    this.scarfRoot.position.copy(this.neck);
    this.hips.add(this.scarfRoot);

    // the rigged model, if it loaded
    const pm = assets.pemaModel;
    if (pm) {
      const model = new PemaModel(pm.scene, pm.texture, THIGH + SHIN, Math.PI / 2);
      if (model.ok) {
        this.model = model;
        this.rig.add(model.group);
        for (const [name, holder] of this.parts) if (name !== 'Board') holder.children.forEach(c => { if ((c as THREE.Mesh).isMesh) c.visible = false; });
        // the scarf now hangs from the model's neck, in rig space
        this.hips.remove(this.scarfRoot);
        this.rig.add(this.scarfRoot);
        for (const chain of this.scarf) chain[0].position.x = -0.1;   // the model's back is -X: out over her hood
        // which of the stand-in's sides is the model's left
        model.joint('lThigh', V1);
        this.side = (V1.z > 0) === (j('ThighL').z > 0) ? ['L', 'R'] : ['R', 'L'];
        const fa = assets.part('PP_Pema_ForearmL');
        if (fa) { fa.computeBoundingBox(); const b = fa.boundingBox!; this.handLocal.set(0, b.min.y + 0.03, 0); }
      }
    }
  }

  /** The stand-in's transform relative to the rig (for copying her pose onto the model). */
  private toRig(o: THREE.Object3D, out: THREE.Matrix4): THREE.Matrix4 {
    out.identity();
    for (let x: THREE.Object3D | null = o; x && x !== this.rig; x = x.parent) { x.updateMatrix(); out.premultiply(x.matrix); }
    return out;
  }

  /** Copy the stand-in's pose onto the rigged model. */
  private poseModel(): void {
    const m = this.model!, t = this.pp;
    // pelvis between the stand-in's hip joints
    t.hip.set(0, 0, 0);
    for (const s of ['L', 'R']) t.hip.add(this.parts.get('Thigh' + s)!.position);
    t.hip.multiplyScalar(0.5);
    this.hips.updateMatrix(); this.head.updateMatrix();
    t.torso.copy(this.hips.quaternion);
    t.head.copy(this.hips.quaternion).multiply(this.head.quaternion);
    for (let i = 0; i < 2; i++) {
      const s = this.side[i];
      const shin = this.parts.get('Shin' + s)!;
      const sz = Math.sign(shin.position.z) || (i === 0 ? 1 : -1);
      t.ankles[i].set(-0.03, BOARD_TOP + m.ankleHeight, sz * STANCE);
      t.knees[i].set(1, 0, sz * 0.35);
      const ua = this.parts.get('UpperArm' + s)!, fa = this.parts.get('Forearm' + s)!;
      const sh = V1.setFromMatrixPosition(this.toRig(ua, M1));
      const el = V2.setFromMatrixPosition(this.toRig(fa, M1));
      const hd = V3.copy(this.handLocal).applyMatrix4(M1);
      t.upper[i].subVectors(el, sh);
      t.fore[i].subVectors(hd, el);
    }
    m.pose(t);
    // the scarf from the back of her neck, turned with her torso
    m.joint('neck', this.scarfRoot.position);
    this.scarfRoot.quaternion.copy(this.hips.quaternion);
  }

  private set(name: string, x: number, y: number, z: number): void {
    const o = this.parts.get(name);
    if (o) o.rotation.set(x, y, z, 'XYZ');
  }

  /** Bend one leg so its boot stays on the board with the hip at `hipY`. */
  private leg(side: 'L' | 'R', hipY: number): void {
    const thigh = this.parts.get('Thigh' + side), shin = this.parts.get('Shin' + side);
    if (!thigh || !shin) return;
    const D = clamp(hipY - FOOT_Y, 0.25, THIGH + SHIN - 0.002);
    const a1 = Math.acos(clamp((D * D + THIGH * THIGH - SHIN * SHIN) / (2 * D * THIGH), -1, 1));
    thigh.position.y = hipY;
    thigh.rotation.set(0, 0, a1);
    const kx = THIGH * Math.sin(a1), ky = hipY - THIGH * Math.cos(a1);
    shin.position.set(kx, ky, shin.position.z);
    shin.rotation.set(0, 0, Math.atan2(-kx, ky - FOOT_Y));
  }

  /**
   * Pose her for this frame. `snowY` is the height of the snow under her and `heading` the way the run goes;
   * `grade` is how steep it is there.
   */
  update(p: PlayerController, snow: { x: number; y: number; z: number; heading: number }, grade: number, dt: number, time: number, shield: boolean, turbo: boolean, magnet = false): void {
    this.root.position.set(snow.x, snow.y, snow.z);
    this.root.rotation.y = -snow.heading;
    this.pitch.rotation.x = -Math.atan(grade) * 0.85;
    this.lift.position.y = p.y;

    // ---- timers
    for (const k of ['popT', 'pumpT', 'cheerT', 'flinchT', 'stumbleT', 'startT'] as const) this[k] = Math.max(0, this[k] - dt);
    this.hardLand = Math.max(0, this.hardLand - dt * 2.2);
    const env = (t: number, len: number) => Math.sin(Math.PI * clamp(1 - t / len, 0, 1));   // 0 -> 1 -> 0 over the cue
    const stopped = p.finished && p.speed < 1.2;
    this.stopT = stopped ? this.stopT + dt : 0;
    const speedK = clamp(p.speed / 30, 0, 1);

    // ---- how low she is
    // breathing: a slow rise and fall, quicker and shallower the faster she goes (6)
    const breath = Math.sin(time * (2.1 + speedK * 1.6));
    let crouch = 0.14 + breath * 0.025, bend = -0.22 + breath * 0.025;
    if (p.tucking || turbo) { crouch = 0.36; bend = -0.62; }
    if (turbo) { crouch = 0.42; bend = -0.8; }                 // a rocket tuck on turbo wax (9)
    if (p.crouching) { crouch = 0.5; bend = -0.5; }
    // carving: knees bend into the turn (1)
    crouch += Math.abs(this.carve) * 0.22;
    // in the air: knees pulled up under her (2)
    this.air = damp(this.air, !p.grounded && p.alive && this.popT <= 0 ? 1 : 0, p.grounded ? 18 : 7, dt);
    if (!p.grounded) { crouch = Math.max(crouch, 0.28 + this.air * 0.2); }
    // the pop: legs straighten hard as she leaves the snow (2)
    if (this.popT > 0) { crouch = -0.06; bend = -0.1; }
    crouch += p.landSquash * 0.34;
    // the avalanche on her heels: lower and leaning on
    if (p.alive && !p.finished) { crouch += this.fear * 0.14; bend -= this.fear * 0.18; }
    // a near miss: she ducks (4)
    const flinch = env(this.flinchT, 0.55);
    crouch += flinch * 0.24; bend -= flinch * 0.25;
    // a knock: knees buckle and she folds over (5)
    const stumble = env(this.stumbleT, 1.0);
    crouch += stumble * 0.26; bend -= stumble * 0.3;
    // the start: bent right down strapping her back foot in, then up and away (10)
    const strap = this.startT > 0.9 ? 1 : this.startT > 0.55 ? (this.startT - 0.55) / 0.35 : 0;
    const push = this.startT > 0 && this.startT <= 0.9 ? env(this.startT, 0.9) : 0;
    if (strap > 0) { crouch = Math.max(crouch, 0.55 * strap); bend = Math.min(bend, -1.05 * strap); }
    crouch -= push * 0.08;
    if (p.finished && p.speed < 6) { crouch = 0.04 + breath * 0.02; bend = -0.05; }
    // skidding to a stop at base camp: low, on her heel edge
    if (p.finished && p.speed >= 1.2 && p.speed < 12) { crouch = 0.34; bend = -0.15; }
    this.c = damp(this.c, crouch, 14, dt);
    this.bend = damp(this.bend, bend, 10, dt);
    const hipY = 0.92 - this.c * 0.4;
    this.leg('L', hipY); this.leg('R', hipY);
    this.hips.position.y = hipY;
    // shoulders turned a little down the mountain, head looking where she is going
    // a glance back up the mountain: head and shoulders turn round over her back shoulder, and back
    this.glanceT = Math.max(0, this.glanceT - dt);
    const u = this.glanceT > 0 && p.alive ? 1 - this.glanceT / this.glanceLen : 1;
    const g = Math.min(1, Math.sin(Math.PI * u) * 1.6);
    // her eyes go to the coins and power-ups coming up (7)
    this.look = damp(this.look, p.alive && !p.finished ? clamp(this.lookTo, -0.6, 0.6) : 0, 5, dt);
    const counter = -this.carve * 0.35;                          // shoulders twist against the turn (1)
    this.hips.rotation.set(0, 0.3 - g * 0.45 + counter, this.bend);
    const nod = Math.sin(time * (2.1 + speedK * 1.6) + 0.9) * 0.03;
    this.head.rotation.set(flinch * 0.25, 0.55 - g * 2.0 + this.look - counter * 0.6, -this.bend * 0.7 + g * 0.15 + nod - flinch * 0.35);

    // ---- arms: out for balance, tucked in for speed, up in the air for joy at the bottom
    const celebrate = p.finished && p.speed < 8;
    const sway = Math.sin(time * 1.7) * 0.08;
    // balance arms by default; carving throws the arms out against the turn (1)
    let rA = 0.95 + sway + this.carve * 0.5, rZ = 0.35 - this.carve * 0.35, rF = 0.35;
    let lA = -0.75 - sway + this.carve * 0.5, lZ = 0.3 + this.carve * 0.35, lF = 0.45;
    if (celebrate) {
      if (this.stopT > 1.4) {
        // turned round to face the camera: one big wave (10)
        rA = 0.35; rZ = 2.7 + Math.sin(time * 9) * 0.35; rF = 0.25 + Math.sin(time * 9 + 0.6) * 0.25;
        lA = -0.3; lZ = 0.15; lF = 0.6;
      } else {
        const wave = Math.sin(time * 8) * 0.3;
        rA = 0.4; rZ = 2.6 + wave; rF = 0.3; lA = -0.4; lZ = 2.6 - wave; lF = 0.3;
      }
    } else if (turbo) {
      // a rocket tuck: arms swept back down her sides (9)
      rA = 0.25; rZ = -0.45; rF = 0.15; lA = -0.25; lZ = -0.45; lF = 0.15;
    } else if (p.tucking) {
      rA = 0.5; rZ = 0.9; rF = 1.3; lA = -0.3; lZ = 0.8; lF = 1.3;
    } else if (!p.grounded && this.air > 0.3) {
      // arms up and out for balance in the air (2)
      rA = 1.1; rZ = 1.05; rF = 0.5; lA = -1.0; lZ = 1.0; lF = 0.5;
    }
    if (this.startT > 0) {
      // hands down to her bindings, then a swing forward as she pushes off (10)
      if (strap > 0) { rA = rA + (0.2 - rA) * strap; rZ = rZ + (-0.2 - rZ) * strap; rF = rF + (0.6 - rF) * strap; lA = lA + (-0.2 - lA) * strap; lZ = lZ + (-0.1 - lZ) * strap; lF = lF + (0.6 - lF) * strap; }
      rZ += push * 1.1; lZ += push * 0.6;
    }
    // power-ups (9): an arm over her face inside the shield bubble, a hand out to the magnet
    if (shield && p.alive && !celebrate && !turbo) { lA = -0.35; lZ = 1.55; lF = 1.75; }
    if (magnet && p.alive && !celebrate && !turbo) { rA = 0.1; rZ = 1.45 + Math.sin(time * 31) * 0.04; rF = 0.08; }
    // a fist pump for a coin streak (3)
    if (this.pumpT > 0) { const k = env(this.pumpT, 0.6); const punch = Math.min(1, k * 1.6); rA = rA + (0.3 - rA) * punch; rZ = rZ + (2.75 - rZ) * punch; rF = rF + (0.9 - rF) * punch; }
    // both arms up when the multiplier goes up (3)
    if (this.cheerT > 0) { const k = Math.min(1, env(this.cheerT, 1.0) * 1.8); const w = Math.sin(time * 10) * 0.25 * k; rA += (0.4 - rA) * k; rZ += (2.6 + w - rZ) * k; rF += (0.3 - rF) * k; lA += (-0.4 - lA) * k; lZ += (2.6 - w - lZ) * k; lF += (0.3 - lF) * k; }
    // a near miss: the front arm up over her face (4)
    if (flinch > 0) { rA += (0.2 - rA) * flinch; rZ += (2.0 - rZ) * flinch; rF += (1.7 - rF) * flinch; }
    // a knock: arms windmill as she fights to stay up (5)
    if (stumble > 0) { const w = time * 15; rZ += Math.sin(w) * 1.3 * stumble; rA += Math.cos(w) * 0.6 * stumble; lZ += Math.sin(w + 2) * 1.3 * stumble; lA += Math.cos(w + 2) * 0.6 * stumble; }
    // a heavy landing throws the arms out (2)
    if (this.hardLand > 0) { const k = this.hardLand; rZ += (1.5 - rZ) * k; lZ += (1.5 - lZ) * k; rF *= 1 - k * 0.7; lF *= 1 - k * 0.7; }
    this.set('UpperArmR', rA, 0, rZ); this.set('UpperArmL', lA, 0, lZ);
    this.set('ForearmR', 0, 0, rF); this.set('ForearmL', 0, 0, lF);

    // ---- the scarf streams out behind her and flaps, more the faster she goes (6)
    const stream = clamp(0.2 + speedK * 0.8 + (p.grounded ? 0 : 0.25), 0, 1.1);
    this.scarf.forEach((chain, side) => chain.forEach((g, i) => {
      const flap = Math.sin(time * (11 + speedK * 9) - i * 1.1 + side * 1.7) * (0.12 + speedK * 0.22) * (0.5 + i * 0.3);
      // the first link lifts away from her back, the rest follow the wind
      // streaming back up the mountain (+Z here) and lifting off her back (-X)
      g.rotation.set(-(i === 0 ? stream * 1.55 + flap : stream * 0.26 + flap), 0, 0.15 + Math.sin(time * 5.3 + i + side) * 0.12 * (1 + i * 0.4));
    }));

    // ---- turns: leans, spins, flips
    const lean = this.menu ? Math.sin(time * 0.9) * 0.22 : p.lean;
    this.carve = damp(this.carve, lean, 10, dt);
    let rx = 0, ry = -this.carve * 0.35, rz = -this.carve * 1.15;      // further over on her edge (1)
    // the stumble pitches her forward and back (5)
    rx += Math.sin(time * 9) * 0.22 * stumble;
    // skid to a stop on her heel edge, then turn round to the camera (10)
    if (p.finished) {
      rz += clamp((p.speed - 1.2) / 10, 0, 1) * 0.35;
      ry += -Math.PI / 2 * clamp((this.stopT - 0.9) / 0.6, 0, 1) ** 2 * (3 - 2 * clamp((this.stopT - 0.9) / 0.6, 0, 1));
    }
    if (p.trick) {
      const t = p.trickProgress, ease = t * t * (3 - 2 * t);
      // grabs reach the board fast and hold it through the top of the jump (8)
      const hold = Math.min(1, Math.sin(t * Math.PI) * 2.2);
      switch (p.trick) {
        case 'spin360': ry += ease * Math.PI * 2; break;
        case 'spin540': ry += ease * Math.PI * 3; break;
        case 'backflip': rx += ease * Math.PI * 2; break;
        case 'frontflip': rx -= ease * Math.PI * 2; break;
        case 'cork': ry += ease * Math.PI * 3; rx += Math.sin(t * Math.PI) * 0.9; break;
        case 'indy': {
          // a grab: knees up, the front hand down to the toe edge
          this.leg('L', hipY - hold * 0.2); this.leg('R', hipY - hold * 0.2);
          this.set('UpperArmR', 0.3, 0, 1.6 * hold + 0.35 * (1 - hold)); this.set('ForearmR', 0, 0, 0.2);
          rz += hold * 0.25;
          break;
        }
        case 'method': {
          this.set('UpperArmL', -0.2, 0, -1.4 * hold + 0.3); this.set('ForearmL', 0, 0, -0.4 * hold);
          rx += hold * 0.35; ry += hold * 0.5;
          break;
        }
        case 'nose': {
          // the front hand down to the nose, the board tipped up, back arm out for style
          this.leg('L', hipY - hold * 0.26); this.leg('R', hipY - hold * 0.08);
          this.set('UpperArmR', 0.9 * hold + 0.95 * (1 - hold), 0, 1.25 * hold + 0.35 * (1 - hold)); this.set('ForearmR', 0, 0, 0.15);
          this.set('UpperArmL', -1.2, 0, 1.9 * hold + 0.3); this.set('ForearmL', 0, 0, 0.2);
          rx -= hold * 0.4;
          break;
        }
        case 'tail': {
          // the back hand down to the tail, the nose up
          this.leg('L', hipY - hold * 0.08); this.leg('R', hipY - hold * 0.26);
          this.set('UpperArmL', -0.9 * hold - 0.75 * (1 - hold), 0, 1.25 * hold + 0.3 * (1 - hold)); this.set('ForearmL', 0, 0, 0.15);
          this.set('UpperArmR', 1.2, 0, 1.9 * hold + 0.35); this.set('ForearmR', 0, 0, 0.2);
          rx += hold * 0.4;
          break;
        }
      }
    }
    // a knock: a wobble that dies away
    if (p.hearts < this.lastHearts && p.alive) { this.wobble = 1; this.cue('stumble'); }
    this.lastHearts = p.hearts;
    this.wobble = Math.max(0, this.wobble - dt * 1.6);
    rz += Math.sin(time * 26) * 0.35 * this.wobble;

    // down: a tumble and a slide, or swallowed by the avalanche
    if (!p.alive) {
      this.tumble = Math.min(1, this.tumble + dt * 1.4);
      rx += this.tumble * 1.3; rz += this.tumble * 1.4;
      if (p.crashTime > 0.3) this.sink = Math.min(1.6, this.sink + dt * 1.2);
    } else { this.tumble = 0; this.sink = 0; }
    this.spin.rotation.set(rx, ry, rz, 'YXZ');
    if (this.model) this.poseModel();
    this.lift.position.y = p.y - (p.alive ? 0 : this.sink * 0.35) + this.air * 0.16;

    // ---- the shadow on the snow, the shield bubble, the blink after a knock
    const h = Math.max(0, p.y);
    this.blob.scale.setScalar(Math.max(0.35, 1 - h * 0.18));
    (this.blob.material as THREE.MeshBasicMaterial).opacity = Math.max(0.25, 1 - h * 0.22);
    this.blob.position.y = 0.04;
    this.shield.visible = shield && p.alive;
    if (shield) this.shield.scale.setScalar(1 + Math.sin(time * 5) * 0.03);
    this.spin.visible = !(p.alive && p.invulnerable > 0 && p.hearts < 3 && Math.floor(time * 14) % 2 === 0);
  }

  /** Reset the pose between runs. */
  reset(): void {
    this.glanceT = 0; this.fear = 0; this.tumble = 0; this.sink = 0; this.wobble = 0; this.lastHearts = 3; this.c = 0.14;
    this.popT = this.pumpT = this.cheerT = this.flinchT = this.stumbleT = this.startT = this.stopT = this.hardLand = this.air = this.look = this.lookTo = 0;
  }
}
