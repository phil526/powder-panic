// The sound-building toolkit of PALAX First Flight (its src/audio/dsp.ts), copied unchanged so that
// DEAD AIR's menus can use the same tick and chime. Sounds are computed once into sample buffers.
export const SR = 32000;
export type Buf = Float32Array;
export type Curve = number | ((t: number) => number);

export const secs = (s: number): Buf => new Float32Array(Math.max(1, Math.ceil(s * SR)));
const at = (c: Curve, t: number): number => (typeof c === 'number' ? c : c(t));

// Repeatable random numbers, so that a sound is the same every time the game starts.
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

export const decay = (tau: number) => (t: number) => Math.exp(-t / tau);
// Rise over `a` seconds, then fall away with time constant `tau`.
export const pluck = (a: number, tau: number) => (t: number) => (t < a ? t / a : Math.exp(-(t - a) / tau));
// A smooth hump from 0 to `len` seconds.
export const hump = (len: number, sharp = 1) => (t: number) => (t <= 0 || t >= len ? 0 : Math.pow(Math.sin((Math.PI * t) / len), sharp));
export const slide = (a: number, b: number, tau: number) => (t: number) => b + (a - b) * Math.exp(-t / tau);
export const line = (a: number, b: number, len: number) => (t: number) => a + (b - a) * Math.min(1, t / len);

export function noise(dur: number, r: () => number, colour: 'white' | 'pink' | 'brown' = 'white'): Buf {
  const o = secs(dur);
  if (colour === 'white') { for (let i = 0; i < o.length; i++) o[i] = r() * 2 - 1; return o; }
  if (colour === 'brown') { let v = 0; for (let i = 0; i < o.length; i++) { v = (v + (r() * 2 - 1) * 0.045) * 0.996; o[i] = v * 5.5; } return o; }
  let b0 = 0, b1 = 0, b2 = 0;
  for (let i = 0; i < o.length; i++) { const w = r() * 2 - 1; b0 = 0.99765 * b0 + w * 0.099046; b1 = 0.963 * b1 + w * 0.2965164; b2 = 0.57 * b2 + w * 1.0526913; o[i] = (b0 + b1 + b2 + w * 0.1848) * 0.24; }
  return o;
}

// Slow random wobble between 0 and 1, changing about `hz` times a second.
export function wobble(dur: number, hz: number, r: () => number): Buf {
  const o = secs(dur), step = SR / hz;
  let a = r(), b = r(), n = 0;
  for (let i = 0; i < o.length; i++) { if (n >= step) { n -= step; a = b; b = r(); } const k = n / step; o[i] = a + (b - a) * (k * k * (3 - 2 * k)); n++; }
  return o;
}

export function osc(dur: number, f: Curve, shape: 'sin' | 'saw' | 'sq' | 'tri' = 'sin', ph = 0): Buf {
  const o = secs(dur);
  for (let i = 0; i < o.length; i++) {
    const p = ph - Math.floor(ph);
    o[i] = shape === 'sin' ? Math.sin(p * 6.283185307) : shape === 'saw' ? 2 * p - 1 : shape === 'sq' ? (p < 0.5 ? 1 : -1) : 1 - 4 * Math.abs(p - 0.5);
    ph += at(f, i / SR) / SR;
  }
  return o;
}

// One sine bending the pitch of another: zaps, bells and buzzes.
export function fm(dur: number, fc: Curve, ratio: number, index: Curve): Buf {
  const o = secs(dur);
  let pc = 0, pm = 0;
  for (let i = 0; i < o.length; i++) {
    const t = i / SR, f = at(fc, t);
    o[i] = Math.sin(6.283185307 * pc + at(index, t) * Math.sin(6.283185307 * pm));
    pc += f / SR; pm += (f * ratio) / SR;
  }
  return o;
}

// Second-order filter whose cut-off may move.
export function filt(x: Buf, type: 'lp' | 'hp' | 'bp', fc: Curve, q = 0.707): Buf {
  const o = new Float32Array(x.length);
  let b0 = 0, b1 = 0, b2 = 0, a1 = 0, a2 = 0, x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  const fixed = typeof fc === 'number';
  for (let i = 0; i < x.length; i++) {
    if (i === 0 || (!fixed && (i & 31) === 0)) {
      const f = Math.min(SR * 0.45, Math.max(12, at(fc, i / SR))), w = (6.283185307 * f) / SR, cs = Math.cos(w), al = Math.sin(w) / (2 * q), a0 = 1 + al;
      if (type === 'lp') { b0 = (1 - cs) / 2 / a0; b1 = (1 - cs) / a0; b2 = b0; }
      else if (type === 'hp') { b0 = (1 + cs) / 2 / a0; b1 = -(1 + cs) / a0; b2 = b0; }
      else { b0 = al / a0; b1 = 0; b2 = -al / a0; }
      a1 = (-2 * cs) / a0; a2 = (1 - al) / a0;
    }
    const v = x[i], y = b0 * v + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1; x1 = v; y2 = y1; y1 = y; o[i] = y;
  }
  return o;
}

export function amp(x: Buf, g: Curve): Buf {
  const o = new Float32Array(x.length);
  if (typeof g === 'number') { for (let i = 0; i < x.length; i++) o[i] = x[i] * g; return o; }
  for (let i = 0; i < x.length; i++) o[i] = x[i] * g(i / SR);
  return o;
}
export function times(x: Buf, y: Buf): Buf { const o = new Float32Array(x.length); for (let i = 0; i < x.length; i++) o[i] = x[i] * (y[i] ?? 0); return o; }

