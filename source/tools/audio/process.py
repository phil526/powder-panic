"""Turn the raw Higgsfield downloads (assets/audio/raw/) into the sounds the game plays (assets/audio/*.mp3)
and their levels (src/audio/recordings.json). Powder Panic 0.10.0, after DEAD AIR's tools/audio/process.py.

    python3 tools/audio/process.py            every sound
    python3 tools/audio/process.py coin land  only these (recordings.json keeps the others)

effects  trim the silence the generator pads with (or the window given in `cut`), fade the edges, peak at -1 dB,
         small mono mp3. `target` = how loud it should play (RMS of its loudest 50 ms); the game multiplies the
         file by target / measured, from recordings.json.
loops    the same, then the end is cross-faded into the start so it repeats without a seam.
music    stereo; the loop is a whole number of bars from the first beat (tempo asked for in the prompt, checked
         against the track itself); a little tail is kept after the loop point. Same loudness for every track.

Needs ffmpeg and numpy. Nothing here listens: Philip's ear is the review.
"""
import json, subprocess, sys, tempfile, wave
from pathlib import Path
import numpy as np

ROOT = Path(__file__).resolve().parents[2]
RAW = ROOT / 'assets/audio/raw'
OUT = ROOT / 'assets/audio'
JSON = ROOT / 'src/audio/recordings.json'
SR = 44100
E = dict

# name: src (raw file, default the name), cut=(a, b) seconds (default: trimmed automatically), rate, target, max seconds
EFFECTS = {
    'coin':        E(target=0.050, cut=(0.0, 0.6)),      # the take strikes three times: the first
    'bell':        E(target=0.045, cut=(0.0, 0.7)),      # four strikes: the first
    'jump':        E(target=0.060, max=0.7),
    'jump_ramp':   E(target=0.075, max=1.0),
    'land':        E(target=0.080, max=0.6),
    'land_hard':   E(target=0.120, max=0.9),
    'lane':        E(target=0.040, max=0.5),
    'powder':      E(target=0.050, max=0.8),
    'flip':        E(target=0.050, max=1.0),
    'trick':       E(target=0.060, max=1.8),             # ElevenLabs Music retake (the Mirelo take was a noisy hiss)
    'trick_fail':  E(target=0.050, max=0.9),
    'combo':       E(target=0.055, cut=(0.78, 1.5)),     # the chime comes in late
    'combo_lost':  E(target=0.045, max=1.0),
    'near_miss':   E(target=0.070, max=0.9),
    'whoosh':      E(target=0.060, max=0.8),
    'whoosh_big':  E(target=0.090, max=1.3),
    'hit':         E(target=0.140, max=1.0),
    'crash':       E(target=0.190, max=2.0),
    'buried':      E(target=0.220, max=3.0),
    'smash':       E(target=0.130, max=1.4),
    'crack':       E(target=0.120, max=1.4),
    'slab':        E(target=0.140, max=2.0),
    'slide':       E(target=0.120, max=3.0),
    'debris':      E(target=0.090, max=1.2),
    'surge':       E(target=0.240, max=3.0),
    'yak':         E(target=0.080, max=2.2),
    'powerup':     E(target=0.060, max=1.5),
    'powerup_rush': E(target=0.080, max=2.0),
    'powerup_end': E(target=0.045, max=1.0),
    'shield':      E(target=0.060, max=1.5),
    'shield_break': E(target=0.090, max=1.4),
    'drop_in':     E(target=0.120, max=2.5),
    'arrive':      E(target=0.070, max=5.2),
    'new_best':    E(target=0.065, max=6.2),
    'cheer':       E(target=0.060, max=4.0),
    'logo':        E(target=0.080, max=3.0),
}
LOOPS = {   # seconds of cross-fade
    'loop_carve': E(target=0.060, xfade=0.8),
    'loop_wind':  E(target=0.060, xfade=1.2),
    'loop_roar':  E(target=0.110, xfade=1.2),
}
# bpm asked for; bars to loop (None = as many as fit before the last `outro` seconds); stings are played once
MUSIC = {
    'music_run':    E(bpm=150, beats=4, outro=6.0),
    'music_menu':   E(bpm=112, beats=4, outro=4.0),
    'sting_finish': E(once=True, target=0.11),
    'sting_over':   E(once=True, target=0.08),
}
MUSIC_RMS = 10 ** (-16 / 20)


