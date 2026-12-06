"""Cut Philip's ChatGPT art sheets (art/sheets) into the pictures the game uses (assets/art).

    python3 tools/art/make_art.py

Needs Pillow and numpy. Every picture the game shows comes from here, so re-run it after a sheet changes.
"""
import os
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SHEETS = os.path.join(ROOT, 'art', 'sheets')
OUT = os.path.join(ROOT, 'assets', 'art')
os.makedirs(OUT, exist_ok=True)


def sheet(name):
    return Image.open(os.path.join(SHEETS, name)).convert('RGB')


def seamless(img, size):
    """Make a tile wrap: across, then down, blend it with a copy shifted by half (whose own seam sits in the
    middle, where the original is kept whole), fading to the copy only at the edges."""
    img = img.resize((size, size), Image.LANCZOS)
    a = np.asarray(img).astype(np.float32)
    u = np.arange(size, dtype=np.float32)
    w = np.clip(np.minimum(u, size - 1 - u) / (size * 0.22), 0, 1)
    w = w * w * (3 - 2 * w)
    b = np.roll(a, size // 2, 1)
    a = a * w[None, :, None] + b * (1 - w[None, :, None])
    b = np.roll(a, size // 2, 0)
    a = a * w[:, None, None] + b * (1 - w[:, None, None])
    return Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))


def key_out(img, tol=26, feather=1.2, soft=0):
    """Background to transparent: flood fill from the edges over the flat pale backdrop. With `soft`, pixels in
    the flooded area keep some cover by how far their colour is from the backdrop (for soft cloud edges)."""
    rgb = img.convert('RGB')
    w, h = rgb.size
    work = rgb.filter(ImageFilter.MedianFilter(3))
    marker = (255, 0, 255)
    pts = [(x, 0) for x in range(0, w, 5)] + [(x, h - 1) for x in range(0, w, 5)] + [(0, y) for y in range(0, h, 5)] + [(w - 1, y) for y in range(0, h, 5)]
    for p in pts:
        if work.getpixel(p) != marker:
            ImageDraw.floodfill(work, p, marker, thresh=tol)
    a = np.asarray(work)
    bgmask = (a[..., 0] == 255) & (a[..., 1] == 0) & (a[..., 2] == 255)
    alpha = np.where(bgmask, 0.0, 1.0)
    if soft:
        c = np.asarray(rgb).astype(np.float32)
        ref = np.median(c[bgmask], axis=0) if bgmask.any() else np.array([205, 217, 233], np.float32)
        d = np.sqrt(((c - ref) ** 2).sum(-1))
        alpha = np.where(bgmask, np.clip((d - 6) / soft, 0, 1), 1.0)
    al = Image.fromarray((alpha * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(feather))
    if soft:
        # the see-through edge keeps the cloud's own pale colour, not the grey of the backdrop behind it
        c = np.asarray(rgb).astype(np.float32)
        k = (np.asarray(al).astype(np.float32) / 255)[..., None]
        edge = np.array([238, 244, 252], np.float32)
        rgb = Image.fromarray(np.clip(c * k + edge * (1 - k), 0, 255).astype(np.uint8))
    out = rgb.convert('RGBA')
    out.putalpha(al)
    return out


# ---- the sky: the 3:1 mountain panorama, its two ends blended so it loops
pano = sheet('pp_sheet_03_panorama.jpg')
pano = pano.resize((2048, 683), Image.LANCZOS)
p = np.asarray(pano).astype(np.float32)
blend = 160
left = p[:, :blend].copy()
right = p[:, -blend:].copy()
t = np.linspace(0, 1, blend)[None, :, None]
p[:, -blend:] = right * (1 - t) + left[:, ::-1] * 0 + left * t if False else right * (1 - t) + left * t
Image.fromarray(np.clip(p, 0, 255).astype(np.uint8)).save(os.path.join(OUT, 'pp_art_panorama.jpg'), quality=86)

# ---- ground tiles (sheet 05): powder, groomed, ice, rock
snow = sheet('pp_sheet_05a_tiles_snow.jpg')
icerock = sheet('pp_sheet_05b_tiles_ice_rock.jpg')
tiles = [snow.crop((4, 68, 680, 672)), snow.crop((688, 68, 1364, 672)), icerock.crop((4, 68, 680, 672)), icerock.crop((688, 68, 1364, 672))]
row = Image.new('RGB', (512 * 4, 512))
for i, tile in enumerate(tiles):
    row.paste(seamless(tile, 512), (512 * i, 0))
row.save(os.path.join(OUT, 'pp_art_tiles.jpg'), quality=86)

# ---- the avalanche: the two halves of the wide painting joined, background made transparent
la = sheet('pp_sheet_05c_avalanche_left.jpg').crop((10, 0, 1358, 743))
ra = sheet('pp_sheet_05d_avalanche_right.jpg').crop((10, 0, 1358, 743))
av = Image.new('RGB', (la.width + ra.width, 743))
av.paste(la, (0, 0)); av.paste(ra, (la.width, 0))
av = key_out(av, tol=30, feather=1.5, soft=22)
av = av.resize((2048, int(2048 * av.height / av.width)), Image.LANCZOS)
av.save(os.path.join(OUT, 'pp_art_avalanche.webp'), quality=82)

# ---- the logo, background made transparent
logo = sheet('pp_sheet_02b_logo_zoom.jpg').crop((250, 0, 1120, 743))
logo = key_out(logo, tol=22, feather=0.8)
# the mouse pointer was caught in that screenshot, out on the backdrop below the board: take it out
logo_px = logo.load()
for x in range(495, 540):
    for y in range(685, 743):
        logo_px[x, y] = (0, 0, 0, 0)
bbox = logo.getbbox()
logo = logo.crop(bbox)
logo.thumbnail((900, 900), Image.LANCZOS)
logo.save(os.path.join(OUT, 'pp_art_logo.webp'), quality=90)

# ---- Pema's face for the HUD, and the app icon
icon = sheet('pp_sheet_02c_icon_zoom.jpg')
icon_sq = icon.crop((296, 0, 1060, 743)).resize((512, 512), Image.LANCZOS)
icon_sq.save(os.path.join(OUT, 'pp_art_icon.jpg'), quality=90)
face = icon.crop((420, 120, 900, 600)).resize((256, 256), Image.LANCZOS)
face.save(os.path.join(OUT, 'pp_ui_portrait.jpg'), quality=88)
# ---- base camp, for the level-complete screen: the two halves of the wide painting joined
lb = sheet('pp_sheet_06a_basecamp_left.jpg').crop((313, 0, 1055, 743))
rb = sheet('pp_sheet_06b_basecamp_right.jpg').crop((313, 0, 1055, 743))
bc = Image.new('RGB', (lb.width + rb.width, 743))
bc.paste(lb, (0, 0)); bc.paste(rb, (lb.width, 0))
bc.save(os.path.join(OUT, 'pp_art_basecamp.jpg'), quality=84)
print('written to', OUT)
for f in sorted(os.listdir(OUT)):
    print(' ', f, os.path.getsize(os.path.join(OUT, f)) // 1024, 'KB')
