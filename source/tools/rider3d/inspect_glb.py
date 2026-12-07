"""Print what is inside a GLB: nodes, skins, meshes, materials and images.

Usage: python3 tools/rider3d/inspect_glb.py <file.glb> [--images <dir>]
"""
import json
import struct
import sys


def read_glb(path):
    with open(path, 'rb') as f:
        data = f.read()
    magic, version, length = struct.unpack_from('<4sII', data, 0)
    assert magic == b'glTF', 'not a GLB'
    off, js, bin_chunk = 12, None, b''
    while off < length:
        clen, ctype = struct.unpack_from('<I4s', data, off)
        chunk = data[off + 8: off + 8 + clen]
        if ctype == b'JSON':
            js = json.loads(chunk)
        elif ctype == b'BIN\x00':
            bin_chunk = chunk
        off += 8 + clen
    return js, bin_chunk


def main():
    path = sys.argv[1]
    js, bin_chunk = read_glb(path)
    print('asset', js.get('asset'))
    print('scenes', js.get('scenes'))
    nodes = js.get('nodes', [])
    print('nodes', len(nodes))

    def show(i, depth=0):
        n = nodes[i]
        extra = []
        for k in ('mesh', 'skin'):
            if k in n:
                extra.append(f'{k}={n[k]}')
        for k in ('translation', 'rotation', 'scale'):
            if k in n:
                extra.append(f'{k[0]}={[round(v, 4) for v in n[k]]}')
        print('  ' * depth + f"[{i}] {n.get('name')} {' '.join(extra)}")
        for c in n.get('children', []):
            show(c, depth + 1)

    for s in js.get('scenes', []):
        for r in s['nodes']:
            show(r)
    acc = js.get('accessors', [])
    for mi, m in enumerate(js.get('meshes', [])):
        for p in m['primitives']:
            pos = acc[p['attributes']['POSITION']]
            idx = acc[p['indices']] if 'indices' in p else None
            print(f"mesh {mi} {m.get('name')} verts={pos['count']} tris={idx['count'] // 3 if idx else '?'} "
                  f"attrs={list(p['attributes'])} min={pos.get('min')} max={pos.get('max')} material={p.get('material')}")
    for si, s in enumerate(js.get('skins', [])):
        print(f"skin {si} joints={len(s['joints'])} skeleton={s.get('skeleton')}")
    for m in js.get('materials', []):
        print('material', json.dumps(m)[:400])
    views = js.get('bufferViews', [])
    out = sys.argv[sys.argv.index('--images') + 1] if '--images' in sys.argv else None
    for ii, im in enumerate(js.get('images', [])):
        v = views[im['bufferView']] if 'bufferView' in im else None
        size = v['byteLength'] if v else '?'
        print(f"image {ii} {im.get('name')} {im.get('mimeType')} bytes={size}")
        if out and v:
            ext = 'png' if 'png' in im.get('mimeType', '') else 'jpg'
            start = v.get('byteOffset', 0)
            with open(f'{out}/image{ii}.{ext}', 'wb') as f:
                f.write(bin_chunk[start:start + v['byteLength']])
    print('animations', [(a.get('name'), len(a['channels'])) for a in js.get('animations', [])])
    print('textures', js.get('textures'), 'samplers', js.get('samplers'))
    print('extensions', js.get('extensionsUsed'))


if __name__ == '__main__':
    main()