// Overdrive: louder, rounder, with grit.
export function drive(x: Buf, d: number): Buf { const o = new Float32Array(x.length), k = 1 / Math.tanh(d); for (let i = 0; i < x.length; i++) o[i] = Math.tanh(x[i] * d) * k; return o; }

// Add layers together. Each is [buffer, level, start in seconds].
export function mix(...layers: [Buf, number?, number?][]): Buf {
  let n = 0;
  for (const [b, , s] of layers) n = Math.max(n, b.length + Math.round((s ?? 0) * SR));
  const o = new Float32Array(n);
  for (const [b, g, s] of layers) { const k = g ?? 1, off = Math.round((s ?? 0) * SR); for (let i = 0; i < b.length; i++) o[i + off] += b[i] * k; }
  return o;
}

// A feedback echo a few milliseconds long: the ring of struck metal or a pipe.
export function comb(x: Buf, delay: number, fb: number, wet = 0.5): Buf {
  const d = Math.max(1, Math.round(delay * SR)), o = new Float32Array(x.length), line = new Float32Array(d);
  for (let i = 0, p = 0; i < x.length; i++) { const y = x[i] + line[p] * fb; line[p] = y; p = (p + 1) % d; o[i] = x[i] * (1 - wet) + y * wet; }
  return o;
}

// Struck metal: a handful of out-of-tune partials, the high ones dying first.
export function clang(dur: number, base: number, ratios: number[], tau: number, r: () => number): Buf {
  const o = secs(dur);
  ratios.forEach((q, k) => {
    const f = base * q * (1 + (r() - 0.5) * 0.02), tk = tau / (1 + k * 0.55), g = 1 / (1 + k * 0.5), ph = r() * 6.28;
    for (let i = 0; i < o.length; i++) { const t = i / SR; o[i] += Math.sin(6.283185307 * f * t + ph) * Math.exp(-t / tk) * g; }
  });
  return o;
}

// Scattered clicks and crackles: falling debris, sparks, breaking rock.
export function grains(dur: number, count: number, r: () => number, o: { from?: number; f0?: number; f1?: number; tau0?: number; tau1?: number; fall?: number } = {}): Buf {
  const out = secs(dur), from = o.from ?? 0;
  for (let n = 0; n < count; n++) {
    const u = r(), start = from + (dur - from - 0.03) * Math.pow(u, 1.5), tau = (o.tau0 ?? 0.003) + r() * ((o.tau1 ?? 0.012) - (o.tau0 ?? 0.003));
    const f = (o.f0 ?? 1200) * Math.pow((o.f1 ?? 5000) / (o.f0 ?? 1200), r()), len = Math.min(out.length - Math.floor(start * SR), Math.ceil(tau * 6 * SR));
    const g = (0.4 + r() * 0.6) * Math.exp((-(start - from) * (o.fall ?? 2)) / Math.max(0.05, dur - from)), s0 = Math.floor(start * SR);
    let lp = 0, bp = 0; const c = Math.min(0.9, (6.283185307 * f) / SR); // one cheap resonator per grain
    for (let i = 0; i < len; i++) { const w = r() * 2 - 1; lp += c * bp; const hp = w - lp - 0.6 * bp; bp += c * hp; out[s0 + i] += bp * g * Math.exp(-i / (tau * SR)); }
  }
  return out;
}

// Smooth the first and last few milliseconds so that nothing clicks.
export function fade(x: Buf, fin = 0.002, fout = 0.02): Buf {
  const a = Math.min(x.length, Math.round(fin * SR)), b = Math.min(x.length, Math.round(fout * SR));
  for (let i = 0; i < a; i++) x[i] *= i / a;
  for (let i = 0; i < b; i++) x[x.length - 1 - i] *= i / b;
  return x;
}

export function norm(x: Buf, peak = 0.9): Buf {
  let m = 1e-6;
  for (let i = 0; i < x.length; i++) m = Math.max(m, Math.abs(x[i]));
  const k = peak / m;
  for (let i = 0; i < x.length; i++) x[i] *= k;
  return x;
}

export function reverse(x: Buf): Buf { const o = new Float32Array(x.length); for (let i = 0; i < x.length; i++) o[i] = x[x.length - 1 - i]; return o; }

// The echo of a rock canyon: a few hard slaps off the walls, then a long rough tail.
// Built at the sound card's own rate, which is what the echo unit needs.
export function canyonEcho(dur: number, seed: number, sr: number): [Buf, Buf] {
  const out: Buf[] = [];
  for (let ch = 0; ch < 2; ch++) {
    const r = rng(seed + ch * 77), o = new Float32Array(Math.ceil(dur * sr));
    let lp = 0;
    for (let i = 0; i < o.length; i++) { const t = i / sr; lp += ((r() * 2 - 1) - lp) * (0.75 * Math.exp(-t / 0.9) + 0.06); o[i] = lp * Math.exp(-t / (dur * 0.24)) * Math.min(1, t / 0.012) * 0.5; }
    for (const [t0, g] of [[0.061, 0.5], [0.097, 0.38], [0.158, 0.3], [0.233, 0.22], [0.342, 0.16], [0.51, 0.1]] as [number, number][]) {
      const s = Math.floor((t0 * (1 + (ch ? 0.13 : 0)) + r() * 0.004) * sr), w = Math.round(sr * 0.003);
      for (let i = 0; i < w && s + i < o.length; i++) o[s + i] += (r() * 2 - 1) * g * Math.exp(-i / (w / 4));
    }
    out.push(o);
  }
  return [out[0], out[1]];
}
