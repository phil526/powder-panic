// The game's pictures and Blender models. Everything is inside the single-file page, as data: addresses, so it
// is read with fetchBytes (the Claude artifact page may not fetch data: addresses) or through an <img>.
//
// Blender models are turned into ONE geometry per object with the flat colours of their PP_MAT_* materials baked
// into vertex colours, so each draws in a single call with the game's own lighting (Rush Hour's method).

import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import kitUrl from '../../assets/models/pp_kit.glb?url';
import pemaUrl from '../../assets/models/pp_pema.glb?url';
// 0.4.0: the Everest route's props (crevasse ladders, fixed ropes, high camps, oxygen, cairns) and the drift rocks sit in
import everestUrl from '../../assets/models/pp_everest.glb?url';
// 0.6.0 (Philip 7 Dec: "Make all the assets 3D in Blender"): piste poles, gates, fences, the BASE CAMP banner,
// side slides, the avalanche's billows, slabs, snow chunks and the mountains all round (packed with gltfpack)
import worldUrl from '../../assets/models/pp_world.glb?url';
// the coin from RUSH HOUR (Philip 7 Dec: "can we not use the same asset we used in rush hour?"): its Blender
// pickup kit and the polished-gold matcap picture, both copied from that game
import rhPickupsUrl from '../../assets/models/rh_kit_pickups.glb?url';
// RUSH HOUR's coin body with a snowflake in place of its bicycle (tools/blender/make_coin.py)
import coinUrl from '../../assets/models/pp_coin.glb?url';
import goldMatcapUrl from '../../assets/textures/rh_matcap_gold.jpg?url';
import panoramaUrl from '../../assets/art/pp_art_panorama.jpg?url';
import tilesUrl from '../../assets/art/pp_art_tiles.jpg?url';
import avalancheUrl from '../../assets/art/pp_art_avalanche.webp?url';
// 0.5.0: Pema as a rigged 3D model (tools/rider3d/README.md), her colour texture beside it as a JPEG (the page's
// content policy blocks textures inside a GLB). Optional: the eleven-part stand-in is used if these are missing.
const pemaModelFiles = import.meta.glob('../../assets/models/pp_character_pema.{glb,jpg}', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
const pemaModelUrl = Object.entries(pemaModelFiles).find(([k]) => k.endsWith('.glb'))?.[1];
const pemaTextureUrl = Object.entries(pemaModelFiles).find(([k]) => k.endsWith('.jpg'))?.[1];

/** The bytes of a bundled file. Inlined files are decoded by hand because the single-file page may not fetch `data:` addresses. */
export async function fetchBytes(url: string): Promise<ArrayBuffer> {
  if (url.startsWith('data:')) {
    const bin = atob(url.slice(url.indexOf(',') + 1));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes.buffer;
  }
  const res = await fetch(url);
  if (!res.ok) throw new Error(`asset ${url}: ${res.status}`);
  return res.arrayBuffer();
}

export function loadImage(url: string): Promise<HTMLImageElement | null> {
  return new Promise(resolve => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

export interface Art {
  panorama: HTMLImageElement | null;
  tiles: HTMLImageElement | null;
  avalanche: HTMLImageElement | null;
}

const bakeColour = new THREE.Color();
/** What the coin's Blender materials become under the polished-gold matcap (as in RUSH HOUR). */
const COIN_TINTS: Record<string, number> = { LDN_MAT_CoinGold: 0xffe2a0, LDN_MAT_CoinGoldDeep: 0xf2b45a, LDN_MAT_CoinGoldPale: 0xfff3c4 };

/** One object of a GLB baked to vertex colours, each material swapped for its tint. */
function bakeTinted(gltf: GLTF, name: string, tints: Record<string, number>): THREE.BufferGeometry | null {
  const root = gltf.scene.getObjectByName(name);
  if (!root) return null;
  gltf.scene.updateWorldMatrix(true, true);
  const inverse = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const pos: number[] = [], nor: number[] = [], col: number[] = [], idx: number[] = [];
  const v = new THREE.Vector3(), n3 = new THREE.Matrix3(), m4 = new THREE.Matrix4();
  root.traverse(o => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const g = mesh.geometry, p = g.getAttribute('position'), n = g.getAttribute('normal');
    if (!p || !n) return;
    const m = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as THREE.MeshStandardMaterial;
    const t = tints[m.name];
    if (t !== undefined) bakeColour.set(t); else bakeColour.copy(m.color);
    m4.multiplyMatrices(inverse, mesh.matrixWorld);
    n3.getNormalMatrix(m4);
    const base = pos.length / 3;
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(m4); pos.push(v.x, v.y, v.z);
      v.fromBufferAttribute(n, i).applyMatrix3(n3).normalize(); nor.push(v.x, v.y, v.z);
      col.push(bakeColour.r, bakeColour.g, bakeColour.b);
    }
    const index = g.getIndex();
    if (index) for (let i = 0; i < index.count; i++) idx.push(base + index.getX(i));
    else for (let i = 0; i < p.count; i++) idx.push(base + i);
  });
  if (!pos.length) return null;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geometry.setIndex(idx);
  geometry.computeBoundingSphere();
  return geometry;
}
const bakeMatrix = new THREE.Matrix4();

/** Every object of a GLB, baked to vertex colours, keyed by object name. The geometry's origin is the object's. */
function bakeAll(gltf: GLTF): Map<string, THREE.BufferGeometry> {
  const out = new Map<string, THREE.BufferGeometry>();
  gltf.scene.updateWorldMatrix(true, true);
  for (const root of gltf.scene.children) {
    const inverse = new THREE.Matrix4().makeTranslation(-root.position.x, -root.position.y, -root.position.z);
    const pos: number[] = [], nor: number[] = [], col: number[] = [], idx: number[] = [];
    const v = new THREE.Vector3(), n3 = new THREE.Matrix3();
    root.traverse(o => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const g = mesh.geometry, p = g.getAttribute('position'), n = g.getAttribute('normal');
      if (!p || !n) return;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      bakeColour.copy((mats[0] as THREE.MeshStandardMaterial).color);
      bakeMatrix.multiplyMatrices(inverse, mesh.matrixWorld);
      n3.getNormalMatrix(bakeMatrix);
      const base = pos.length / 3;
      for (let i = 0; i < p.count; i++) {
        v.fromBufferAttribute(p, i).applyMatrix4(bakeMatrix); pos.push(v.x, v.y, v.z);
        v.fromBufferAttribute(n, i).applyMatrix3(n3).normalize(); nor.push(v.x, v.y, v.z);
        col.push(bakeColour.r, bakeColour.g, bakeColour.b);
      }
      const index = g.getIndex();
      if (index) for (let i = 0; i < index.count; i++) idx.push(base + index.getX(i));
      else for (let i = 0; i < p.count; i++) idx.push(base + i);
    });
    if (!pos.length) continue;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geometry.setIndex(idx);
    geometry.computeBoundingSphere();
    geometry.computeBoundingBox();
    out.set(root.name, geometry);
  }
  return out;
}

