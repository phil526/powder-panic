// Scene set-up: WebGL renderer, bright high-altitude light, the painted mountain panorama all the way round,
// shared materials and quality levels.

import * as THREE from 'three';
import { CFG } from '../core/config';
import type { Quality } from '../core/types';
import type { Art } from './assets';
import { atmos } from './Atmos';
import { PostFX } from './PostFX';

/** Mist at the foot of the panorama; the far slope fades into it. */
export const FOG_COLOUR = 0xdbe5fe;
const SKY_TOP = 0x0a6cdc;
/** How far up the panorama (0 = its foot) the mist meets the mountains. */
export const MIST_V = 0.2;
/** The Blender mountain ring (0.6.0): its radius in metres, and how much taller than the model it is drawn. */
const RANGE_R = 1650, RANGE_TALL = 1.5;
/** How far below eye level the mist line is, as a slope (0.14 is about 8 degrees down). */
export const HORIZON_DROP = 0.14;
// the sun: high, behind the camera and to the left, so the faces the player sees are lit and shadows fall ahead
// 0.7.0: lower again, a golden late-afternoon sun with long shadows across the run
export const SUN_DIR = new THREE.Vector3(-0.62, 0.34, 0.5).normalize();

/** The snow surfaces painted on art sheet 5, in the order they sit in pp_art_tiles.jpg. */
export type Surface = 'powder' | 'groomed' | 'ice' | 'rock';
export const SURFACES: Surface[] = ['powder', 'groomed', 'ice', 'rock'];

export interface Materials {
  snow: Record<Surface, THREE.MeshLambertMaterial>;
  /** Blender props and scenery (vertex colours). */
  prop: THREE.MeshLambertMaterial;
  /** Pema (vertex colours, a little shine). */
  rider: THREE.MeshStandardMaterial;
  blob: THREE.MeshBasicMaterial;
}

