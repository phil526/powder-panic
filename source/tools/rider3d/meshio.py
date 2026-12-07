"""Small helpers shared by the rider tools: read mesh data from a GLB, and
rasterise triangles with numpy (no 3D package needed)."""
import numpy as np

from inspect_glb import read_glb

CT = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
NC = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}


def accessor(js, blob, i):
    a = js['accessors'][i]
    v = js['bufferViews'][a['bufferView']]
    dt = np.dtype(CT[a['componentType']])
    n = NC[a['type']]
    start = v.get('byteOffset', 0) + a.get('byteOffset', 0)
    stride = v.get('byteStride', 0)
    if stride and stride != dt.itemsize * n:
        raw = np.frombuffer(blob, dtype=np.uint8, count=stride * a['count'], offset=start).reshape(a['count'], stride)
        arr = raw[:, :dt.itemsize * n].copy().view(dt).reshape(a['count'], n)
    else:
        arr = np.frombuffer(blob, dtype=dt, count=a['count'] * n, offset=start).reshape(a['count'], n)
    if a.get('normalized'):
        arr = arr.astype(np.float32) / np.iinfo(dt).max
    return arr


def load_mesh(path):
    """Returns positions, normals, uvs (v flipped to image rows), triangles, and the raw glb parts."""
    js, blob = read_glb(path)
    prim = js['meshes'][0]['primitives'][0]
    pos = accessor(js, blob, prim['attributes']['POSITION']).astype(np.float64)
    nrm = accessor(js, blob, prim['attributes']['NORMAL']).astype(np.float64)
    uv = accessor(js, blob, prim['attributes']['TEXCOORD_0']).astype(np.float64)
    tri = accessor(js, blob, prim['indices']).astype(np.int64).reshape(-1, 3)
    return pos, nrm, uv, tri, js, blob


def raster(tri_xy, tri_attr, width, height, depth=None):
    """Rasterise triangles given 2D pixel coordinates (T,3,2) and per-corner attributes (T,3,K).

    With `depth` (T,3) the nearest (largest depth) fragment wins; otherwise the last one does.
    Returns attr image (H,W,K), coverage mask (H,W) and the depth image.
    """
    k = tri_attr.shape[2]
    out = np.zeros((height, width, k))
    mask = np.zeros((height, width), dtype=bool)
    zbuf = np.full((height, width), -np.inf)
    for t in range(tri_xy.shape[0]):
        (x0, y0), (x1, y1), (x2, y2) = tri_xy[t]
        minx, maxx = int(max(0, np.floor(min(x0, x1, x2)))), int(min(width - 1, np.ceil(max(x0, x1, x2))))
        miny, maxy = int(max(0, np.floor(min(y0, y1, y2)))), int(min(height - 1, np.ceil(max(y0, y1, y2))))
        if maxx < minx or maxy < miny:
            continue
        den = (y1 - y2) * (x0 - x2) + (x2 - x1) * (y0 - y2)
        if abs(den) < 1e-12:
            continue
        xs = np.arange(minx, maxx + 1) + 0.5
        ys = np.arange(miny, maxy + 1) + 0.5
        gx, gy = np.meshgrid(xs, ys)
        w0 = ((y1 - y2) * (gx - x2) + (x2 - x1) * (gy - y2)) / den
        w1 = ((y2 - y0) * (gx - x2) + (x0 - x2) * (gy - y2)) / den
        w2 = 1 - w0 - w1
        eps = -1e-4
        inside = (w0 >= eps) & (w1 >= eps) & (w2 >= eps)
        if not inside.any():
            continue
        if depth is not None:
            z = w0 * depth[t, 0] + w1 * depth[t, 1] + w2 * depth[t, 2]
            sub = zbuf[miny:maxy + 1, minx:maxx + 1]
            inside &= z > sub
            if not inside.any():
                continue
            sub[inside] = z[inside]
        attr = w0[..., None] * tri_attr[t, 0] + w1[..., None] * tri_attr[t, 1] + w2[..., None] * tri_attr[t, 2]
        out[miny:maxy + 1, minx:maxx + 1][inside] = attr[inside]
        mask[miny:maxy + 1, minx:maxx + 1][inside] = True
    return out, mask, zbuf
