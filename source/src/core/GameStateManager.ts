// Game state manager (from Rush Hour): owns the main loop and the boot / menu / playing / paused / game over /
// level complete state machine, and wires the systems together. It is the only place that knows about every
// system; the systems do not know about each other beyond the simulation state and the event bus.

import * as THREE from 'three';
import { AudioManager } from '../audio/AudioManager';
import { InputManager } from '../input/InputManager';
import { Assets } from '../render/assets';
import { AvalancheView } from '../render/AvalancheView';
import { BoarderView } from '../render/BoarderView';
import { CameraController } from '../render/CameraController';
import { ChaseFX } from '../render/ChaseFX';
import { SetPieceFX } from '../render/SetPieceFX';
import { LaneFX } from '../render/LaneFX';
import { WaveFX } from '../render/WaveFX';
import { TrackFX } from '../render/TrackFX';
import { Effects } from '../render/Effects';
import { ATMOS } from '../render/Atmos';
import { EntityViews } from '../render/EntityViews';
import { Renderer } from '../render/Renderer';
import { SlopeView } from '../render/SlopeView';
import { UIManager } from '../ui/UIManager';
import { botInput } from '../world/Bot';
import { POWERUPS, type PowerUpId } from '../world/PowerUpManager';
import { ZONES, type ZoneId } from '../world/SlopePath';
import { World } from '../world/World';
import { CFG } from './config';
import { EventBus } from './events';
import { PerformanceManager } from './PerformanceManager';
import { clamp, damp } from './rng';
import { SaveSystem } from './SaveSystem';
import { EMPTY_INPUT, type GameState, type InputFrame, type Pose, type Quality } from './types';

export interface GameOptions {
  test: boolean;        // expose hooks, no adaptive resolution
  bot: boolean;         // the scripted rider plays
  seed: number | null;  // fixed run
  autostart: boolean;
  quality: Quality | null;
  fps: boolean;
  tv?: boolean;         // the television layout, as on an Xbox
  zone?: string;        // start in this part of the mountain (`?zone=forest`), for testing
  score?: number;       // start a run with this score already (`?score=48000`), to test the finish
}

/** What each part of the mountain says as she rides into it. */
const TAGLINES: Record<ZoneId, string> = {
  summit: 'The top of the world',
  icefall: 'Mind the cracks',
  snowfield: 'Halfway down',
  forest: 'Base camp is near',
};

const pose: Pose = { x: 0, y: 0, z: 0, heading: 0 };
const MAX_STEP = 1 / 60 + 1e-4;
const mouth = new THREE.Vector3();
const onScreen = new THREE.Vector3();

/** What Pema shouts (0.2.0). */
const SHOUTS = {
  close: ["It's right behind me!", 'Go, go, go!', "Don't look back!", 'Faster!', 'Not today!'],
  surge: ["Whoa! It's surging!", "It's speeding up!", 'Here it comes!'],
  slide: ['Watch the side!', 'Snow off the bank!', 'Look out!'],
  crack: ["It's cracking!", 'The whole slope is going!'],
};

export class GameStateManager {
  state: GameState = 'boot';
  readonly events = new EventBus();
  readonly world = new World(this.events);
  readonly save = new SaveSystem();
  readonly audio = new AudioManager();
  readonly renderer: Renderer;
  readonly input: InputManager;
  readonly ui: UIManager;
  readonly assets = new Assets();
  readonly perf: PerformanceManager;
  readonly camera: CameraController;
  private slope!: SlopeView;
  private entities!: EntityViews;
  private boarder!: BoarderView;
  private avalanche!: AvalancheView;
  private effects = new Effects();
  private whiteout: HTMLDivElement;
  private whiteK = 0;
  private plumeAcc = 0;
  private skimAcc = 0;
  private lensAcc = 0;
  private blur = 0;
  private chase!: ChaseFX;
  private setFx!: SetPieceFX;
  private lanes!: LaneFX;
  private wave!: WaveFX;
  private track = new TrackFX();
  // 0.2.0, the chase: timers and memory for the feelings of being chased
  private timeScale = 1;
  private padRumbleAt = 0;
  private lastBeats = 0;
  private breathIn = 1;
  private glanceIn = 5;
  private shoutAt = -99;
  private wasDanger = false;
  private seenSlides = new Set<number>();
  private driftAcc = 0;
  private fear = 0;
  private lastLookBack = -99;
  private frameInput: InputFrame = { ...EMPTY_INPUT };
  private focus = new THREE.Vector3();
  private lastTime = 0;
  private clock = 0;          // seconds of rendered time (keeps running while paused for menu motion)
  private runSeed = 1;
  private runs = 0;
  private sprayAcc = 0;
  private overAt = 0;
  frames = 0;
  lastError = '';
  /** Running in a console's browser on a television. */
  tv = false;

