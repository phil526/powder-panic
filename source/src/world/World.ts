// The simulation. Owns every gameplay system and advances them one step at a time. It has no dependency on the
// browser, Three.js or audio, so the whole game can be run headless in tests (tests/sim.test.ts) and by the bot.
//
// Level 1, "The Great Descent": from the summit of the mountain down to base camp with an avalanche on your
// tail. The run ends at the bottom once the score has reached CFG.score.goal (50,000): the finish gate appears a
// few hundred metres after that, on the flat at base camp.

import { CFG } from '../core/config';
import { EventBus } from '../core/events';
import { Rng, clamp } from '../core/rng';
import type { InputFrame } from '../core/types';
import { CollectableManager } from './CollectableManager';
import { CollisionSystem } from './CollisionSystem';
import { DifficultyManager } from './DifficultyManager';
import { ObstacleManager } from './ObstacleManager';
import { PlayerController } from './PlayerController';
import { PowerUpManager } from './PowerUpManager';
import { ScoreSystem } from './ScoreSystem';
import { SlopeGenerator } from './SlopeGenerator';
import { SlopePath, ZONES, type ZoneId } from './SlopePath';

export type WorldMode = 'attract' | 'run' | 'over' | 'won';

/** How fast the run goes by behind the title screen, m/s. */
const ATTRACT_SPEED = 12;

export class Avalanche {
  /** Where its front is along the run. */
  s = 0;
  speed = 0;
  /** 0..1 while a surge is pushing it on. */
  surging = 0;
  private surgeIn = 0;
  private rng = new Rng(7);
  /** It has run out of steam at the bottom. */
  spent = false;

  reset(seed: number, s: number, speed: number): void {
    this.rng = new Rng(seed ^ 0xa7a1a7);
    this.s = s; this.speed = speed; this.surging = 0; this.spent = false;
    this.surgeIn = this.rng.range(CFG.avalanche.surgeEvery[0], CFG.avalanche.surgeEvery[1]);
  }

  /** Move on. `cruise` is the mountain's pace here, `ps` where the rider is. Returns true when a surge starts. */
  step(dt: number, cruise: number, ps: number, finishing: boolean): boolean {
    const A = CFG.avalanche;
    let surged = false;
    if (finishing) {
      // on the flat at the bottom it slows and spreads out, and stops well short of base camp
      this.speed = Math.max(0, this.speed - cruise * A.finishSlow * dt);
      if (this.speed < 0.5) this.spent = true;
    } else {
      const gap = ps - this.s;
      // it closes quickly on a rider who is far ahead, and lets one who is close (after a knock) get room back
      // only slowly, so the gap always drifts back to `rest` while she rides at the mountain's pace
      let v = cruise * (1 + (gap > A.rest ? A.pull : A.pullClose) * (gap - A.rest));
      this.surgeIn -= dt;
      if (this.surgeIn <= 0) {
        this.surgeIn = this.rng.range(A.surgeEvery[0], A.surgeEvery[1]);
        this.surging = 1;
        surged = true;
      }
      if (this.surging > 0) {
        // a surge eats about `surge` metres out of the gap over two seconds
        v += A.surge / 2;
        this.surging = Math.max(0, this.surging - dt / 2);
      }
      this.speed = v;
    }
    this.s += this.speed * dt;
    return surged;
  }
}

export class World {
  readonly events: EventBus;
  readonly path = new SlopePath();
  readonly slope = new SlopeGenerator(this.path);
  readonly difficulty = new DifficultyManager();
  readonly coins: CollectableManager;
  readonly obstacles: ObstacleManager;
  readonly collisions = new CollisionSystem();
  readonly player: PlayerController;
  readonly score: ScoreSystem;
  readonly powerups: PowerUpManager;
  readonly avalanche = new Avalanche();

  mode: WorldMode = 'attract';
  time = 0;
  seed = 1;
  generation = 0;
  /** The part of the mountain the rider is on. */
  zone: ZoneId = 'summit';
  /** Where the finish gate is, once the goal has been reached (Infinity until then). */
  finishS = Infinity;
  /** Seconds since the run started (for the results). */
  runTime = 0;
  /** Seconds since the finish line. */
  finishTime = 0;

  constructor(events = new EventBus()) {
    this.events = events;
    this.coins = new CollectableManager(events);
    this.powerups = new PowerUpManager(events);
    this.obstacles = new ObstacleManager(this.path, this.difficulty, this.coins, this.powerups);
    this.player = new PlayerController(events, this.obstacles);
    this.player.curvAt = s => this.path.rollCurv(s);
    this.score = new ScoreSystem(events);
    this.slope.progress = () => this.progress;

    events.on('trick', e => {
      const gained = this.score.addTrick(e.points);
      const second = this.player.tricksThisAir > 1 ? ' x' + this.player.tricksThisAir : '';
      events.emit('popup', { text: `${e.label}${second}  +${Math.round(gained)}`, tone: 'good' });
    });
    events.on('hit', () => this.score.dropCombo());
    events.on('crash', () => this.score.dropCombo());
    events.on('powerup', e => events.emit('popup', { text: e.label, tone: 'good' }));
    events.on('powerupEnd', e => {
      if (e.kind === 'rush') this.player.invulnerable = Math.max(this.player.invulnerable, CFG.powerups.rushGrace);
    });
  }