def load(path, channels=1):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', str(path), '-f', 'f32le', '-ac', str(channels), '-ar', str(SR), '-'],
                         capture_output=True, check=True).stdout
    x = np.frombuffer(raw, dtype=np.float32).astype(np.float64)
    return x.reshape(-1, channels) if channels > 1 else x


def ramp(x, secs, end):
    n = min(len(x), int(SR * secs))
    if n < 2: return
    r = np.linspace(0, 1, n) ** 2 if not end else np.linspace(1, 0, n) ** 2
    if x.ndim > 1: r = r[:, None]
    if end: x[-n:] *= r
    else: x[:n] *= r


def encode(x, path, rate=1.0, bitrate='64k'):
    channels = 1 if x.ndim == 1 else x.shape[1]
    with tempfile.NamedTemporaryFile(suffix='.wav') as tmp:
        with wave.open(tmp.name, 'wb') as w:
            w.setnchannels(channels); w.setsampwidth(2); w.setframerate(SR)
            w.writeframes((np.clip(x, -1, 1) * 32767).astype('<i2').tobytes())
        filters = ['-af', f'asetrate={int(SR * rate)},aresample={SR}'] if rate != 1 else []
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', tmp.name, *filters, '-ar', str(SR), '-ac', str(channels),
                        '-codec:a', 'libmp3lame', '-b:a', bitrate, '-map_metadata', '-1', str(path)], check=True)


def env(x, ms=10):
    n = int(SR * ms / 1000)
    m = len(x) // n
    return np.sqrt((x[:m * n].reshape(m, n) ** 2).mean(axis=1)), n


def loudest(x, ms=50):
    if x.ndim > 1: x = x.mean(axis=1)
    n = int(SR * ms / 1000)
    if len(x) < n: return float(np.sqrt((x ** 2).mean()))
    c = np.concatenate(([0], np.cumsum(x ** 2)))
    return float(np.sqrt((c[n:] - c[:-n]).max() / n))


def trim(x, spec):
    """The part that is the sound: from just before it starts to where it has died away (at most `max` s)."""
    if 'cut' in spec:
        a, b = spec['cut']
        return x[int(a * SR):int(b * SR)].copy()
    e, n = env(x)
    peak = e.max()
    on = np.where(e > peak * 0.06)[0]
    a = max(0, on[0] * n - int(0.006 * SR))
    end = on[-1] * n + n
    b = min(len(x), end + int(0.08 * SR), a + int(spec.get('max', 3) * SR))
    return x[a:b].copy()


def effect(name, spec):
    x = load(RAW / f"{spec.get('src', name)}.mp3")
    y = trim(x, spec)
    ramp(y, 0.003, False); ramp(y, min(0.25, len(y) / SR * 0.35), True)
    y *= 0.89 / max(1e-6, np.abs(y).max())
    out = OUT / f'{name}.mp3'
    encode(y, out, spec.get('rate', 1.0))
    z = load(out)
    return dict(seconds=round(len(z) / SR, 3), gain=round(min(2.0, spec['target'] / loudest(z)), 3), bytes=out.stat().st_size)


def loop(name, spec):
    x = load(RAW / f"{spec.get('src', name)}.mp3")
    # skip the generator's fade-in and fade-out: keep the steady middle
    e, n = env(x, 50)
    steady = np.where(e > np.median(e) * 0.5)[0]
    x = x[steady[0] * n + int(0.2 * SR): steady[-1] * n - int(0.2 * SR)].copy()
    k = int(spec['xfade'] * SR)
    w = np.linspace(0, 1, k)
    y = x[:len(x) - k].copy()
    y[:k] = x[:k] * np.sqrt(w) + x[len(x) - k:] * np.sqrt(1 - w)
    y *= 0.89 / np.abs(y).max()
    out = OUT / f'{name}.mp3'
    encode(y, out)
    z = load(out)
    return dict(seconds=round(len(y) / SR, 3), gain=round(min(2.0, spec['target'] / loudest(z)), 3), bytes=out.stat().st_size)


def first_beat(x):
    e, n = env(x.mean(axis=1), 5)
    on = np.where(e > e.max() * 0.12)[0]
    return on[0] * n / SR


