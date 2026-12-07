"""Make a prepared character GLB (see prep_glb.py) about half the size, with no visible change.

Generated models store every number as a 32-bit float: 52 bytes for each corner of the mesh. The game is one
HTML file with a size limit, so this script rewrites the mesh with smaller numbers (glTF's standard
KHR_mesh_quantization, which Three.js reads as it is):

  positions   16-bit whole numbers (steps of about 0.03 mm on a person)
  normals     8-bit
  texture     16-bit
  skin        8-bit weights that still add up to exactly 1

The scale and offset that turn the whole-number positions back into the model's own units are folded into the
skeleton's inverse bind matrices, because a skinned mesh ignores its own node's transform.

Usage: python3 tools/rider3d/pack_glb.py <file.glb> [out.glb]     (rewrites the file in place by default)
"""
import json
import struct
import sys

import numpy as np

from inspect_glb import read_glb

DT = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
N = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}


def read(js, blob, i):
    a = js['accessors'][i]
    v = js['bufferViews'][a['bufferView']]
    dt, n = np.dtype(DT[a['componentType']]), N[a['type']]
    start = v.get('byteOffset', 0) + a.get('byteOffset', 0)
    stride = v.get('byteStride') or dt.itemsize * n
    out = np.zeros((a['count'], n), dt)
    for k in range(a['count']):
        out[k] = np.frombuffer(blob, dt, n, start + k * stride)
    return out


def main():
    src = sys.argv[1]
    dst = sys.argv[2] if len(sys.argv) > 2 else src
    js, blob = read_glb(src)
    if 'KHR_mesh_quantization' in js.get('extensionsUsed', []):
        raise SystemExit('already packed')
    prims = [p for m in js['meshes'] for p in m['primitives']]
    if len(prims) != 1 or len(js.get('skins', [])) != 1:
        raise SystemExit('expected one skinned mesh')
    p = prims[0]
    at = p['attributes']
    pos, nor, uv = read(js, blob, at['POSITION']), read(js, blob, at['NORMAL']), read(js, blob, at['TEXCOORD_0'])
    joints, weights = read(js, blob, at['JOINTS_0']), read(js, blob, at['WEIGHTS_0']).astype(np.float64)
    index = read(js, blob, p['indices'])
    ibm = read(js, blob, js['skins'][0]['inverseBindMatrices']).astype(np.float64)
    count = len(pos)
    assert joints.max() < 256 and index.max() < 65536

    # positions: whole numbers about the middle of the box
    lo, hi = pos.min(axis=0).astype(np.float64), pos.max(axis=0).astype(np.float64)
    centre = (lo + hi) / 2
    step = float((hi - lo).max() / 2 / 32767)
    qpos = np.round((pos - centre) / step).astype(np.int16)
    # undo it in the inverse bind matrices: IBM' = IBM x (move by centre) x (scale by step)
    undo = np.diag([step, step, step, 1.0])
    undo[:3, 3] = centre
    new_ibm = np.zeros((len(ibm), 16), np.float32)
    for k, m in enumerate(ibm):
        new_ibm[k] = (m.reshape(4, 4).T @ undo).T.reshape(16)     # glTF matrices are stored column by column

    length = np.linalg.norm(nor, axis=1, keepdims=True)
    qnor = np.round(nor / np.where(length > 0, length, 1) * 127).astype(np.int8)
    packed_uv = uv.min() >= 0 and uv.max() <= 1
    quv = np.round(uv * 65535).astype(np.uint16) if packed_uv else uv.astype(np.float32)

    # weights: 8 bits each, the rounding error given to the largest so that each corner still adds up to 255
    w = weights / weights.sum(axis=1, keepdims=True)
    qw = np.floor(w * 255).astype(np.int32)
    short = 255 - qw.sum(axis=1)
    qw[np.arange(count), w.argmax(axis=1)] += short
    assert qw.min() >= 0 and qw.max() <= 255 and (qw.sum(axis=1) == 255).all()
    qw = qw.astype(np.uint8)

    out, views, accessors = bytearray(), [], []

    def add(data, ctype, kind, normalized=False, target=None, stride=None, extra=None):
        while len(out) % 4:
            out.append(0)
        raw = data
        if stride and stride != data.dtype.itemsize * data.shape[1]:
            padded = np.zeros((len(data), stride), np.uint8)
            padded[:, :data.dtype.itemsize * data.shape[1]] = data.view(np.uint8).reshape(len(data), -1)
            raw = padded
        view = {'buffer': 0, 'byteOffset': len(out), 'byteLength': raw.nbytes}
        if stride:
            view['byteStride'] = stride
        if target:
            view['target'] = target
        out.extend(raw.tobytes())
        views.append(view)
        acc = {'bufferView': len(views) - 1, 'componentType': ctype, 'count': len(data), 'type': kind}
        if normalized:
            acc['normalized'] = True
        if extra:
            acc.update(extra)
        accessors.append(acc)
        return len(accessors) - 1

    p['attributes'] = {
        'POSITION': add(qpos, 5122, 'VEC3', target=34962, stride=8, extra={'min': qpos.min(axis=0).tolist(), 'max': qpos.max(axis=0).tolist()}),
        'NORMAL': add(qnor, 5120, 'VEC3', normalized=True, target=34962, stride=4),
        'TEXCOORD_0': add(quv, 5123, 'VEC2', normalized=True, target=34962, stride=4) if packed_uv else add(quv, 5126, 'VEC2', target=34962, stride=8),
        'JOINTS_0': add(joints.astype(np.uint8), 5121, 'VEC4', target=34962, stride=4),
        'WEIGHTS_0': add(qw, 5121, 'VEC4', normalized=True, target=34962, stride=4),
    }
    p['indices'] = add(index.astype(np.uint16), 5123, 'SCALAR', target=34963)
    js['skins'][0]['inverseBindMatrices'] = add(new_ibm, 5126, 'MAT4')
    while len(out) % 4:
        out.append(0)
    js['accessors'], js['bufferViews'] = accessors, views
    js['buffers'] = [{'byteLength': len(out)}]
    js['extensionsUsed'] = sorted(set(js.get('extensionsUsed', [])) | {'KHR_mesh_quantization'})
    js['extensionsRequired'] = sorted(set(js.get('extensionsRequired', [])) | {'KHR_mesh_quantization'})

    text = json.dumps(js, separators=(',', ':')).encode()
    while len(text) % 4:
        text += b' '
    total = 12 + 8 + len(text) + 8 + len(out)
    with open(dst, 'wb') as f:
        f.write(struct.pack('<4sII', b'glTF', 2, total))
        f.write(struct.pack('<I4s', len(text), b'JSON'))
        f.write(text)
        f.write(struct.pack('<I4s', len(out), b'BIN\x00'))
        f.write(out)
    print(f'{dst}: {len(blob)} -> {total} bytes, {count} corners, {len(index) // 3} triangles, step {step:.5f}, texture coordinates {"16-bit" if packed_uv else "kept as floats"}')


if __name__ == '__main__':
    main()