  /** How far down the mountain, 0 (summit) .. 1 (the goal reached). */
  get progress(): number { return this.mode === 'attract' ? 0 : clamp(this.score.score / CFG.score.goal, 0, 1); }

  /** Metres between the rider and the front of the avalanche. */
  get gap(): number { return this.player.s - this.avalanche.s; }

  reset(seed: number, mode: WorldMode = 'run', zone: ZoneId | null = null): void {
    this.seed = seed;
    this.mode = mode;
    this.time = 0; this.runTime = 0; this.finishTime = 0;
    this.generation++;
    this.finishS = Infinity;
    this.slope.reset(seed, mode === 'attract' ? (zone ?? 'summit') : zone);
    this.coins.reset();
    this.score.reset();
    this.zone = mode === 'attract' ? (zone ?? 'summit') : (zone ?? 'summit');
    this.slope.ensure(CFG.spawn.ahead + 2 * CFG.slope.chunkLength);
    this.powerups.reset(seed);
    this.powerups.enabled = mode === 'run';
    this.obstacles.reset(seed);
    if (mode === 'run') this.obstacles.generate(CFG.spawn.ahead);
    else this.coins.reset();
    this.player.reset(mode === 'run' ? CFG.speed.start * 0.6 : ATTRACT_SPEED);
    this.avalanche.reset(seed, -(mode === 'run' ? CFG.avalanche.startGap : 24), mode === 'run' ? CFG.speed.start * 0.6 : ATTRACT_SPEED);
    if (mode === 'run') this.events.emit('runStart', {});
  }

  step(dt: number, input: InputFrame): void {
    this.time += dt;
    const p = this.player;
    const before = p.s;

    const rush = this.powerups.has('rush') && p.alive;
    p.boosting = rush;
    const cruise = this.mode === 'attract' ? ATTRACT_SPEED : this.difficulty.cruiseSpeed(this.score.distance) * (rush ? CFG.powerups.rushSpeed : 1);
    p.step(dt, input, cruise);

    const ahead = p.s + CFG.spawn.ahead;
    this.slope.ensure(ahead + 2 * CFG.slope.chunkLength);
    // keep enough behind for the title screen's camera (it looks back up the mountain) and for the avalanche
    this.path.trim(Math.min(p.s - CFG.slope.chunkLength * 3, this.avalanche.s - 30) - 8);

    if (this.mode === 'attract') {
      // the title screen: the avalanche rolls along a steady distance behind her
      this.avalanche.s = p.s - 24 + Math.sin(this.time * 0.5) * 2;
      this.avalanche.speed = p.speed;
      return;
    }

    // the avalanche (on the title screen it just follows; in a run it chases)
    const finishing = this.finishS < Infinity && p.s > this.finishS - 120;
    const baseCruise = this.difficulty.cruiseSpeed(this.score.distance);
    if (this.mode === 'run' || this.mode === 'won') {
      if (this.avalanche.step(dt, this.mode === 'won' ? baseCruise * 0.5 : baseCruise, p.s, finishing || this.mode === 'won') && this.mode === 'run' && p.alive) {
        this.events.emit('surge', {});
        this.events.emit('popup', { text: 'AVALANCHE SURGE!', tone: 'bad' });
      }
    }

    this.obstacles.generate(ahead);
    // 0.9.0 set pieces: tell everyone as each one comes into view, springs, and is behind her
    if (this.mode === 'run' && p.alive) for (const sp of this.obstacles.setPieces) {
      const d = sp.s - p.s;
      if (!sp.warned && d < 75) { sp.warned = true; this.events.emit('setPiece', { kind: sp.kind, phase: 'warn' }); }
      if (!sp.started && d < (sp.kind === 'bridge' ? 2 : 36)) { sp.started = true; this.events.emit('setPiece', { kind: sp.kind, phase: 'go' }); }
      if (!sp.done && p.s > sp.end + 3) { sp.done = true; this.events.emit('setPiece', { kind: sp.kind, phase: 'done' }); }
    }
    // kept until the avalanche has swallowed them (they tumble into it behind her), but never long past her
    this.obstacles.trim(Math.min(p.s - 25, Math.max(p.s - 70, this.avalanche.s - 10)));

    // a new part of the mountain
    const here = this.path.chunkAt(p.s).zone;
    if (here !== this.zone) {
      this.zone = here;
      this.events.emit('zone', { id: here, name: ZONES[here].name });
      // a new part of the mountain gives back a lost heart
      if (this.mode === 'run' && p.alive && p.hearts < CFG.player.hearts) {
        p.hearts++;
        this.events.emit('heart', { hearts: p.hearts });
      }
    }

    if (this.mode === 'run') {
      this.runTime += dt;
      if (p.alive) this.powerups.update(dt, p.s, p.x);
      this.score.bonus = this.powerups.has('double') ? 2 : 1;
      this.score.update(dt, (p.s - before) * (p.tucking && p.grounded ? CFG.score.tuckBonus : 1), p.s - before);
      if (p.speed > this.score.topSpeed) this.score.topSpeed = p.speed;

      const reach = this.powerups.has('magnet') && p.alive ? CFG.powerups.magnetReach : 0;
      const got = this.coins.update(dt, p.s, p.x, p.y, p.s - 12, reach);
      for (let i = 0; i < got; i++) this.score.addCoin();

      // the goal: base camp is just ahead now
      if (this.finishS === Infinity && this.score.score >= CFG.score.goal) {
        this.finishS = this.slope.placeFinish();
        this.obstacles.finishAt(this.finishS);
        this.events.emit('homeStretch', { s: this.finishS });
        this.events.emit('popup', { text: 'BASE CAMP AHEAD!', tone: 'info' });
      }

      this.checkPassed();

      const hit = p.alive && !p.finished ? this.collisions.test(p, this.obstacles.active) : null;
      if (hit && this.powerups.has('rush')) {
        hit.obstacle.hit = true; hit.obstacle.smashed = true;
        const gained = this.score.addSmash();
        this.events.emit('smash', { s: p.s + 1.2, x: hit.obstacle.x, y: 0.9 });
        this.events.emit('popup', { text: `Smash  +${gained}`, tone: 'good' });
      } else if (hit && p.invulnerable <= 0) {
        hit.obstacle.hit = true;
        if (this.powerups.has('shield')) {
          this.powerups.end('shield');
          p.invulnerable = CFG.powerups.rushGrace;
          this.events.emit('shieldBreak', {});
          this.events.emit('popup', { text: 'Shield saved you', tone: 'info' });
        } else {
          p.hurt(hit.kind);
        }
      }

      // caught by the avalanche
      if (p.alive && !p.finished && this.gap <= 0) {
        p.bury();
        this.events.emit('caught', {});
      }

      // over the line at base camp
      if (p.alive && !p.finished && p.s >= this.finishS) {
        p.finished = true;
        p.invulnerable = 99;
        this.mode = 'won';
        this.powerups.enabled = false;
        this.events.emit('finish', { score: Math.floor(this.score.score), distance: Math.floor(this.score.distance), coins: this.score.coins, time: this.runTime });
      }

      if (!p.alive) {
        // the snow keeps coming over a rider who is down
        if (this.gap > -6) this.avalanche.s += Math.max(0, p.speed + 10 - this.avalanche.speed) * dt;
        if (p.crashTime > 1.8) {
          this.mode = 'over';
          this.events.emit('runEnd', { score: Math.floor(this.score.score), distance: Math.floor(this.score.distance), coins: this.score.coins, caught: this.gap <= 0 });
        }
      }
    } else if (this.mode === 'won') {
      this.finishTime += dt;
      this.coins.update(dt, p.s, p.x, p.y, p.s - 12, 0);
    }
  }