def tempo(x, bpm):
    """The beat period that best matches the track against itself, near the tempo that was asked for."""
    e, n = env(x.mean(axis=1), 10)
    d = np.maximum(0, np.diff(e))                           # onsets
    d -= d.mean()
    best, per = -1e9, 60 / bpm
    for b in np.arange(bpm * 0.97, bpm * 1.03, 0.05):
        lag = 60 / b / (n / SR)
        score = 0
        for k in (4, 8, 16):                                 # 1, 2 and 4 bars on
            L = k * lag
            i = int(L); f = L - i
            if i + 1 >= len(d): continue
            a = d[:-i - 1]
            bb = d[i:-1] * (1 - f) + d[i + 1:] * f
            score += float((a * bb).mean())
        if score > best: best, per = score, 60 / b
    return per


def music(name, spec):
    x = load(RAW / f'{name}.mp3', 2)
    if spec.get('once'):
        e, n = env(x.mean(axis=1))
        on = np.where(e > e.max() * 0.02)[0]
        y = x[max(0, on[0] * n - int(0.01 * SR)): min(len(x), on[-1] * n + n)].copy()
        ramp(y, 0.004, False); ramp(y, 0.4, True)
        y *= 0.89 / np.abs(y).max()
        out = OUT / f'{name}.mp3'
        encode(y, out, bitrate='112k')
        z = load(out, 2)
        return dict(seconds=round(len(y) / SR, 3), gain=round(min(2.0, spec['target'] / loudest(z)), 3), bytes=out.stat().st_size)
    start = first_beat(x)
    beat = tempo(x, spec['bpm'])
    bar = beat * spec['beats']
    bars = int((len(x) / SR - start - spec['outro']) / bar)
    bars -= bars % 4                                        # whole phrases
    period = bars * bar
    a = max(0, int((start - 0.01) * SR))
    tail = int(1.0 * SR)
    y = x[a: a + int((period + 0.01) * SR) + tail].copy()
    ramp(y, 0.003, False); ramp(y, 0.9, True)
    rms = np.sqrt((y ** 2).mean())
    y *= MUSIC_RMS / rms
    peak = np.abs(y).max()
    if peak > 0.97: y *= 0.97 / peak
    # how alike the bar after the loop point and the first bar are (1 = the same): printed as a check
    L = int(period * SR) + int(0.01 * SR)
    m = min(int(bar * SR), len(y) - L)
    s1, s2 = np.abs(np.fft.rfft(y[:m].mean(axis=1))), np.abs(np.fft.rfft(y[L:L + m].mean(axis=1)))
    like = float((s1 * s2).sum() / np.sqrt((s1 ** 2).sum() * (s2 ** 2).sum()))
    out = OUT / f'{name}.mp3'
    encode(y, out, bitrate='112k')
    print(f'  {name}: tempo {60 / beat:.2f} bpm, first beat {start:.3f} s, loop {bars} bars = {period:.3f} s, seam likeness {like:.3f}')
    return dict(seconds=round(len(y) / SR, 3), gain=1, loop=round(period, 4), bytes=out.stat().st_size)


def main():
    only = set(sys.argv[1:])
    data = json.loads(JSON.read_text()) if JSON.exists() else {}
    for table, fn in ((EFFECTS, effect), (LOOPS, loop), (MUSIC, music)):
        for name, spec in table.items():
            if only and name not in only: continue
            src = RAW / f"{spec.get('src', name)}.mp3"
            if not src.exists(): continue
            try:
                data[name] = fn(name, spec)
                print(f'{name:14s} {json.dumps(data[name])}')
            except Exception as err:            # noqa: BLE001
                print(f'{name:14s} FAILED {err}')
    # extra takes: raw/<name>_2.mp3 etc. are made with the same settings as <name>
    for f in sorted(RAW.glob('*_[0-9].mp3')):
        name = f.stem
        base = name.rsplit('_', 1)[0]
        spec = EFFECTS.get(base)
        if not spec or (only and base not in only): continue
        data[name] = effect(name, {**spec, 'src': name})
        print(f'{name:14s} {json.dumps(data[name])}')
    JSON.write_text(json.dumps(dict(sorted(data.items())), indent=1) + '\n')


if __name__ == '__main__':
    main()
