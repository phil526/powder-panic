"""Prepare a generated character GLB for the game.

The game runs as a single HTML file under a strict content policy, where the
GLTF loader's own way of reading embedded textures is blocked. So this script
splits the model in two:

  <out>.glb   geometry, skin and skeleton only (no images)
  <out>.jpg   the base colour texture, resized

and the game puts them back together (see src/render/RiderModel.ts).

Usage: python3 tools/rider3d/prep_glb.py <in.glb> <out stem> [texture size=1024] [jpeg quality=86] [--texture painted.png]
"""
import io
import json
import struct
import sys

from PIL import Image

from inspect_glb import read_glb


def main():
    src, stem = sys.argv[1], sys.argv[2]
    size = int(sys.argv[3]) if len(sys.argv) > 3 else 1024
    quality = int(sys.argv[4]) if len(sys.argv) > 4 else 86
    js, blob = read_glb(src)
    views = js.get('bufferViews', [])

    # which image is the base colour of the first material that has one
    base = None
    for m in js.get('materials', []):
        tex = m.get('pbrMetallicRoughness', {}).get('baseColorTexture')
        if tex is not None:
            base = js['textures'][tex['index']]['source']
            break
    if base is None:
        raise SystemExit('no base colour texture found')
    v = views[js['images'][base]['bufferView']]
    start = v.get('byteOffset', 0)
    im = Image.open(io.BytesIO(blob[start:start + v['byteLength']])).convert('RGB')
    print('texture', im.size, js['images'][base].get('mimeType'), v['byteLength'], 'bytes')
    if '--texture' in sys.argv:                     # a repainted texture (see paint.py) replaces the generated one
        im = Image.open(sys.argv[sys.argv.index('--texture') + 1]).convert('RGB')
    if max(im.size) > size:
        im = im.resize((size, size), Image.LANCZOS)
    im.save(stem + '.jpg', quality=quality, optimize=True)

    # drop every image, texture and sampler, and the texture references
    image_views = {i['bufferView'] for i in js.get('images', []) if 'bufferView' in i}
    for key in ('images', 'textures', 'samplers'):
        js.pop(key, None)
    for m in js.get('materials', []):
        pbr = m.get('pbrMetallicRoughness', {})
        for k in ('baseColorTexture', 'metallicRoughnessTexture'):
            pbr.pop(k, None)
        for k in ('normalTexture', 'occlusionTexture', 'emissiveTexture'):
            m.pop(k, None)

    # the game poses the skeleton itself and uses unlit-style shading: drop the clip and the tangents
    js.pop('animations', None)
    for m in js.get('meshes', []):
        for p in m['primitives']:
            p['attributes'].pop('TANGENT', None)
    used = set()
    for m in js.get('meshes', []):
        for p in m['primitives']:
            used.update(p['attributes'].values())
            if 'indices' in p:
                used.add(p['indices'])
    for s in js.get('skins', []):
        if 'inverseBindMatrices' in s:
            used.add(s['inverseBindMatrices'])
    amap, accessors = {}, []
    for i, a in enumerate(js.get('accessors', [])):
        if i in used:
            amap[i] = len(accessors)
            accessors.append(a)
    js['accessors'] = accessors
    for m in js.get('meshes', []):
        for p in m['primitives']:
            p['attributes'] = {k: amap[v] for k, v in p['attributes'].items()}
            if 'indices' in p:
                p['indices'] = amap[p['indices']]
    for s in js.get('skins', []):
        if 'inverseBindMatrices' in s:
            s['inverseBindMatrices'] = amap[s['inverseBindMatrices']]
    kept_views = {a['bufferView'] for a in accessors if 'bufferView' in a}

    # repack the binary chunk without the image data and anything else no longer used
    out, remap, new_views = bytearray(), {}, []
    for i, v in enumerate(views):
        if i in image_views or i not in kept_views:
            continue
        while len(out) % 4:
            out.append(0)
        s = v.get('byteOffset', 0)
        nv = dict(v)
        nv['byteOffset'] = len(out)
        out += blob[s:s + v['byteLength']]
        remap[i] = len(new_views)
        new_views.append(nv)
    while len(out) % 4:
        out.append(0)
    js['bufferViews'] = new_views
    for a in js.get('accessors', []):
        if 'bufferView' in a:
            a['bufferView'] = remap[a['bufferView']]
        if 'sparse' in a:
            a['sparse']['indices']['bufferView'] = remap[a['sparse']['indices']['bufferView']]
            a['sparse']['values']['bufferView'] = remap[a['sparse']['values']['bufferView']]
    js['buffers'] = [{'byteLength': len(out)}]

    text = json.dumps(js, separators=(',', ':')).encode()
    while len(text) % 4:
        text += b' '
    total = 12 + 8 + len(text) + 8 + len(out)
    with open(stem + '.glb', 'wb') as f:
        f.write(struct.pack('<4sII', b'glTF', 2, total))
        f.write(struct.pack('<I4s', len(text), b'JSON'))
        f.write(text)
        f.write(struct.pack('<I4s', len(out), b'BIN\x00'))
        f.write(out)
    print('wrote', stem + '.glb', total, 'bytes and', stem + '.jpg')


if __name__ == '__main__':
    main()
