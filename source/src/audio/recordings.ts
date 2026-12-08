// 0.10.0 (Philip 8 Dec: "music and sound ... much in the style of Rush Hour ... the festive sort of spirit. Use
// Higgsfield"): the recorded music and effects. Every file in assets/audio/*.mp3 is bundled; the table below says
// how loud each one plays and which ones loop. A game event whose recording is missing (or fails to decode) falls
// back to the synthesised sound in AudioManager, so the game never goes quiet.
//
// Names: `<sound>.mp3` or `<sound>_<n>.mp3` for several takes of one sound (one is picked at random each time).
// tools/audio/process.py cuts, levels and loops the raw Higgsfield downloads into assets/audio.

import made from './recordings.json';

const files = import.meta.glob('../../assets/audio/*.mp3', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;

export interface RecInfo {
  /** Playback level (the files are levelled to about -16 LUFS, so these are small trims). */
  gain: number;
  /** Music: seconds from the first beat after which the track repeats (0 = the whole file). */
  loop?: number;
}

/** Hand trims on top of the measured levels (1 = as process.py levelled it). */
const TRIM: Record<string, number> = {};

/** Levels and loops per file (without .mp3), measured by tools/audio/process.py. A file not listed plays at 1. */
export const REC_INFO: Record<string, RecInfo> = {};
for (const [file, info] of Object.entries(made as Record<string, { gain?: number; loop?: number }>)) {
  const name = file.replace(/_\d+$/, '');
  REC_INFO[file] = { gain: (info.gain ?? 1) * (TRIM[file] ?? TRIM[name] ?? 1), loop: info.loop };
}

/** Sound name -> its takes: the bundled file address and the take's file name (for its level). */
export const RECORDINGS: Record<string, { url: string; file: string }[]> = {};
for (const [path, url] of Object.entries(files)) {
  const file = path.slice(path.lastIndexOf('/') + 1, -4);
  const name = file.replace(/_\d+$/, '');
  (RECORDINGS[name] ??= []).push({ url, file });
}

/** The bytes of a bundled file (the single-file page may not fetch `data:` addresses, so those are decoded by hand). */
export async function recordingBytes(url: string): Promise<ArrayBuffer> {
  if (url.startsWith('data:')) {
    const bin = atob(url.slice(url.indexOf(',') + 1));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes.buffer;
  }
  const res = await fetch(url);
  if (!res.ok) throw new Error(`audio ${url}: ${res.status}`);
  return res.arrayBuffer();
}
