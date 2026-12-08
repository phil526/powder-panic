// Chase camera (from Rush Hour): raised, directly behind the rider, looking down the run so she sits in the lower
// third with a long view of the mountain ahead. It is placed in track space, so it swings round the carves with
// the run. The title screen's camera is down the slope in front of her, looking back up at her and at the
// avalanche on her tail.

import * as THREE from 'three';
import { CFG } from '../core/config';
import { clamp, damp, lerp } from '../core/rng';
import type { Pose } from '../core/types';
import type { World } from '../world/World';

const pose: Pose = { x: 0, y: 0, z: 0, heading: 0 };
const chasePos = new THREE.Vector3(), chaseLook = new THREE.Vector3();
const menuPos = new THREE.Vector3(), menuLook = new THREE.Vector3();
const backPos = new THREE.Vector3(), backLook = new THREE.Vector3();

export class CameraController {
  private camX = 0;
  private lookX = 0;
  private camY = 0;
  private fov = CFG.camera.fov;
  private menuBlend = 1;       // 1 = menu view, 0 = chase view
  private shake = 0;
  private rush = 0;            // 0..1, eased while the rush power-up runs
  private glanceT = 0;         // seconds left of a look to one side
  private glanceDir = 0;
  private glanceAmt = 0;
  /** 0.7.0: a sideways shove of the camera (a near miss), and a quick widening of the view (a near miss, Rush). */
  private nudgeX = 0;
  private punch = 0;
  /** 0.8.0: the camera's lean into carves and bends (radians, + leans left). */
  private roll = 0;
  /** 0..1 eased speed, for the speed camera. */
  speedT = 0;
  /** Where the chase camera sits along the run (0.3.0, the wave is drawn just in front of it). */
  chaseS = 0;
  /** 0..1: the avalanche wave is up behind her; the camera rises a little to show it (0.3.0). */
  lift = 0;
  private liftY = 0;
  private backT = 0;           // seconds into a look back at the avalanche (0.2.0)
  private backLen = 0;
  /** 0..1: how far the camera is swung round to look back up the mountain (the game slows time by it). */
  lookBackAmount = 0;
  menuMode = true;
  /** The title screen's framing (metres in front of her, camera height, how high up the slope it looks). */
  menuNear = 7.5; menuHeight = 1.0; menuLookUp = 3.2;
  /** The fine shake at speed; off with Settings > Speed effects. */
  tremble = true;
  readonly look = new THREE.Vector3();

  constructor(private camera: THREE.PerspectiveCamera) {}

  /** Swing round for a moment to look back up the mountain at the avalanche breaking behind her (a surge). */
  lookBack(seconds: number): void { if (this.backT <= 0 || this.backT > this.backLen) { this.backT = 0.0001; this.backLen = seconds; } }

  snap(): void { this.backT = 0; this.lookBackAmount = 0; this.camX = 0; this.lookX = 0; this.camY = 0; this.shake = 0; this.glanceT = 0; this.glanceAmt = 0; }

  /** A small, short jolt (knocks and hard landings). Deliberately subtle. */
  jolt(amount: number): void { this.shake = Math.min(0.5, this.shake + amount); }

  /** 0.7.0: knock the camera a little sideways (`dir` -1 left, 1 right) and widen the view for a moment. */
  nudge(dir: number, fov = 4): void { this.nudgeX += dir * 0.32; this.punch = Math.max(this.punch, fov); }

  /** 0.7.0: widen the view for a moment (Rush starting, a surge). */
  kick(fov: number): void { this.punch = Math.max(this.punch, fov); }

  /** Look to one side of the road for a moment (-1 = the left-hand pavement). */
  glance(dir: number, seconds: number): void { this.glanceDir = dir; this.glanceT = seconds; }

