// The game's pictures and Blender models. Everything is inside the single-file page, as data: addresses, so it
// is read with fetchBytes (the Claude artifact page may not fetch data: addresses) or through an <img>.
//
// Blender models are turned into ONE geometry per object with the flat colours of their PP_MAT_* materials baked
// into vertex colours, so each draws in a single call with the game's own lighting (Rush Hour's method).

import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import kitUrl from '../../assets/models/pp_kit.glb?url';
import pemaUrl from '../../assets/models/pp_pema.glb?url';
import panoramaUrl from '../../assets/art/pp_art_panorama.jpg?url';
import tilesUrl from '../../assets/art/pp_art_tiles.jpg?url';
import avalancheUrl from '../../assets/art/pp_art_avalanche.webp?url';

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

  async load(): Promise<void> {
    const loader = new GLTFLoader();
    const parse = (url: string) => fetchBytes(url).then(buf => new Promise<GLTF>((resolve, reject) => loader.parse(buf, '', resolve, reject)));
    const [kit, pema, panorama, tiles, avalanche] = await Promise.all([
      parse(kitUrl).catch(e => { this.errors.push('kit: ' + e); return null; }),
      parse(pemaUrl).catch(e => { this.errors.push('pema: ' + e); return null; }),
      loadImage(panoramaUrl), loadImage(tilesUrl), loadImage(avalancheUrl),
    ]);
    this.art = { panorama, tiles, avalanche };
    for (const g of [kit, pema]) {
      if (!g) continue;
      for (const [name, geo] of bakeAll(g)) this.parts.set(name, geo);
      for (const child of g.scene.children) this.joints.set(child.name, child.position.clone());
    }
  }

  part(name: string): THREE.BufferGeometry | null { return this.parts.get(name) ?? null; }
}
