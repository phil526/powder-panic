// Pema on her board: the Blender model in eleven parts (tools/blender/make_models.py), posed every frame from
// the rider's gameplay state. She rides regular, side-on to the run, chest to the right; her knees bend over the
// board with a little two-bone solver so her boots stay on it however low she crouches.

import * as THREE from 'three';
import { clamp, damp } from '../core/rng';
import type { PlayerController } from '../world/PlayerController';
import type { Assets } from './assets';
import type { Materials } from './Renderer';

const THIGH = 0.426, SHIN = 0.404;
const FOOT_Y = 0.1;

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
  /** Look back over her shoulder at the avalanche for a moment. */
  glanceBack(seconds = 0.9): void { if (this.glanceT <= 0) { this.glanceT = seconds; this.glanceLen = seconds; } }
  /** Where her mouth is, in the world (for her breath in the cold). */
  mouth(out: THREE.Vector3): THREE.Vector3 { this.head.updateWorldMatrix(true, false); return out.set(0, 0.14, 0.09).applyMatrix4(this.head.matrixWorld); }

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
  update(p: PlayerController, snow: { x: number; y: number; z: number; heading: number }, grade: number, dt: number, time: number, shield: boolean, turbo: boolean): void {
    this.root.position.set(snow.x, snow.y, snow.z);
    this.root.rotation.y = -snow.heading;
    this.pitch.rotation.x = -Math.atan(grade) * 0.85;
    this.lift.position.y = p.y;

    // ---- how low she is
    let crouch = 0.14 + Math.sin(time * 2.1) * 0.02, bend = -0.22;
    if (p.tucking || turbo) { crouch = 0.36; bend = -0.62; }
    if (p.crouching) { crouch = 0.5; bend = -0.5; }
    if (!p.grounded) { crouch = Math.max(crouch, 0.28); }
    crouch += p.landSquash * 0.22;
    // the avalanche on her heels: lower and leaning on
    if (p.alive && !p.finished) { crouch += this.fear * 0.14; bend -= this.fear * 0.18; }
    if (p.finished && p.speed < 6) { crouch = 0.04; bend = -0.05; }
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
    this.hips.rotation.set(0, 0.3 - g * 0.45, this.bend);
    this.head.rotation.set(0, 0.55 - g * 2.0, -this.bend * 0.7 + g * 0.15);

    // ---- arms: out for balance, tucked in for speed, up in the air for joy at the bottom
    const celebrate = p.finished && p.speed < 8;
    if (celebrate) {
      const wave = Math.sin(time * 8) * 0.3;
      this.set('UpperArmR', 0.4, 0, 2.6 + wave); this.set('UpperArmL', -0.4, 0, 2.6 - wave);
      this.set('ForearmR', 0, 0, 0.3); this.set('ForearmL', 0, 0, 0.3);
    } else if (p.tucking || turbo) {
      this.set('UpperArmR', 0.5, 0, 0.9); this.set('UpperArmL', -0.3, 0, 0.8);
      this.set('ForearmR', 0, 0, 1.3); this.set('ForearmL', 0, 0, 1.3);
    } else {
      const sway = Math.sin(time * 1.7) * 0.08;
      this.set('UpperArmR', 0.95 + sway, 0, 0.35); this.set('UpperArmL', -0.75 - sway, 0, 0.3);
      this.set('ForearmR', 0, 0, 0.35); this.set('ForearmL', 0, 0, 0.45);
    }

    // ---- turns: leans, spins, flips
    const lean = this.menu ? Math.sin(time * 0.9) * 0.22 : p.lean;
    this.carve = damp(this.carve, lean, 10, dt);
    let rx = 0, ry = -this.carve * 0.35, rz = -this.carve * 0.9;
    if (p.trick) {
      const t = p.trickProgress, ease = t * t * (3 - 2 * t);
      switch (p.trick) {
        case 'spin360': ry += ease * Math.PI * 2; break;
        case 'backflip': rx += ease * Math.PI * 2; break;
        case 'frontflip': rx -= ease * Math.PI * 2; break;
        case 'cork': ry += ease * Math.PI * 3; rx += Math.sin(t * Math.PI) * 0.9; break;
        case 'indy': {
          // a grab: knees up, the front hand down to the toe edge
          const g = Math.sin(t * Math.PI);
          this.leg('L', hipY + 0.0 - g * 0.18); this.leg('R', hipY - g * 0.18);
          this.set('UpperArmR', 0.3, 0, 1.6 * g + 0.35 * (1 - g)); this.set('ForearmR', 0, 0, 0.2);
          rz += g * 0.25;
          break;
        }
        case 'method': {
          const g = Math.sin(t * Math.PI);
          this.set('UpperArmL', -0.2, 0, -1.4 * g + 0.3); this.set('ForearmL', 0, 0, -0.4 * g);
          rx += g * 0.35; ry += g * 0.5;
          break;
        }
      }
    }
    // a knock: a wobble that dies away
    if (p.hearts < this.lastHearts && p.alive) this.wobble = 1;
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
    this.lift.position.y = p.y - (p.alive ? 0 : this.sink * 0.35);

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
  reset(): void { this.glanceT = 0; this.fear = 0; this.tumble = 0; this.sink = 0; this.wobble = 0; this.lastHearts = 3; this.c = 0.14; }
}