  update(dt: number, world: World, time: number): void {
    const C = CFG.camera, p = world.player;
    const speedT = clamp((p.speed - CFG.speed.start) / (CFG.speed.max - CFG.speed.start), 0, 1);
    this.speedT = speedT;
    this.nudgeX = damp(this.nudgeX, 0, 5, dt);
    this.punch = damp(this.punch, 0, 4, dt);
    this.rush = damp(this.rush, world.powerups.has('rush') && p.alive ? 1 : 0, 5, dt);

    // ---- chase view
    this.camX = damp(this.camX, p.x * C.lateralFollow, 9, dt);
    this.lookX = damp(this.lookX, p.x * 0.8, 9, dt);
    this.camY = damp(this.camY, p.y * 0.42 - p.landSquash * 0.1, 8, dt);
    // wide screens see less height, so the camera sits further back and a little lower
    const wide = clamp((this.camera.aspect - 0.75) / 0.9, 0, 1);
    // the faster the ride, the lower the camera drops towards the road: the tarmac rushes by
    this.liftY = damp(this.liftY, this.lift, 2.5, dt);
    // 0.7.0 speed camera: at full speed it tucks in closer behind her and drops towards the snow, more in a Rush
    this.chaseS = p.s - lerp(C.back, C.backLandscape, wide) + this.rush * 0.8 + speedT * speedT * 0.7;
    world.path.pose(this.chaseS, this.camX + this.nudgeX, lerp(C.height, C.heightLandscape, wide) + this.camY - speedT * 0.6 - this.rush * 0.35 + this.liftY * 0.75, pose);
    chasePos.set(pose.x, pose.y, pose.z);
    this.glanceT -= dt;
    this.glanceAmt = damp(this.glanceAmt, this.glanceT > 0 ? this.glanceDir : 0, this.glanceT > 0 ? 14 : 5, dt);
    world.path.pose(p.s + C.lookAhead, this.lookX + this.glanceAmt * 2.3, C.lookHeight + p.y * 0.55, pose);
    chaseLook.set(pose.x, pose.y, pose.z);

    // ---- title screen view (as on the title art): low on the slope in front of her, looking back up the mountain
    // at her and at the avalanche breaking behind her. Wide screens sit further back.
    const sway = Math.sin(time * 0.35);
    world.path.pose(p.s + lerp(this.menuNear, this.menuNear + 2.5, wide), p.x + 1.4 + sway * 0.4, this.menuHeight + Math.cos(time * 0.27) * 0.1, pose);
    menuPos.set(pose.x, pose.y, pose.z);
    world.path.pose(p.s - 10, p.x - 0.4, this.menuLookUp, pose);
    menuLook.set(pose.x, pose.y, pose.z);

    this.menuBlend = damp(this.menuBlend, this.menuMode ? 1 : 0, this.menuMode ? 3 : 3.2, dt);
    const m = this.menuBlend * this.menuBlend * (3 - 2 * this.menuBlend);
    this.camera.position.lerpVectors(chasePos, menuPos, m);
    this.look.lerpVectors(chaseLook, menuLook, m);

    // ---- a look back (0.2.0): swing out to the side and round in front of her, low, looking back up past her at
    // the wave breaking over the slope, then back again. In and out take 0.45 s each.
    let lb = 0;
    if (this.backT > 0 && !this.menuMode && p.alive) {
      this.backT += dt;
      const t = this.backT, L = this.backLen;
      lb = t < 0.45 ? t / 0.45 : t > L - 0.45 ? Math.max(0, (L - t) / 0.45) : 1;
      if (t >= L) { this.backT = 0; lb = 0; }
      lb = lb * lb * (3 - 2 * lb);
    } else this.backT = 0;
    this.lookBackAmount = lb;
    if (lb > 0) {
      world.path.pose(p.s + 6.5, p.x + 2.6, 1.7 + p.y * 0.5, pose);
      backPos.set(pose.x, pose.y, pose.z);
      world.path.pose(p.s - 14, p.x - 0.6, 3.4, pose);
      backLook.set(pose.x, pose.y, pose.z);
      this.camera.position.lerp(backPos, lb);
      this.look.lerp(backLook, lb);
      // swing round the side, not through her
      this.camera.position.y += Math.sin(lb * Math.PI) * 1.4;
    }
    if (m > 0.02 && m < 0.98) this.camera.position.y += Math.sin(m * Math.PI) * 1.2;   // arc over the rider while moving between views

    if (this.shake > 0.001) {
      this.camera.position.x += Math.sin(time * 71) * this.shake * 0.12;
      this.camera.position.y += Math.cos(time * 83) * this.shake * 0.1;
      this.shake = damp(this.shake, 0, 9, dt);
    }
    // a constant fine tremble at speed, stronger during a rush
    const buzz = this.tremble ? (speedT * speedT * 0.012 + this.rush * 0.03) * (1 - m) : 0;
    if (buzz > 0.0005) {
      this.camera.position.x += Math.sin(time * 53) * buzz;
      this.camera.position.y += Math.cos(time * 61) * buzz * 0.8;
    }
    this.camera.lookAt(this.look);
    // 0.8.0 (Philip: "camera leans into carves"): the picture tilts into each lane change and each bend of the run,
    // like a racing game; more the faster she goes. Off with Settings > Speed effects.
    const k = world.path.chunkAt(p.s).k;
    const lean = this.tremble && p.alive ? clamp(-(p.vx * 0.022 + k * p.speed * p.speed * 0.014), -0.15, 0.15) * (1 - m) * (1 - lb) : 0;
    this.roll = damp(this.roll, lean, 4, dt);
    if (Math.abs(this.roll) > 1e-4) this.camera.rotateZ(this.roll);

    // ---- field of view: wider in landscape is not needed, so narrow it; open up with speed
    const base = lerp(C.fov, C.fovLandscape, wide);
    const target = base + (C.fovSpeedBoost * speedT + C.fovRushBoost * this.rush + this.punch) * (1 - m) - m * 8 * wide;
    this.fov = damp(this.fov, target, this.rush > 0.5 || this.punch > 0.5 ? 7 : 3, dt);
    if (Math.abs(this.camera.fov - this.fov) > 0.02) { this.camera.fov = this.fov; this.camera.updateProjectionMatrix(); }
  }
}
