// Entry point. URL switches (for testing and screenshots):
//   ?test        expose window.__pp and switch off automatic resolution changes
//   ?autostart   start a run straight away
//   ?seed=123    always lay out the same run
//   ?bot         let the scripted rider play
//   ?quality=low|medium|high   force a graphics level
//   ?fps         show the frame-rate readout
//   ?tv          the television layout an Xbox gets (bigger interface, safe area, controller tip)
//   ?zone=summit|icefall|snowfield|forest   start in that part of the mountain
//   ?score=48000 start with that score (to try the finish at base camp)

import { GameStateManager } from './core/GameStateManager';
import type { Quality } from './core/types';

const params = new URLSearchParams(location.search);
const host = document.getElementById('app')!;
const q = params.get('quality');
const seed = params.get('seed');

function fail(message: string): void {
  document.getElementById('preboot')?.remove();
  host.innerHTML = `<div style="position:absolute;inset:0;display:grid;place-items:center;padding:24px;text-align:center;background:#12203f;color:#fff;font:600 16px/1.5 system-ui,sans-serif">${message}</div>`;
}

try {
  const game = new GameStateManager(host, {
    test: params.has('test'),
    bot: params.has('bot'),
    seed: seed ? parseInt(seed, 10) || 1 : null,
    autostart: params.has('autostart'),
    quality: q === 'low' || q === 'medium' || q === 'high' ? (q as Quality) : null,
    fps: params.has('fps') || params.has('test'),
    tv: params.has('tv'),
    zone: params.get('zone') ?? undefined,
    score: params.has('score') ? Number(params.get('score')) || 0 : undefined,
  });
  if (params.has('test')) (window as any).__pp = game;
  // the game's own loading screen is up now: the page's first message (index.html) has done its job
  document.getElementById('preboot')?.remove();
  void game.boot();
} catch (err) {
  console.error(err);
  fail('Powder Panic could not start 3D graphics on this device or browser.<br>Try another browser, or switch on hardware acceleration.');
}
