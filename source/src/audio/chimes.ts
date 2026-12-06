// The menu sounds shared with PALAX First Flight: a soft tick when the highlight moves and a
// three-bell chime when a choice is confirmed. Same recipes as PALAX's src/audio/sounds.ts
// (`menu` and `select`), so the games sound alike. Nothing is recorded: they are worked out once.
import { type Buf, SR, amp, decay, fade, filt, fm, mix, noise, norm, osc, pluck, rng } from './palaxdsp';

// trim what cannot be heard, set the level, and smooth both ends
const done = (x: Buf, peak = 0.9, tail = 0.03): Buf => fade(norm(filt(x, 'hp', 24), peak), 0.001, tail);
const bellNote = (d: number, f: number, tau: number): Buf => amp(mix([fm(d, f, 3.5, decay(tau * 0.5)), 0.7], [osc(d, f), 0.5], [osc(d, f * 2.01), 0.15]), pluck(0.002, tau));

/** Moving the highlight: a short tick. */
export function menuTick(): Buf {
  const r = rng(4242);
  return done(mix([amp(osc(0.05, 900), decay(0.012)), 1], [amp(filt(noise(0.02, r), 'hp', 3000), decay(0.002)), 0.3]), 0.45, 0.004);
}

/** Confirming a choice: three small bells a fifth and an octave apart, struck one after another and left to ring. */
export function menuChime(): Buf {
  return done(mix([bellNote(1.0, 1319, 0.3), 1], [bellNote(0.95, 1976, 0.34), 0.8, 0.085], [bellNote(0.8, 2637, 0.22), 0.3, 0.17]), 0.55, 0.15);
}

/**
 * How loud each plays. PALAX uses 0.5 and 0.55; Powder Panic follows DEAD AIR's levels, so they are
 * turned down to sit with its pick-up sounds (the chime's loudest tenth of a second is about -27 dB,
 * the tick's -33 dB, with SOUND EFFECTS at its usual 8). Nobody has listened: these two numbers are the tuning.
 */
export const CHIME_LEVEL = { tick: 0.28, chime: 0.2 }; // chime turned down a little (5 Dec)
export { SR as CHIME_RATE };