export class Assets {
  /** Baked geometries by Blender object name (PP_Obstacle_Log, PP_Pema_Torso, ...). */
  readonly parts = new Map<string, THREE.BufferGeometry>();
  /** Where each of Pema's parts sits (its joint), in her own space. */
  readonly joints = new Map<string, THREE.Vector3>();
  art: Art = { panorama: null, tiles: null, avalanche: null };
  readonly errors: string[] = [];
  /** RUSH HOUR's Blender coin and its polished-gold matcap (null if either failed to load). */
  coin: { geometry: THREE.BufferGeometry; matcap: THREE.Texture } | null = null;
  /** Pema's rigged model and its texture (null if missing or failed to load: the stand-in is used). */
  pemaModel: { scene: THREE.Object3D; texture: THREE.Texture | null } | null = null;

  async load(): Promise<void> {
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    const parse = (url: string) => fetchBytes(url).then(buf => new Promise<GLTF>((resolve, reject) => loader.parse(buf, '', resolve, reject)));
    const [kit, pema, panorama, tiles, avalanche, pickups, gold, everest, world, snowCoin] = await Promise.all([
      parse(kitUrl).catch(e => { this.errors.push('kit: ' + e); return null; }),
      parse(pemaUrl).catch(e => { this.errors.push('pema: ' + e); return null; }),
      loadImage(panoramaUrl), loadImage(tilesUrl), loadImage(avalancheUrl),
      parse(rhPickupsUrl).catch(e => { this.errors.push('coin: ' + e); return null; }),
      loadImage(goldMatcapUrl),
      parse(everestUrl).catch(e => { this.errors.push('everest: ' + e); return null; }),
      parse(worldUrl).catch(e => { this.errors.push('world: ' + e); return null; }),
      parse(coinUrl).catch(e => { this.errors.push('snow coin: ' + e); return null; }),
    ]);
    if (pemaModelUrl) {
      const [g, img] = await Promise.all([
        parse(pemaModelUrl).catch(e => { this.errors.push('pema model: ' + e); return null; }),
        pemaTextureUrl ? loadImage(pemaTextureUrl) : Promise.resolve(null),
      ]);
      if (g) {
        let texture: THREE.Texture | null = null;
        if (img) {
          texture = new THREE.Texture(img);
          texture.flipY = false;                 // glTF texture coordinates start at the top
          texture.colorSpace = THREE.SRGBColorSpace;
          texture.anisotropy = 4;
          texture.needsUpdate = true;
        }
        this.pemaModel = { scene: g.scene, texture };
      }
    }
    const coinGeo = (snowCoin && bakeTinted(snowCoin, 'LDN_Pickup_Coin', COIN_TINTS)) || (pickups ? bakeTinted(pickups, 'LDN_Pickup_Coin', COIN_TINTS) : null);
    if (coinGeo && gold) {
      const matcap = new THREE.Texture(gold);
      matcap.colorSpace = THREE.SRGBColorSpace; matcap.needsUpdate = true;
      this.coin = { geometry: coinGeo, matcap };
    }
    this.art = { panorama, tiles, avalanche };
    // the power-up tokens are RUSH HOUR's Blender pickups too, in 3D (their pictures stay for the HUD)
    if (pickups) for (const [name, geo] of bakeAll(pickups)) if (name !== 'LDN_Pickup_Coin') this.parts.set(name, geo);
    for (const g of [kit, pema, everest, world]) {
      if (!g) continue;
      for (const [name, geo] of bakeAll(g)) this.parts.set(name, geo);
      for (const child of g.scene.children) this.joints.set(child.name, child.position.clone());
    }
  }

  part(name: string): THREE.BufferGeometry | null { return this.parts.get(name) ?? null; }
}