/** 0.6.0: a plain sky for behind the Blender mountains: deep blue overhead, paler down to the mist (same layout as the panorama). */
function skyTexture(): THREE.Texture {
  const W = 64, H = 1024, horizon = Math.round(H * (1 - MIST_V));
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d')!;
  const sky = g.createLinearGradient(0, 0, 0, horizon);
  sky.addColorStop(0, '#0a4fb0'); sky.addColorStop(0.5, '#1f7ae6'); sky.addColorStop(0.8, '#8fbcf4'); sky.addColorStop(0.93, '#f3dcc4'); sky.addColorStop(1, '#dbe5fe');
  g.fillStyle = sky; g.fillRect(0, 0, W, horizon);
  g.fillStyle = '#dbe5fe'; g.fillRect(0, horizon, W, H - horizon);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** A soft round shadow, drawn once. */
function softShadow(): THREE.Texture {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const grd = g.createRadialGradient(32, 32, 2, 32, 32, 31);
  grd.addColorStop(0, 'rgba(40,60,110,0.55)'); grd.addColorStop(1, 'rgba(40,60,110,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** One of the four painted snow tiles as its own repeating texture (code-drawn speckled snow if the art is missing). */
function tileTexture(img: HTMLImageElement | null, i: number): THREE.Texture {
  const c = document.createElement('canvas'); c.width = c.height = 512;
  const g = c.getContext('2d')!;
  if (img) g.drawImage(img, i * 512, 0, 512, 512, 0, 0, 512, 512);
  else {
    g.fillStyle = ['#eef4ff', '#e4edfb', '#bfe4ff', '#8c8a96'][i]; g.fillRect(0, 0, 512, 512);
    for (let k = 0; k < 900; k++) { g.fillStyle = `rgba(120,150,200,${Math.random() * 0.12})`; g.fillRect(Math.random() * 512, Math.random() * 512, 3, 3); }
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/**
 * The mountains all the way round: the panorama twice over the circle, its foot melting into the mist colour and
 * its top into the deep blue of the sky above.
 */
function panoramaTexture(img: HTMLImageElement | null): THREE.Texture {
  const W = 2048, H = 1024, top = 240, band = 683;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d')!;
  const sky = g.createLinearGradient(0, 0, 0, top + 20);
  sky.addColorStop(0, '#0a4fb0'); sky.addColorStop(1, '#0069dc');
  g.fillStyle = sky; g.fillRect(0, 0, W, top + 20);
  if (img) g.drawImage(img, 0, top, W, band);
  else { g.fillStyle = '#8fb4f0'; g.fillRect(0, top, W, band); }
  const mist = g.createLinearGradient(0, top + band - 90, 0, H);
  mist.addColorStop(0, 'rgba(219,229,254,0)'); mist.addColorStop(0.45, 'rgba(219,229,254,1)');
  g.fillStyle = mist; g.fillRect(0, top + band - 90, W, H - top - band + 90);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.repeat.x = 2;
  return t;
}

export class Renderer {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(60, 9 / 16, 0.3, 2600);
  materials!: Materials;
  readonly sun: THREE.DirectionalLight;
  private hemi: THREE.HemisphereLight;
  private sky: THREE.Mesh | null = null;
  private range: THREE.Mesh | null = null;
  private skyClouds: THREE.Mesh[] = [];
  quality: Quality = 'medium';
  /** Edge blur (0.7.0). */
  readonly post: PostFX;
  maxPixelRatio = 1.5;
  pixelRatio = 1;
  /** The most lines of picture to draw (a console on a 4K television draws 1080). */
  maxLines = Infinity;
  private get ratioCap(): number { return Math.min(this.maxPixelRatio, this.maxLines / Math.max(1, window.innerHeight)); }

  constructor(readonly canvas: HTMLCanvasElement) {
    const mobile = matchMedia('(pointer: coarse)').matches;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: !mobile || devicePixelRatio < 2, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.scene.fog = new THREE.Fog(FOG_COLOUR, CFG.fog.near, CFG.fog.far);
    this.scene.background = new THREE.Color(SKY_TOP);

    // ---- light: hard bright sun and a cool blue sky fill, as on the art sheets
    // 0.7.0: a warm low sun against a cool sky fill, so the lit snow glows gold and the shadows go blue
    this.hemi = new THREE.HemisphereLight(0xcfe2ff, 0x8a9fd6, 1.35);
    this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xffcf94, 2.8);
    this.sun.shadow.mapSize.set(1024, 1024);
    const sc = this.sun.shadow.camera;
    sc.left = -24; sc.right = 24; sc.top = 34; sc.bottom = -18; sc.near = 5; sc.far = 180;
    this.sun.shadow.bias = -0.0008; this.sun.shadow.normalBias = 0.05;
    this.scene.add(this.sun, this.sun.target);

    this.post = new PostFX(this.renderer);
    this.setQuality(mobile ? 'medium' : 'high');
  }

  /** Make the materials and the sky from the painted art (call once, after it has loaded). */
  build(art: Art): void {
    const snow = {} as Record<Surface, THREE.MeshLambertMaterial>;
    SURFACES.forEach((s, i) => { snow[s] = atmos(new THREE.MeshLambertMaterial({ map: tileTexture(art.tiles, i), vertexColors: true }), s === 'rock' ? 'plain' : 'snow'); });
    this.materials = {
      snow,
      prop: atmos(new THREE.MeshLambertMaterial({ vertexColors: true }), 'decor'),
      rider: atmos(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0 }), 'plain'),
      blob: new THREE.MeshBasicMaterial({ map: softShadow(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }),
    };
    // the panorama on the inside of an open cylinder that travels with the camera
    const R = 1900, H = R * Math.PI * 2 / 2 / 2;     // twice round, the canvas 2:1
    const geo = new THREE.CylinderGeometry(R, R, H, 64, 1, true);
    this.sky = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: panoramaTexture(art.panorama), side: THREE.BackSide, fog: false, depthWrite: false }));
    this.sky.renderOrder = -10;
    this.sky.frustumCulled = false;
    this.scene.add(this.sky);
  }

  setQuality(q: Quality): void {
    this.quality = q;
    this.maxPixelRatio = q === 'low' ? 1 : q === 'medium' ? 1.5 : 2;
    this.pixelRatio = Math.min(devicePixelRatio || 1, this.ratioCap);
    this.renderer.setPixelRatio(this.pixelRatio);
    const shadows = q === 'high';
    if (this.renderer.shadowMap.enabled !== shadows) {
      this.renderer.shadowMap.enabled = shadows;
      this.sun.castShadow = shadows;
      this.scene.traverse(o => { const m = (o as THREE.Mesh).material as THREE.Material | undefined; if (m) m.needsUpdate = true; });
    }
  }

  /** Lower or raise the render resolution (used by the performance manager). */
  setPixelRatio(r: number): void {
    r = Math.max(Math.min(0.6, this.ratioCap), Math.min(this.ratioCap, r));
    if (Math.abs(r - this.pixelRatio) < 0.01) return;
    this.pixelRatio = r;
    this.renderer.setPixelRatio(r);
  }

  resize(w: number, h: number): void {
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  /**
   * 0.6.0 (Philip 7 Dec: "Make all the assets 3D in Blender"): the Himalaya all round as a Blender ring of peaks
   * instead of the painted panorama, with Blender clouds in a plain painted sky. Called once the models have loaded;
   * without them the painted panorama stays.
   */
  setRange(range: THREE.BufferGeometry | null, clouds: (THREE.BufferGeometry | null)[]): void {
    if (!range || !this.sky) return;
    // haze: the foot of the range melts into the mist, and everything is a little paler with distance
    const geo = range.clone(), pos = geo.getAttribute('position'), col = geo.getAttribute('color') as THREE.BufferAttribute;
    const mist = new THREE.Color(FOG_COLOUR), c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      const haze = 0.08 + 0.8 * Math.max(0, 1 - y / 0.06) ** 2;
      c.setRGB(col.getX(i), col.getY(i), col.getZ(i)).lerp(mist, Math.min(0.95, haze));
      col.setXYZ(i, c.r, c.g, c.b);
    }
    this.range = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true, fog: false, emissive: 0x7a8cb8, emissiveIntensity: 0.5 }));
    this.range.scale.set(RANGE_R, RANGE_R * RANGE_TALL, RANGE_R);
    this.range.frustumCulled = false;
    this.range.renderOrder = -9;
    this.scene.add(this.range);
    (this.sky.material as THREE.MeshBasicMaterial).map = skyTexture();
    (this.sky.material as THREE.MeshBasicMaterial).needsUpdate = true;
    // big fair-weather clouds drifting round the peaks
    const cmat = new THREE.MeshLambertMaterial({ vertexColors: true, fog: false, emissive: 0x8090b8, emissiveIntensity: 0.6 });
    const ok = clouds.filter((g): g is THREE.BufferGeometry => !!g);
    if (ok.length) for (let i = 0; i < 6; i++) {
      const m = new THREE.Mesh(ok[i % ok.length], cmat);
      const a = i / 6 * Math.PI * 2 + (i % 3) * 0.3, w = 260 + (i * 97) % 180;
      m.userData = { a, h: 0.3 + ((i * 53) % 10) / 40 };
      m.scale.set(w, w * 0.42, w * 0.5);
      m.rotation.y = -a + Math.PI / 2;
      m.renderOrder = -8;
      this.skyClouds.push(m);
      this.scene.add(m);
    }
  }

  /** Per-frame upkeep for things that follow the camera or the rider. `horizon` is the height the mist sits at. */
  update(focus: THREE.Vector3): void {
    const cam = this.camera.position;
    if (this.sky) {
      const g = (this.sky.geometry as THREE.CylinderGeometry).parameters;
      // the mist at the foot of the mountains sits a little below eye level, where the far slope fades out
      const horizon = cam.y - g.radiusTop * HORIZON_DROP;
      this.sky.position.set(cam.x, horizon + g.height * (0.5 - MIST_V), cam.z);
    }
    if (this.range) this.range.position.set(cam.x, cam.y - RANGE_R * HORIZON_DROP * 1.05, cam.z);
    for (const m of this.skyClouds) {
      const a = m.userData.a as number, R = RANGE_R * 1.08;
      m.position.set(cam.x + Math.cos(a) * R, cam.y + R * (m.userData.h as number), cam.z + Math.sin(a) * R);
    }
    this.sun.target.position.copy(focus);
    this.sun.position.copy(focus).addScaledVector(SUN_DIR, 100);
  }

  render(): void { this.post.render(this.scene, this.camera); }
}
