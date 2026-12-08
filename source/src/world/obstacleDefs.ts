// Obstacle catalogue. Sizes are gameplay collision boxes in metres; the look of each id is built separately
// (render/models.ts), so a model can change without touching the rules.

import type { ZoneId } from './SlopePath';

export type ObstacleResponse = 'jump' | 'duck' | 'avoid' | 'ramp' | 'none';

export interface ObstacleDef {
  id: string;
  label: string;
  response: ObstacleResponse;
  length: number;   // along the run
  width: number;    // across the lane
  yMin: number;     // collision band, metres above the snow
  yMax: number;
}

const def = (id: string, label: string, response: ObstacleResponse, length: number, width: number, yMin: number, yMax: number): ObstacleDef =>
  ({ id, label, response, length, width, yMin, yMax });

export const OBSTACLES: Record<string, ObstacleDef> = {
  // hop over
  log: def('log', 'Fallen log', 'jump', 0.9, 2.6, 0, 0.62),
  rocks: def('rocks', 'Rocks', 'jump', 1.0, 2.4, 0, 0.72),
  ice: def('ice', 'Ice ridge', 'jump', 0.9, 2.5, 0, 0.7),
  sledge: def('sledge', 'Supply sledge', 'jump', 1.7, 1.9, 0, 0.8),
  crevasse: def('crevasse', 'Crevasse', 'jump', 1.8, 2.7, 0, 0.12),
  // duck under
  flagline: def('flagline', 'Prayer flags', 'duck', 0.6, 2.8, 1.15, 3.2),
  iceArch: def('iceArch', 'Ice arch', 'duck', 1.6, 2.8, 1.15, 3.6),
  bough: def('bough', 'Snowy bough', 'duck', 1.2, 2.8, 1.15, 3.2),
  // steer round
  boulder: def('boulder', 'Boulder', 'avoid', 2.2, 2.3, 0, 2.2),
  serac: def('serac', 'Ice tower', 'avoid', 2.0, 2.3, 0, 4.2),
  pine: def('pine', 'Pine tree', 'avoid', 1.4, 1.8, 0, 6),
  chorten: def('chorten', 'Stone shrine', 'avoid', 2.4, 2.4, 0, 3.8),
  tent: def('tent', 'Expedition tent', 'avoid', 2.6, 2.4, 0, 1.7),
  yak: def('yak', 'Yak', 'avoid', 2.3, 1.5, 0, 1.9),
  // a side slide: snow pouring off the bank from a gully into an outer lane (0.2.0, the chase). Too tall to hop.
  slide: def('slide', 'Side slide', 'avoid', 7, 2.6, 0, 2.6),
  // 0.9.0 set piece: the open chasm either side of the ice bridge (only the middle lane crosses)
  chasm: def('chasm', 'Ice chasm', 'avoid', 30, 2.8, 0, 0.5),
  // launch
  kicker: def('kicker', 'Snow kicker', 'ramp', 3.4, 2.4, 0, 1.05),
  // harmless: fresh powder to plough through
  powder: def('powder', 'Fresh powder', 'none', 3.2, 2.4, 0, 0.02),
};

/** What each part of the mountain is made of. Each list is picked from with one random number. */
export const ZONE_POOLS: Record<ZoneId, { low: string[]; ground: string[]; full: string[]; high: string }> = {
  summit: { low: ['rocks', 'rocks', 'ice'], ground: ['crevasse'], full: ['boulder', 'serac', 'boulder', 'chorten'], high: 'flagline' },
  icefall: { low: ['ice', 'ice', 'rocks'], ground: ['crevasse'], full: ['serac', 'serac', 'boulder'], high: 'iceArch' },
  snowfield: { low: ['rocks', 'sledge', 'log'], ground: ['crevasse'], full: ['tent', 'chorten', 'boulder', 'yak'], high: 'flagline' },
  forest: { low: ['log', 'log', 'sledge', 'rocks'], ground: ['crevasse'], full: ['pine', 'pine', 'yak', 'boulder', 'tent'], high: 'bough' },
};
export const AFTER_RAMP_IDS = ['rocks', 'log', 'boulder', 'tent'];