  constructor(private host: HTMLElement, private opts: GameOptions) {
    const canvas = document.createElement('canvas');
    canvas.className = 'game';
    host.appendChild(canvas);
    // 0.7.0: powder from the avalanche whiting out the edges of the picture when it is right on her
    this.whiteout = document.createElement('div');
    this.whiteout.className = 'pp-whiteout';
    this.whiteout.style.cssText = 'position:absolute;inset:0;pointer-events:none;opacity:0;background:radial-gradient(ellipse 75% 70% at 50% 48%, rgba(238,244,255,0) 48%, rgba(238,244,255,0.55) 76%, rgba(244,248,255,0.95) 100%)';
    host.appendChild(this.whiteout);

    this.save.load();
    this.renderer = new Renderer(canvas);
    this.camera = new CameraController(this.renderer.camera);
    this.perf = new PerformanceManager(this.renderer);
    this.perf.adaptive = !opts.test;

    this.input = new InputManager(host);
    this.input.onFirstGesture = () => this.audio.unlock();
    // a console's browser may not let sound start on the first controller press: try again on each, except while paused
    this.input.onGesture = () => { if (this.state !== 'paused') this.audio.resume(); };
    this.input.onPause = () => this.togglePause();
    this.input.onPadNav = dir => this.ui.padNav(dir);
    this.input.onPadScroll = px => this.ui.padScroll(px);
    this.input.onDevice = () => this.ui.deviceChanged();

    this.ui = new UIManager(host, this.save, this.input, {
      play: () => this.startRun(),
      resume: () => this.resume(),
      restart: () => this.startRun(),
      toMenu: () => this.toMenu(),
      pause: () => this.pause(),
      applySettings: () => this.applySettings(),
      resetProgress: () => { this.save.reset(); },
      click: () => { this.audio.unlock(); this.audio.click(); },
      tick: () => this.audio.tick(),
      logoIn: () => this.audio.logoSting(),
    });
    this.ui.showFps = opts.fps;
    // a console's browser on a television: a bigger interface kept inside the screen's safe area, a picture of
    // at most 1080 lines, and a tip about the controller. `?tv` forces it for testing.
    this.tv = !!opts.tv || /Xbox/i.test(navigator.userAgent);
    if (this.tv) {
      this.renderer.maxLines = 1080;
      this.renderer.setQuality(this.renderer.quality);
      this.ui.setTv(true);
      this.guardBack();
    }

    window.addEventListener('resize', () => this.resize());
    window.addEventListener('orientationchange', () => this.resize());
    if ('ResizeObserver' in window) new ResizeObserver(() => this.resize()).observe(host);
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.pause(); });
    window.addEventListener('blur', () => this.pause());
    // Enter starts or restarts from the keyboard
    window.addEventListener('keydown', e => {
      if (e.code !== 'Enter' && e.code !== 'NumpadEnter') return;
      if (e.defaultPrevented || this.input.captureKey || this.input.typing || this.ui.panelOpen || this.input.padJustActed) return;
      if (this.state === 'menu' || ((this.state === 'gameover' || this.state === 'complete') && performance.now() - this.overAt > 600)) { e.preventDefault(); this.audio.unlock(); this.audio.click(); this.startRun(); }
      else if (this.state === 'paused') { e.preventDefault(); this.resume(); }
    });
  }

  /** Load the art and models, build the scene, then show the title screen. */
  async boot(): Promise<void> {
    this.resize();
    await this.assets.load();
    this.renderer.build(this.assets.art);
    this.renderer.setRange(this.assets.part('PP_Range'), ['PP_Cloud_A', 'PP_Cloud_B', 'PP_Cloud_C'].map(n => this.assets.part(n)));
    const m = this.renderer.materials;
    this.slope = new SlopeView(m, this.assets);
    this.entities = new EntityViews(m, this.assets);
    this.boarder = new BoarderView(this.assets, m);
    this.avalanche = new AvalancheView(this.assets.art, this.assets);
    this.chase = new ChaseFX(m, this.assets);
    this.setFx = new SetPieceFX(m, this.assets);
    this.lanes = new LaneFX();
    this.wave = new WaveFX(this.assets.art, this.assets);
    this.renderer.scene.add(this.slope.group, this.entities.group, this.boarder.root, this.avalanche.group, this.effects.group, this.chase.group, this.lanes.group, this.wave.group, this.track.group, this.setFx.group);
    this.wireEvents();
    this.applySettings();
    this.world.reset(this.opts.seed ?? 7, 'attract', 'summit');
    this.state = 'menu';
    this.camera.menuMode = true;
    this.boarder.menu = true;
    this.ui.show('menu');
    this.lastTime = performance.now();
    requestAnimationFrame(now => this.loop(now));
    if (this.opts.autostart) this.startRun();
  }

  // ------------------------------------------------------------------ states
  startRun(): void {
    this.runs++;
    this.runSeed = this.opts.seed ?? ((Date.now() ^ (this.runs * 7919)) >>> 0) % 1000000 + 1;
    const zone = this.opts.zone && this.opts.zone in ZONES ? this.opts.zone as ZoneId : null;
    this.world.reset(this.runSeed, 'run', zone);
    if (this.opts.score) this.world.score.score = this.opts.score;
    this.boarder.reset();
    this.boarder.menu = false;
    this.boarder.cue('start');
    this.camera.menuMode = false;
    this.camera.snap();
    this.seenSlides.clear(); this.wasDanger = false; this.shoutAt = -99; this.fear = 0; this.lastLookBack = -99; this.timeScale = 1;
    this.input.clear();
    this.input.enabled = true;
    this.state = 'playing';
    this.ui.startRun();
    this.ui.show('playing');
    this.audio.resume();
    this.audio.dropIn();
    this.ui.banner(ZONES[this.world.zone].name, TAGLINES[this.world.zone]);
  }

  pause(): void {
    if (this.state !== 'playing') return;
    this.state = 'paused';
    this.input.enabled = false;
    this.input.clear();
    this.ui.show('paused');
    this.audio.suspend();
  }

  resume(): void {
    if (this.state !== 'paused') return;
    this.state = 'playing';
    this.input.clear();
    this.input.enabled = true;
    this.ui.show('playing');
    this.audio.resume();
    this.lastTime = performance.now();
  }

  togglePause(): void {
    if (this.ui.panelOpen) { this.ui.closePanel(); return; }
    if (this.state === 'playing') this.pause();
    else if (this.state === 'paused') this.resume();
  }

  toMenu(): void {
    this.input.enabled = false;
    this.world.reset(this.opts.seed ?? 7, 'attract', 'summit');
    this.boarder.reset();
    this.boarder.menu = true;
    this.camera.menuMode = true;
    this.state = 'menu';
    this.ui.show('menu');
    this.audio.resume();
  }

  /** The run is over: down (`completed` false) or over the line at base camp. */
  private endRun(completed: boolean, caught = false): void {
    const sc = this.world.score;
    const result = {
      score: Math.floor(sc.score), distance: Math.floor(sc.distance), coins: sc.coins, tricks: sc.tricks, multiplier: sc.bestMultiplier,
      topSpeed: sc.topSpeed, smashes: sc.smashes, completed, time: this.world.runTime, caught,
    };
    const rank = this.save.rankFor(result.score);
    const entry = rank ? this.save.addScore(this.save.data.settings.name || 'AAA', result) : null;
    const records = this.save.recordRun(result);
    this.input.enabled = false;
    this.state = completed ? 'complete' : 'gameover';
    this.overAt = performance.now();
    this.ui.gameOver(result, records, entry ? { rank, entry } : null);
    this.ui.show('gameover');
    this.state = completed ? 'complete' : 'gameover';
    if (rank || (records.newBestScore && this.save.data.totals.runs > 1)) this.audio.newBest();
  }

  applySettings(): void {
    const s = this.save.data.settings;
    this.audio.setEnabled(s.sound);
    this.audio.musicOn = s.music;
    this.audio.musicQuiet = s.musicQuiet;
    this.camera.tremble = s.speedFx;
    this.renderer.post.enabled = s.speedFx;
    this.input.vibrate = s.vibration !== false;
    this.ui.setSpeedFx(s.speedFx);
    this.input.bindings = s.bindings;
    this.input.swipeSensitivity = s.swipe;
    const mobile = matchMedia('(pointer: coarse)').matches;
    // the Xbox One generation is far weaker than its browser's name suggests: Auto starts it on Low
    const old = /Xbox One/i.test(navigator.userAgent);
    const q: Quality = this.opts.quality ?? (s.quality === 'auto' ? (old ? 'low' : mobile && !this.tv ? 'medium' : 'high') : s.quality);
    if (q !== this.renderer.quality) this.renderer.setQuality(q);
    const shadows = q === 'high';
    if (this.slope) this.slope.shadows = shadows;
    if (this.entities && this.entities.shadows !== shadows) this.entities.setShadows(shadows);
    // fewer falling flakes on the weakest machines
    this.effects.enabled = true;
  }

  private resize(): void {
    const w = Math.max(1, this.host.clientWidth), h = Math.max(1, this.host.clientHeight);
    this.renderer.resize(w, h);
  }

  // ------------------------------------------------------------------ events
  private wireEvents(): void {
    const ev = this.events, a = this.audio, fx = this.effects, w = this.world;
    const at = (s: number, x: number, y: number) => w.path.pose(s, x, y, pose);
    const buzz = (ms: number) => { if (this.save.data.settings.vibration === false) return; try { navigator.vibrate?.(ms); } catch { /* not supported */ } };
    const pad = this.input;
    const say = (list: string[], gap = 5) => {
      if (this.state !== 'playing' || !w.player.alive || this.clock - this.shoutAt < gap) return;
      this.shoutAt = this.clock;
      this.ui.shout(list[Math.floor(Math.random() * list.length)]);
    };
    // the avalanche swallows what she has passed: a piece of it comes tumbling down the bank past her
    this.entities.onSwallow = ob => {
      if (this.state !== 'playing') return;
      this.chase.fling(w, ob.def.id === 'slide' || ob.def.id === 'powder' || ob.def.id === 'kicker' || ob.def.id === 'crevasse' ? null : ob.def.id, ob.s, ob.x || (Math.random() < 0.5 ? -1 : 1));
    };
    this.chase.onCrack = () => {
      if (this.state !== 'playing') return;
      a.crack(); this.camera.jolt(0.06); pad.rumble(0.2, 0.6, 140);
      if (Math.random() < 0.35) say(SHOUTS.crack, 6);
    };
    this.chase.onSlab = () => { if (this.state === 'playing') a.slab(); };

    // 0.9.0 set pieces: what Pema shouts, the sounds, the camera
    const yell = (text: string) => { if (this.state !== 'playing' || !w.player.alive) return; this.shoutAt = this.clock; this.ui.shout(text); };
    this.setFx.onImpact = (kind, amount) => {
      if (this.state !== 'playing') return;
      this.camera.jolt(amount); pad.rumble(amount, amount * 1.4, 260); buzz(60);
      if (kind === 'pine') a.smash(); else a.crack();
    };
    ev.on('setPiece', e => {
      if (e.kind === 'crevasse') {
        if (e.phase === 'warn') { a.crack(); yell("The ground's splitting!"); }
        if (e.phase === 'go') { this.ui.popup('JUMP THE CREVASSE!', 'bad'); a.slab(); pad.rumble(0.5, 0.8, 500); }
        if (e.phase === 'done') yell('Made it!');
      } else if (e.kind === 'bridge') {
        if (e.phase === 'warn') { yell('Ice bridge! Stay in the middle!'); this.ui.popup('STAY IN THE MIDDLE', 'info'); a.crack(); }
        if (e.phase === 'done') {
          a.slab(); this.camera.jolt(0.3); pad.rumble(0.9, 0.9, 700);
          if (this.clock - this.lastLookBack > 4) { this.lastLookBack = this.clock; this.camera.lookBack(1.8); this.boarder.glanceBack(1.3); }
          yell("It's falling in behind me!");
        }
      } else if (e.kind === 'slides') {
        if (e.phase === 'warn') { yell('Both sides! Middle!'); this.ui.popup('MIDDLE LANE!', 'bad'); a.slide(); }
        if (e.phase === 'go') a.slide();
      } else if (e.kind === 'pine') {
        if (e.phase === 'warn') { a.crack(); yell('That tree is coming down!'); }
        if (e.phase === 'go') { a.crack(); this.ui.popup('JUMP THE TREE!', 'bad'); yell('Timber!'); }
      }
    });

    ev.on('coin', e => { a.coin(e.streak); if (e.streak > 0 && e.streak % 10 === 0) this.boarder.cue('pump'); at(e.s, e.x, e.y); fx.stars3(pose.x, pose.y, pose.z, 3, 2); });
    ev.on('jump', e => { a.jump(e.ramp); this.boarder.cue('pop'); if (e.ramp) a.flip(); this.ui.noteAction('jump'); const p = w.player; at(p.s, p.x, 0.1); fx.snow(pose.x, pose.y, pose.z, 10, 2.2, 2.2, 0.5); });
    ev.on('land', e => {
      a.land(e.hard);
      if (e.hard) this.boarder.cue('hardLand');
      if (w.mode === 'run') this.track.land(w, e.hard);
      const p = w.player; at(p.s, p.x, 0.1);
      fx.snow(pose.x, pose.y, pose.z, e.hard ? 26 : 14, e.hard ? 4 : 2.8, 2.4, 0.6);
      if (e.hard) this.camera.jolt(0.18);
    });
    ev.on('laneChange', e => {
      a.lane(); this.ui.noteAction('lane');
      // a fan of snow off the edge as she carves across
      const p = w.player; at(p.s, p.x - e.dir * 0.4, 0.1);
      fx.snow(pose.x, pose.y, pose.z, 12, 2.6, 2.4, 0.55);
      // 0.7.0: and a plume off the edge, thrown out to the outside of the carve, lit by the sun
      const fX = Math.sin(pose.heading), fZ = -Math.cos(pose.heading), rX = Math.cos(pose.heading), rZ = Math.sin(pose.heading);
      for (let i = 0; i < 28; i++) {
        const out = -e.dir * (3 + Math.random() * 4), on = p.speed * (0.45 + Math.random() * 0.35);
        fx.plume(pose.x, pose.y + 0.05, pose.z, fX * on + rX * out, 1.2 + Math.random() * 2.2, fZ * on + rZ * out, 0.5 + Math.random() * 0.4);
      }
    });
    ev.on('crouch', () => { a.crouch(); this.ui.noteAction('crouch'); });
    ev.on('hit', e => {
      a.hit(); this.camera.jolt(0.35); this.ui.hurt(); buzz(70); pad.rumble(0.8, 0.8, 220);
      const p = w.player; at(p.s + 0.8, p.x, 0.9);
      fx.snow(pose.x, pose.y, pose.z, 30, 5, 3.5, 0.7);
      fx.stars3(pose.x, pose.y + 0.6, pose.z, 5, 2.6);
      if (e.hearts > 0) this.ui.popup(e.hearts === 1 ? 'Last chance!' : 'Ouch!', 'bad');
    });
    ev.on('crash', e => {
      if (e.kind === 'avalanche') { a.buried(); this.camera.jolt(0.6); buzz(300); pad.rumble(1, 1, 900); }
      else { a.crash(); this.camera.jolt(0.5); buzz(180); }
      const p = w.player; at(p.s, p.x, 0.5);
      fx.snow(pose.x, pose.y, pose.z, 60, 6, 4, 1.0);
    });
    ev.on('trick', e => { a.trick(e.points); const p = w.player; at(p.s, p.x, p.y + 1); fx.stars3(pose.x, pose.y, pose.z, 6, 2.8); });
    ev.on('trickFail', () => { a.trickFail(); this.ui.popup('Trick missed', 'bad'); });
    ev.on('nearMiss', () => {
      a.nearMiss(); this.boarder.cue('flinch');
      // 0.7.0: the rush of it: the camera is shoved away from what she just missed, a puff of snow off it, a whoosh
      const p = w.player;
      let near = null as null | { x: number; s: number }, best = 6;
      for (const o of w.obstacles.active) { const d = Math.abs(o.s - p.s); if (d < best && o.def.id !== 'slide') { best = d; near = o; } }
      const side = near ? (near.x >= p.x ? 1 : -1) : (Math.random() < 0.5 ? -1 : 1);
      this.camera.nudge(-side, 5);
      a.whoosh(true);
      at(p.s + 0.6, p.x + side * 0.9, 0.4);
      fx.snow(pose.x, pose.y, pose.z, 16, 3.2, 2.6, 0.6);
    });
    ev.on('cleanHop', () => a.cleanHop());
    ev.on('combo', e => { if (e.multiplier > 1) { a.combo(e.multiplier); this.boarder.cue('cheer'); } });
    ev.on('comboLost', () => a.comboLost());
    ev.on('powder', e => {
      a.powder();
      at(e.s, e.x, 0.2);
      fx.snow(pose.x, pose.y, pose.z, 34, 3.6, 4.2, 0.9);
    });
    ev.on('popup', e => this.ui.popup(e.text, e.tone));
    ev.on('powerup', e => {
      a.powerup(e.kind); buzz(40);
      this.camera.jolt(e.kind === 'rush' ? 0.3 : 0.12);
      if (e.kind === 'rush') this.camera.kick(10);
      const p = w.player; at(p.s, p.x, p.y + 1);
      fx.stars3(pose.x, pose.y, pose.z, 12, 3.4, POWERUPS[e.kind as PowerUpId].colour);
    });
    ev.on('powerupEnd', e => a.powerupEnd(e.kind));
    ev.on('smash', e => {
      a.smash(); this.camera.jolt(0.32); buzz(50);
      at(e.s, e.x, e.y);
      fx.snow(pose.x, pose.y, pose.z, 36, 7, 5, 0.8);
      fx.stars3(pose.x, pose.y, pose.z, 6, 3.2);
    });
    ev.on('shieldBreak', () => {
      a.shieldBreak(); this.camera.jolt(0.3); buzz(60);
      const p = w.player; at(p.s, p.x, p.y + 1);
      fx.stars3(pose.x, pose.y, pose.z, 10, 3.6, POWERUPS.shield.colour);
    });
    ev.on('whoosh', e => a.whoosh(e.big));
    ev.on('yak', () => a.yak());
    ev.on('heart', () => { a.cleanHop(); this.ui.popup('New stretch: +1 heart', 'good'); });
    ev.on('surge', () => {
      a.surge(); this.camera.jolt(0.25); buzz(120); pad.rumble(1, 0.7, 700);
      this.camera.kick(6);
      // swing round to see it break over the ridge behind her (not more than once every 12 s), she glances back
      if (this.state === 'playing' && w.player.alive && this.clock - this.lastLookBack > 12) {
        this.lastLookBack = this.clock;
        this.camera.lookBack(1.7);
        this.boarder.glanceBack(1.3);
      }
      for (let i = 0; i < 3; i++) this.chase.fling(w, null);
      say(SHOUTS.surge, 2);
    });
    ev.on('caught', () => { this.ui.popup('The avalanche got you!', 'bad'); });
    ev.on('zone', e => {
      if (this.state !== 'playing') return;
      this.ui.banner(e.name, TAGLINES[e.id as ZoneId] ?? '');
      a.arrive();
    });
    ev.on('homeStretch', () => { this.ui.banner('Base camp ahead', 'Bring it home!'); a.arrive(); });
    ev.on('finish', () => {
      a.finish(); buzz(200);
      const p = w.player; at(p.s + 2, 0, 3);
      fx.stars3(pose.x, pose.y, pose.z, 30, 5);
      setTimeout(() => { if (this.state === 'playing' && w.mode === 'won') this.endRun(true); }, 2600);
    });
    ev.on('runEnd', e => this.endRun(false, e.caught));
  }

  // ------------------------------------------------------------------ loop
  private loop(now: number): void {
    requestAnimationFrame(t => this.loop(t));
    try { this.tick(now); }
    catch (err) {
      // never let one bad frame freeze the game silently
      const msg = String((err as Error)?.stack ?? err);
      if (msg !== this.lastError) { this.lastError = msg; console.error(err); }
    }
  }

  /** A yaw for her head towards the nearest power-up or coin 3 to 18 m ahead (0 if nothing). */
  private lookTarget(): number {
    const w = this.world, p = w.player;
    let best = Infinity, dx = 0, ds = 0;
    for (const u of w.powerups.pickups) {
      const d = u.s - p.s;
      if (d > 3 && d < 22 && d - 8 < best) { best = d - 8; dx = u.x - p.x; ds = d; }
    }
    for (const c of w.coins.active) {
      const d = c.s - p.s;
      if (d > 3 && d < 18 && d < best && Math.abs(c.x - p.x) > 0.8) { best = d; dx = c.x - p.x; ds = d; }
    }
    return best === Infinity ? 0 : -Math.atan2(dx, ds) * 1.3;
  }

  /**
   * The chase (0.2.0): everything that says the avalanche is coming, each frame. `close` 0..1, `running` = a live
   * run with her on her board, (`fwdX`, `fwdZ`) the way down the run here.
   */
  private chaseFeel(real: number, close: number, running: boolean, fwdX: number, fwdZ: number): void {
    const w = this.world, p = w.player, fx = this.effects;
    this.fear = damp(this.fear, running ? close : 0, 3, real);
    this.boarder.fear = this.fear;
    this.chase.update(real * this.timeScale, w, close, running);
    this.lanes.update(real, w, this.state === 'playing' && w.mode === 'run');

    // spindrift: clouds of powder blown down the mountain ahead of the wave, overtaking her
    if (running) {
      this.driftAcc += real * (8 + close * close * 80);
      while (this.driftAcc >= 1) {
        this.driftAcc -= 1;
        const side = (Math.random() - 0.5) * 22;
        w.path.pose(p.s - 4 - Math.random() * 8, side, 0.4 + Math.random() * 3.2, pose);
        const v = p.speed + 3 + close * 7 + Math.random() * 3;
        fx.drift(pose.x, pose.y, pose.z, fwdX * v, 0.3, fwdZ * v, 2 + Math.random(), 1);
      }
    }
    this.avalancheLook(real, close, running);
    // the far end of the mountain mists over as the snow cloud catches up
    const fog = this.renderer.scene.fog as THREE.Fog | null;
    if (fog) { fog.near = CFG.fog.near - this.fear * 70; fog.far = CFG.fog.far - this.fear * 250; }

    if (!running) { this.ui.slideWarn(0); this.ui.placeShout(null, 0); return; }

    // the controller shakes with the ground, harder the closer it is; a heartbeat thumps through it too
    const now = performance.now();
    if (close > 0.3 && now > this.padRumbleAt) { this.padRumbleAt = now + 260; this.input.rumble(close * close * 0.55, close * 0.4, 300); }
    if (this.audio.heartbeats !== this.lastBeats) {
      this.lastBeats = this.audio.heartbeats;
      this.input.rumble(0.6, 0.15, 90);
      if (this.save.data.settings.vibration !== false) { try { navigator.vibrate?.([28, 170, 18]); } catch { /* not supported */ } }
    }

    // side slides: a warning arrow and a roar off the bank as one comes into view; snow pouring in all the while
    let warnSide = 0;
    for (const ob of w.obstacles.active) {
      if (ob.def.id !== 'slide' || ob.sEnd < p.s - 2 || ob.sStart > p.s + 75) continue;
      const side = ob.x < 0 ? -1 : 1;
      if (ob.sStart > p.s + 4 && ob.sStart < p.s + 55) warnSide = side;
      if (!this.seenSlides.has(ob.id)) {
        this.seenSlides.add(ob.id);
        this.audio.slide();
        if (Math.abs(p.x - ob.x) < 1.5 && Math.random() < 0.6) this.ui.shout(SHOUTS.slide[Math.floor(Math.random() * SHOUTS.slide.length)]);
      }
      if (Math.random() < real * 30) {
        w.path.pose(ob.sStart + Math.random() * ob.def.length, side * (CFG.slope.piste + 0.5 + Math.random() * 3), 1.5 + Math.random() * 2, pose);
        fx.snow(pose.x, pose.y, pose.z, 2, 1.2, 1.2, 0.9, -side * Math.cos(pose.heading) * 4, -side * Math.sin(pose.heading) * 4);
      }
    }
    this.ui.slideWarn(warnSide);

    // Pema: glances back now and then when it is close, shouts as it closes in, and her breath shows in the cold
    this.glanceIn -= real;
    // she looks back more often the closer it gets (0.4.0)
    if (this.glanceIn <= 0) { if (close > 0.25) this.boarder.glanceBack(0.7 + close * 0.5); this.glanceIn = 3.2 + Math.random() * 3.5 - close * 2.2; }
    const danger = w.gap < CFG.avalanche.warn;
    if (danger && !this.wasDanger) {
      this.shoutAt = Math.min(this.shoutAt, this.clock - 7);
      if (this.clock - this.shoutAt >= 6) { this.shoutAt = this.clock; this.ui.shout(SHOUTS.close[Math.floor(Math.random() * SHOUTS.close.length)]); }
    }
    this.wasDanger = danger;
    this.breathIn -= real;
    if (this.breathIn <= 0) {
      this.breathIn = 1.2 - close * 0.6 + Math.random() * 0.2;
      this.boarder.mouth(mouth);
      fx.puff(mouth.x, mouth.y, mouth.z, fwdX * p.speed * 0.85, fwdZ * p.speed * 0.85);
    }
    // keep her speech bubble by her head
    this.boarder.mouth(mouth);
    mouth.y += 0.35;
    mouth.project(this.renderer.camera);
    const W = this.host.clientWidth, H = this.host.clientHeight;
    this.ui.placeShout(mouth.z < 1 ? (mouth.x + 1) / 2 * W + 14 : null, (1 - mouth.y) / 2 * H - 6);
  }

  /**
   * 0.7.0 speed: the plume of powder off the board (bigger the faster she goes, thrown to the outside of a carve)
   * and loose snow skimming over the surface in streams that slide past under her.
   */
  private speedFeel(real: number, fwdX: number, fwdZ: number, turbo: boolean): void {
    const w = this.world, p = w.player, fx = this.effects;
    const rX = -fwdZ, rZ = fwdX;
    const t = clamp((p.speed - 8) / (CFG.speed.max - 8), 0, 1);
    this.plumeAcc += real * (6 + t * 40 + Math.abs(p.vx) * 14 + (turbo ? 25 : 0));
    while (this.plumeAcc >= 1) {
      this.plumeAcc -= 1;
      const side = Math.abs(p.vx) > 0.4 ? -Math.sign(p.vx) : Math.random() < 0.5 ? -1 : 1;
      w.path.pose(p.s - 0.7, p.x + side * 0.3, 0.06, pose);
      // thrown out sideways and low, falling back behind her into a tail (never over her)
      const out = side * (1.4 + Math.random() * 1.8 + Math.abs(p.vx) * 0.9), on = p.speed * (0.5 + Math.random() * 0.25);
      fx.plume(pose.x, pose.y, pose.z, fwdX * on + rX * out, 0.5 + t * 1.1 + Math.random() * 0.7, fwdZ * on + rZ * out, 0.4 + t * 0.3);
    }
    this.skimAcc += real * (14 + t * 46);
    while (this.skimAcc >= 1) {
      this.skimAcc -= 1;
      const k = Math.floor(Math.random() * 4), ahead = 3 + Math.random() * 22, s = p.s + ahead;
      // four wandering streams across the run
      const x = Math.sin(s * 0.045 + k * 1.9) * 4.5 + (k - 1.5) * 1.6 + (Math.random() - 0.5) * 0.7;
      w.path.pose(s, x, 0.07, pose);
      const v = p.speed * 0.22, wind = 1.2;
      fx.skim(pose.x, pose.y, pose.z, fwdX * v + rX * wind, fwdZ * v + rZ * wind, 1 + Math.random() * 0.6);
    }
  }

  /**
   * 0.7.0 avalanche: its shadow spreading ahead of it, the air blast bending the scenery, powder overtaking the
   * camera and whiting out the edges of the picture, and the edge blur in Rush and surges.
   */
  private avalancheLook(real: number, close: number, running: boolean): void {
    const w = this.world, p = w.player, fx = this.effects, av = w.avalanche;
    const live = running || this.state === 'menu' || (this.state === 'gameover' && w.mode === 'run');
    w.path.pose(av.s, 0, 0, pose);
    ATMOS.uAvPos.value.set(pose.x, pose.y, pose.z);
    ATMOS.uAvFwd.value.set(Math.sin(pose.heading), 0, -Math.cos(pose.heading));
    // it reaches her at about the gap where the screen edges start to fill with snow (CFG.avalanche.warn)
    ATMOS.uAvReach.value = 4 + close * 34 + av.surging * 10;
    ATMOS.uAvDark.value = damp(ATMOS.uAvDark.value, live && w.mode !== 'attract' || this.state === 'menu' ? (this.state === 'menu' ? 0.3 : clamp(0.15 + close * 0.7, 0, 0.85)) : 0, 2, real);
    ATMOS.uBlast.value = damp(ATMOS.uBlast.value, live ? clamp(0.35 + close * 0.65 + av.surging * 0.5, 0, 1) : 0, 3, real);
    ATMOS.uTime.value = this.clock;
    ATMOS.uGlint.value = this.renderer.quality === 'low' ? 0 : 1;

    // powder overtaking her: when it is close, fine snow blows past the camera into the picture
    const cam = this.renderer.camera.position;
    if (running && close > 0.5) {
      this.lensAcc += real * (close - 0.5) * (close - 0.5) * 240;
      while (this.lensAcc >= 1) {
        this.lensAcc -= 1;
        w.path.pose(this.camera.chaseS - 1.5 - Math.random() * 2, p.x * 0.6 + (Math.random() < 0.5 ? -1 : 1) * (1.2 + Math.random() * 3), 0, pose);
        const y = cam.y - 1.2 + Math.random() * 2.6;
        const fwdX = Math.sin(pose.heading), fwdZ = -Math.cos(pose.heading), v = p.speed + 4 + Math.random() * 5;
        fx.drift(pose.x, y, pose.z, fwdX * v, 0.2, fwdZ * v, 1.3 + Math.random() * 0.6, 0.7);
      }
    }
    const white = running ? clamp((close - 0.62) / 0.38, 0, 1) : 0;
    this.whiteK = damp(this.whiteK, white * (0.75 + Math.sin(this.clock * 7.3) * 0.12 + Math.sin(this.clock * 3.1) * 0.13) + av.surging * 0.25 * (running ? 1 : 0), 4, real);
    this.whiteout.style.opacity = this.whiteK.toFixed(3);

    // edge blur: Rush and surges (Settings > Speed effects turns it off)
    const rush = w.powerups.has('rush') && p.alive && this.state === 'playing';
    this.blur = damp(this.blur, (rush ? 0.85 : 0) + (running ? av.surging * 0.9 : 0), 5, real);
    this.renderer.post.amount = this.blur;
    if (this.blur > 0.02) {
      w.path.pose(p.s, p.x, 0.9, pose);
      onScreen.set(pose.x, pose.y, pose.z).project(this.renderer.camera);
      this.renderer.post.centre.set(clamp((onScreen.x + 1) / 2, 0.2, 0.8), clamp((onScreen.y + 1) / 2, 0.2, 0.8));
    }
  }

  /**
   * In Edge on Xbox the B button means "back" until the player chooses "Use game controls", and going back would
   * leave the game. One extra history entry absorbs it: the page stays, and B closes a panel or pauses instead.
   */
  private guardBack(): void {
    try {
      history.pushState({ powderPanic: 1 }, '');
      window.addEventListener('popstate', () => {
        try { history.pushState({ powderPanic: 1 }, ''); } catch { /* not allowed here: nothing to guard */ }
        if (this.state === 'playing') this.pause(); else this.ui.padNav('back');
      });
    } catch { /* a sandboxed page cannot touch history */ }
  }

  private tick(now: number): void {
    this.input.pollPad(now);
    const real = clamp((now - this.lastTime) / 1000, 0, 0.1);
    this.lastTime = now;
    this.clock += real;
    const w = this.world, p = w.player;

    if (this.state !== 'paused' && this.state !== 'boot') {
      // a look back slows the world while the camera is turned away from what is coming
      this.timeScale = 1 - 0.6 * this.camera.lookBackAmount;
      const sim = real * this.timeScale;
      const steps = Math.max(1, Math.ceil(sim / MAX_STEP));
      const dt = sim / steps;
      for (let i = 0; i < steps; i++) {
        let inp: InputFrame = EMPTY_INPUT;
        if (this.state === 'playing') {
          inp = this.input.frame(this.frameInput);
          if (this.opts.bot) inp = botInput(w, this.frameInput);
        }
        w.step(dt, inp);
      }

      // ---- views follow the simulation
      this.slope.sync(w);
      this.entities.sync(w, this.clock);
      this.setFx.update(real * this.timeScale, w, this.effects);
      w.path.pose(p.s, p.x, 0, pose);
      const turbo = w.powerups.has('rush') && p.alive;
      // where her eyes go: the nearest power-up or coin coming up (0.4.0)
      this.boarder.lookTo = this.state === 'playing' ? this.lookTarget() : 0;
      this.boarder.update(p, pose, w.path.gradeAt(p.s), real, this.clock, w.powerups.has('shield'), turbo, w.powerups.has('magnet'));
      this.focus.set(pose.x, pose.y, pose.z);
      const fwdX = Math.sin(pose.heading), fwdZ = -Math.cos(pose.heading);
      // snow off the board's edge while she rides, more when she is fast, carving or on turbo wax
      const riding = (this.state === 'playing' || this.state === 'menu') && p.alive && p.grounded && p.speed > 4;
      if (riding) {
        this.sprayAcc += real * (10 + p.speed * 0.9 + Math.abs(p.vx) * 6 + (turbo ? 30 : 0));
        while (this.sprayAcc >= 1) {
          this.sprayAcc -= 1;
          w.path.pose(p.s - 0.6, p.x + (Math.random() - 0.5) * 0.6, 0.12, pose);
          this.effects.snow(pose.x, pose.y, pose.z, 1, 1.4, 1.7, 0.5, -fwdX * p.speed * 0.15, -fwdZ * p.speed * 0.15);
        }
      }
      if (turbo && Math.random() < 0.5) { w.path.pose(p.s - 0.8, p.x, 0.5, pose); this.effects.stars3(pose.x, pose.y, pose.z, 1, 1.2, 0xffb24a); }
      if (riding) this.speedFeel(real, fwdX, fwdZ, turbo);
      // the avalanche: heavier snow in the air, the roar, a shake when it is right behind
      const close = w.mode === 'run' ? clamp(1 - w.gap / (CFG.avalanche.rest * 1.4), 0, 1) : this.state === 'menu' ? 0.35 : 0;
      this.effects.snowfall = 0.3 + close * 0.7;
      const running = this.state === 'playing' && w.mode === 'run' && p.alive;
      if (running && w.gap < CFG.avalanche.warn) this.camera.jolt(0.012 * (1 - w.gap / CFG.avalanche.warn));
      // a ground tremor well before that (Settings > Speed effects off keeps it to the knocks)
      if (running && this.camera.tremble && close > 0.25) this.camera.jolt(0.0035 * (close - 0.25));
      this.chaseFeel(real, close, running, fwdX, fwdZ);
      this.avalanche.update(w, this.clock, running && this.camera.lookBackAmount < 0.05 ? this.camera.chaseS - 0.5 : Infinity);
      w.path.pose(this.camera.chaseS, 0, 0, pose);
      this.wave.update(real * this.timeScale, this.clock, w, this.camera.chaseS, this.renderer.camera.position.y - pose.y, this.camera.lookBackAmount, running || (this.state === 'gameover' && w.mode === 'run'), this.effects);
      this.camera.lift = running ? this.wave.k : 0;
      this.slope.bury(w.mode === 'attract' ? -Infinity : w.avalanche.s);
      this.track.update(w, w.mode !== 'attract' || this.state === 'menu');
      this.camera.update(real, w, this.clock);
      this.ui.lookBack(this.camera.lookBackAmount);
      const cam = this.renderer.camera.position;
      this.effects.update(real, cam, fwdX, fwdZ, p.speed);
      this.renderer.update(this.focus);
      if (this.state === 'playing' || this.state === 'gameover' || this.state === 'complete') this.ui.update(w);
      const speedT = clamp((p.speed - 6) / (CFG.speed.max - 6), 0, 1);
      this.audio.update(speedT, p.grounded, this.state === 'playing' && p.alive, turbo);
      this.audio.setRumble(this.state === 'playing' ? close : this.state === 'menu' ? 0.25 : 0);
    }

    this.renderer.render();
    this.frames++;
    this.perf.frame(real);
    if (this.opts.fps && this.frames % 20 === 0) {
      this.ui.setFps(`${this.perf.fps} fps  ${this.perf.frameMs.toFixed(1)} ms\n${this.perf.drawCalls} calls  ${(this.perf.triangles / 1000).toFixed(0)}k tris  x${this.renderer.pixelRatio.toFixed(2)}`);
    }
  }
}
