// The avalanche: a wall of rolling snow across the whole mountainside, built from the painted cloud on art
// sheet 5 (pp_art_avalanche.webp) hung in staggered layers that churn and billow. It is seen head-on from the
// title screen's camera, and in a run when it catches up (the HUD's gauge and the snow at the screen's edges
// say how close it is the rest of the time).

import * as THREE from 'three';
import { CFG } from '../core/config';
import type { World } from '../world/World';
import type { Art, Assets } from './assets';
import { cloudMaterial } from './EntityViews';

interface Layer { mesh: THREE.Mesh; back: number; x: number; w: number; h: number; phase: number; d: number; turn: number; }
const pose = { x: 0, y: 0, z: 0, heading: 0 };

export class AvalancheView {
  readonly group = new THREE.Group();
  private layers: Layer[] = [];
  /** The solid body of snow behind the cloud, so nothing behind it shows through. */
  private body: THREE.Mesh;

  constructor(art: Art, assets?: Assets) {
    const tex = new THREE.Texture();
    if (art.avalanche) { tex.image = art.avalanche; tex.needsUpdate = true; }
    tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, alphaTest: 0.04, depthWrite: false, side: THREE.DoubleSide, color: art.avalanche ? 0xffffff : 0xeef4ff });
    // back to front: a tall plume behind, then rows of rolling cloud closer to the front
    const spec: [number, number, number, number][] = [
      // back (m behind the front), x, width, height
      [26, -34, 90, 30], [26, 40, 90, 30],
      [16, -46, 64, 20], [16, 6, 64, 21], [16, 56, 64, 20],
      [8, -30, 52, 15], [8, 24, 52, 15],
      [2, -50, 40, 11], [2, -12, 40, 11.5], [2, 26, 40, 11], [2, 58, 40, 10],
    ];
    // 0.6.0 (Philip: "Make all the assets 3D in Blender"): the billows are Blender clouds of snow balls when they loaded
    const clouds = ['PP_Cloud_WideA', 'PP_Cloud_WideB'].map(n => assets?.part(n) ?? null);
    const solid = clouds.every(c => c);
    const cmat = cloudMaterial();
    spec.forEach(([back, x, w, h], i) => {
      const mesh = solid ? new THREE.Mesh(clouds[i % 2]!, cmat) : new THREE.Mesh(new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0), mat);
      if (!solid) mesh.renderOrder = 3 + i;
      // the Blender billows are solid: skip the ones out of view (the painted cards always drew)
      mesh.frustumCulled = solid;
      this.group.add(mesh);
      this.layers.push({ mesh, back, x, w, h, phase: i * 1.7, d: solid ? 0.2 : 0, turn: solid && i % 2 ? Math.PI : 0 });
    });
    this.body = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0.5), new THREE.MeshBasicMaterial({ color: 0xe4edfc }));
    this.group.add(this.body);
  }

  /** `hideFrom`: cloud layers further down the run than this are hidden (in a run they would be in the chase camera's lap; 0.3.0's wave stands in). */
  update(world: World, time: number, hideFrom = Infinity): void {
    const a = world.avalanche, path = world.path;
    const first = path.chunks[0];
    this.group.visible = !!first && a.s > first.s0 - 60 && world.player.s - a.s < 160;
    if (!this.group.visible) return;
    const surge = a.surging;
    for (const L of this.layers) {
      const s = a.s - L.back + Math.sin(time * 1.3 + L.phase) * 1.2;
      path.pose(Math.max(first.s0, s), L.x * 0.6, -2, pose);
      const m = L.mesh;
      m.visible = s < hideFrom;
      m.position.set(pose.x, pose.y, pose.z);
      m.rotation.set(0, -pose.heading + L.turn + Math.sin(time * 0.6 + L.phase) * 0.06, 0);
      // the cloud billows: it swells and sinks, more while it surges
      const swell = 1 + Math.sin(time * 2.2 + L.phase) * 0.05 + surge * 0.18;
      m.scale.set(L.d ? L.w / 3 * swell : L.w * swell, L.h * swell, L.d ? L.w * L.d * swell : 1);
      m.translateX(L.x * 0.4);
    }
    // the body: from just behind the front back up the mountain
    path.pose(Math.max(first.s0, a.s - 8), 0, -3, pose);
    this.body.position.set(pose.x, pose.y, pose.z);
    this.body.rotation.set(-Math.atan(CFG.slope.grade), -pose.heading, 0, 'YXZ');
    this.body.scale.set(150, 9, 60);
  }
}