  /** Bonuses for things the rider has just got past cleanly. */
  private checkPassed(): void {
    const p = this.player;
    if (!p.alive) return;
    const tail = p.s - CFG.player.halfLength;
    for (const ob of this.obstacles.active) {
      if (ob.passed || ob.sEnd > tail) continue;
      ob.passed = true;
      if (ob.hit) continue;
      if (ob.def.response === 'avoid' && ob.def.yMax > 1.5 && Math.abs(p.x - ob.x) < CFG.slope.laneWidth * 1.3) {
        this.events.emit('whoosh', { big: ob.def.yMax > 3 });
        if (ob.def.id === 'yak') this.events.emit('yak', {});
        // a close call: something big went by in the next lane
        if (Math.abs(p.x - ob.x) < CFG.slope.laneWidth * 1.2 && Math.abs(p.x - ob.x) > ob.def.width / 2 && p.invulnerable <= 0) {
          const gained = this.score.addNearMiss();
          this.events.emit('nearMiss', { points: gained });
          this.events.emit('popup', { text: `Close call  +${gained}`, tone: 'good' });
        }
      }
      const sameLane = Math.abs(p.x - ob.x) < ob.def.width / 2 + 0.2;
      if (!sameLane) continue;
      if (ob.def.response === 'none') {
        if (p.y < 0.3) this.events.emit('powder', { s: p.s, x: p.x });
        continue;
      }
      if (p.invulnerable > 0) continue;
      if (ob.def.response === 'jump' || ob.def.response === 'duck') {
        const gained = this.score.addCleanHop();
        this.events.emit('cleanHop', { points: gained });
        this.events.emit('popup', { text: ob.def.response === 'duck' ? `Ducked it  +${gained}` : `Clean ollie  +${gained}`, tone: 'good' });
      } else if (ob.def.response === 'avoid' && p.y > 0.5) {
        const gained = this.score.addCleanHop();
        this.events.emit('popup', { text: `Cleared the ${ob.def.label.toLowerCase()}  +${gained}`, tone: 'good' });
      }
    }
  }
}
