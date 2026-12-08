import { CHIME_LEVEL, CHIME_RATE, menuChime, menuTick } from './chimes';
import { RECORDINGS, REC_INFO, recordingBytes } from './recordings';

// Audio manager (from Rush Hour). Every sound in the prototype is synthesised with Web Audio so
// the build needs no audio files. These are TEMPORARY placeholder sounds; the
// API (one method per game event) is what recorded effects and music will plug
// into later. Browsers only allow sound after a touch or key press, so
// `unlock()` is called from the first gesture.
//
// Music is a recorded track (assets/audio, see ASSET_MANIFEST.md) that loops
// on a bar line. It is handed over as bytes by `setTrack()` and decoded once
// the audio context exists. It plays quietly on the menus, at full level in a
// run and a little faster during a rush.
//
// Until the track has decoded (or if it cannot be decoded) the old driving
// beat plays instead: a small step sequencer (kick, snare, hat, bass, a lead
// line at speed) whose tempo follows the bike. That beat is a TEMPORARY
// placeholder and only a fallback now.

/** Music level in a run and on the menus (the track is mastered loud, so these are low). */
const TRACK_RUN = 0.32, TRACK_IDLE = 0.17, TRACK_QUIET = 0.45;

// One bar of sixteenth notes. Bass notes are semitones above A1 (55 Hz); -1 = rest. The lead keeps to a
// pentatonic scale, for the mountains (TEMPORARY music, like the effects: a track can be bought later).
const BASS = [0, -1, 0, 12, -1, 0, -1, 7, 0, -1, 0, 12, -1, 7, 10, 12];
const BAR_ROOTS = [0, 0, -5, -2];                 // A, A, E, G
const LEAD = [12, -1, 15, 17, 19, -1, 22, -1, 24, -1, 22, 19, -1, 17, 15, -1];

export class AudioManager {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private wind: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private tyre: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private lastCoin = 0;
  private music: GainNode | null = null;
  private bassFilter: BiquadFilterNode | null = null;
  private nextStep = 0;
  private step = 0;
  private lastWhoosh = 0;
  private lastHorn = 0;
  private lastShout = 0;
  private trackData: ArrayBuffer | null = null;
  private trackLoop = 0;
  private trackBuf: AudioBuffer | null = null;
  private trackSrc: AudioBufferSourceNode | null = null;
  private trackGain: GainNode | null = null;
  private trackOffAt = 0;
  /** Where the recorded track loops, in seconds (for tests and the handoff notes). */
  loopStart = 0;
  loopEnd = 0;
  /** 'none' = no track given, 'waiting' = waiting for the first touch, then 'decoding', 'ready' or 'failed'. */
  trackState: 'none' | 'waiting' | 'decoding' | 'ready' | 'failed' = 'none';
  /** How many times the track has been started (for tests). */
  trackStarts = 0;
  enabled = true;
  musicOn = true;
  musicQuiet = false;
  available = true;

  /** Create (or resume) the audio context. Safe to call many times. */
  unlock(): void {
    if (!this.available) return;
    try {
      if (!this.ctx) {
        const AC: typeof AudioContext | undefined = window.AudioContext ?? (window as any).webkitAudioContext;
        if (!AC) { this.available = false; return; }
        this.ctx = new AC();
        this.master = this.ctx.createGain();
        this.master.gain.value = this.enabled ? 0.9 : 0;
        const comp = this.ctx.createDynamicsCompressor();
        this.master.connect(comp); comp.connect(this.ctx.destination);
        this.music = this.ctx.createGain();
        this.music.gain.value = 0;
        this.bassFilter = this.ctx.createBiquadFilter();
        this.bassFilter.type = 'lowpass'; this.bassFilter.frequency.value = 520; this.bassFilter.Q.value = 4;
        this.bassFilter.connect(this.music);
        // the music goes through a low-pass that closes as the avalanche closes in (0.2.0): its roar drowns it
        this.muffle = this.ctx.createBiquadFilter();
        this.muffle.type = 'lowpass'; this.muffle.frequency.value = 18000; this.muffle.Q.value = 0.7;
        this.muffle.connect(this.master);
        this.music.connect(this.muffle);
        this.noise = this.makeNoise();
        this.startLoops();
        this.decodeTrack();
        this.loadRecordings();
      }
      if (this.ctx.state === 'suspended') void this.ctx.resume();
    } catch { this.available = false; }
  }

  setEnabled(on: boolean): void {
    this.enabled = on;
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(on ? 0.9 : 0, this.ctx.currentTime, 0.03);
  }

  /**
   * Hand over the recorded music as file bytes. `loopSeconds` is the length of
   * the part that repeats, counted from the first beat (0 = the whole file).
   */
  setTrack(data: ArrayBuffer, loopSeconds = 0): void {
    this.trackData = data; this.trackLoop = loopSeconds;
    this.trackState = 'waiting';
    this.decodeTrack();
  }

  /** True while the recorded track is the music (false = the fallback beat). */
  get trackPlaying(): boolean { return !!this.trackSrc; }
  /** The track's current level, 0 when silent (for tests). */
  get trackLevel(): number { return this.trackGain ? this.trackGain.gain.value : 0; }

  private decodeTrack(): void {
    const ctx = this.ctx, data = this.trackData;
    if (!ctx || !data || this.trackState !== 'waiting') return;
    this.trackState = 'decoding';
    this.trackData = null;
    const fail = () => { this.trackState = 'failed'; };
    const done = (buf: AudioBuffer) => {
      // The loop starts a moment before the first beat. Browsers disagree by a
      // few hundredths of a second about the silence at the start of an MP3,
      // so the first beat is found in the decoded sound instead of assumed.
      const d = buf.getChannelData(0), sr = buf.sampleRate, limit = Math.min(d.length, Math.floor(sr * 0.5));
      let first = 0;
      for (let i = 0; i < limit; i++) if (Math.abs(d[i]) > 0.08) { first = i; break; }
      const start = Math.max(0, first / sr - 0.012);
      const whole = this.trackLoop <= 0 || start + this.trackLoop > buf.duration - 0.005;
      this.loopStart = whole ? 0 : start;
      this.loopEnd = whole ? buf.duration : start + this.trackLoop;
      this.trackBuf = buf;
      this.trackState = 'ready';
    };
    try {
      const p = ctx.decodeAudioData(data, done, fail) as Promise<AudioBuffer> | undefined;
      p?.catch?.(() => { /* reported through the callback */ });
    } catch { fail(); }
  }

  /** Keep the recorded track playing at the right level; returns false if there is no track to play. */
  private playTrack(active: boolean, rush: boolean): boolean {
    const ctx = this.ctx, buf = this.trackBuf;
    if (!ctx || !buf || !this.master) return false;
    const now = ctx.currentTime;
    if (!this.trackGain) {
      this.trackGain = ctx.createGain();
      this.trackGain.gain.value = 0;
      this.trackGain.connect(this.muffle ?? this.master);
    }
    // 0.10.0: the menus have their own festive tune; the run theme starts from the top each time she drops in
    const menu = !active && !!this.menuBuf;
    this.playMenu(menu && this.musicOn && this.enabled, now);
    const on = this.musicOn && this.enabled && !menu;
    const duck = now < this.duckUntil ? 0.12 : 1;
    const level = (active ? TRACK_RUN : TRACK_IDLE) * (this.musicQuiet ? TRACK_QUIET : 1) * duck * this.runTrim;
    this.trackGain.gain.setTargetAtTime(on ? level : 0, now, on ? (duck < 1 ? 0.08 : 0.3) : 0.12);
    if (on) {
      this.trackOffAt = 0;
      if (!this.trackSrc && ctx.state === 'running') {
        const src = ctx.createBufferSource();
        src.buffer = buf; src.loop = true;
        src.loopStart = this.loopStart; src.loopEnd = this.loopEnd;
        src.connect(this.trackGain);
        src.start(0, this.loopStart);
        this.trackSrc = src;
        this.trackStarts++;
      }
      this.trackSrc?.playbackRate.setTargetAtTime(rush ? 1.06 : 1, now, 0.25);
    } else if (this.trackSrc) {
      // switched off: let it fade, then stop it so it starts from the top next time
      if (!this.trackOffAt) this.trackOffAt = now + 0.8;
      else if (now > this.trackOffAt) {
        try { this.trackSrc.stop(); } catch { /* already stopped */ }
        this.trackSrc.disconnect();
        this.trackSrc = null; this.trackOffAt = 0;
      }
    }
    return true;
  }

  // ---- 0.10.0 recorded music and effects (Higgsfield; see recordings.ts). Each falls back to the synth below.
  private recs = new Map<string, { buf: AudioBuffer; gain: number }[]>();
  private menuBuf: AudioBuffer | null = null;
  private menuSrc: AudioBufferSourceNode | null = null;
  private menuGain: GainNode | null = null;
  private menuOffAt = 0;
  private menuTrim = 1;
  private runTrim = 1;
  private duckUntil = 0;
  private recLoops = new Map<string, GainNode>();
  private lastPlayed = new Map<string, number>();
  /** Recordings decoded so far, by name (for tests). */
  get recorded(): string[] { return [...this.recs.keys()]; }
  /** How many recorded effects have been played (for tests). */
  recPlays = 0;

  private loadRecordings(): void {
    const ctx = this.ctx; if (!ctx) return;
    for (const [name, urls] of Object.entries(RECORDINGS)) {
      if (name === 'music_run') {
        if (this.trackState !== 'none') continue;
        this.runTrim = REC_INFO[urls[0].file]?.gain ?? 1;
        this.trackState = 'decoding';
        recordingBytes(urls[0].url).then(data => { this.trackState = 'none'; this.setTrack(data, REC_INFO[urls[0].file]?.loop ?? 0); }).catch(() => { this.trackState = 'failed'; });
        continue;
      }
      for (const { url, file } of urls) {
        const gain = REC_INFO[file]?.gain ?? 1;
        recordingBytes(url).then(data => new Promise<AudioBuffer>((ok, bad) => {
          const p = ctx.decodeAudioData(data, ok, bad) as Promise<AudioBuffer> | undefined;
          p?.catch?.(() => { /* reported through the callback */ });
        })).then(buf => {
          if (name === 'music_menu') { this.menuBuf = buf; this.menuTrim = gain; return; }
          const list = this.recs.get(name) ?? [];
          list.push({ buf, gain }); this.recs.set(name, list);
          if (name.startsWith('loop_') && list.length === 1) this.startRecLoop(name, buf, gain);
        }).catch(() => { /* the synthesised sound stays */ });
      }
    }
  }

  /** Play a recorded effect if there is one: `vol` on top of its level, `rate` for pitch. False = use the synth. */
  private rec(name: string, vol = 1, rate = 1, when = 0, gap = 0): boolean {
    const list = this.recs.get(name);
    const ctx = this.ctx;
    if (!list || !ctx || !this.master) return false;
    if (!this.enabled) return true;
    const now = performance.now();
    if (gap > 0 && now - (this.lastPlayed.get(name) ?? 0) < gap) return true;
    this.lastPlayed.set(name, now);
    const src = ctx.createBufferSource();
    const take = list[Math.floor(Math.random() * list.length)];
    src.buffer = take.buf;
    src.playbackRate.value = rate;
    const g = ctx.createGain(); g.gain.value = vol * take.gain;
    src.connect(g); g.connect(this.master);
    src.start(ctx.currentTime + when);
    this.recPlays++;
    return true;
  }

  /** A music sting over the top: the tune ducks under it for a moment. */
  private sting(name: string, vol = 1): boolean {
    const buf = this.recs.get(name)?.[0]?.buf;
    if (!buf || !this.ctx) return false;
    if (this.musicOn) this.duckUntil = this.ctx.currentTime + buf.duration * 0.9;
    return this.rec(name, vol);
  }

  /** A recorded loop (board on snow, wind, the avalanche's roar): runs silently until its level is set. */
  private loopGain = new Map<string, number>();
  private startRecLoop(name: string, buf: AudioBuffer, gain: number): void {
    this.loopGain.set(name, gain);
    const ctx = this.ctx; if (!ctx || !this.master) return;
    const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
    const g = ctx.createGain(); g.gain.value = 0;
    src.connect(g); g.connect(this.master);
    src.start(0, Math.random() * buf.duration);
    this.recLoops.set(name, g);
  }

  /** Set a recorded loop's level; false if there is none (the synth loop is used instead). */
  private loopLevel(name: string, level: number, t: number, tc: number): boolean {
    const g = this.recLoops.get(name);
    if (!g) return false;
    g.gain.setTargetAtTime(this.enabled ? level * (this.loopGain.get(name) ?? 1) : 0, t, tc);
    return true;
  }

  private playMenu(on: boolean, now: number): void {
    const ctx = this.ctx, buf = this.menuBuf;
    if (!ctx || !buf || !this.master) return;
    if (!this.menuGain) {
      this.menuGain = ctx.createGain(); this.menuGain.gain.value = 0;
      this.menuGain.connect(this.muffle ?? this.master);
    }
    const duck = now < this.duckUntil ? 0.12 : 1;
    this.menuGain.gain.setTargetAtTime(on ? TRACK_RUN * 0.85 * this.menuTrim * duck * (this.musicQuiet ? TRACK_QUIET : 1) : 0, now, on ? 0.5 : 0.15);
    if (on) {
      this.menuOffAt = 0;
      if (!this.menuSrc && ctx.state === 'running') {
        const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
        src.connect(this.menuGain); src.start();
        this.menuSrc = src;
      }
    } else if (this.menuSrc) {
      if (!this.menuOffAt) this.menuOffAt = now + 1;
      else if (now > this.menuOffAt) {
        try { this.menuSrc.stop(); } catch { /* already stopped */ }
        this.menuSrc.disconnect(); this.menuSrc = null; this.menuOffAt = 0;
      }
    }
  }

  /** True while the menu tune is playing (for tests). */
  get menuPlaying(): boolean { return !!this.menuSrc; }

  /** Silence the loops while the game is paused or the tab is hidden. */
  suspend(): void { if (this.ctx && this.ctx.state === 'running') void this.ctx.suspend(); }
  resume(): void { if (this.ctx && this.ctx.state === 'suspended') void this.ctx.resume(); }

  private makeNoise(): AudioBuffer {
    const ctx = this.ctx!;
    const buf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; last = (last + 0.04 * w) / 1.04; d[i] = last * 4 + w * 0.15; }
    return buf;
  }

  private startLoops(): void {
    const ctx = this.ctx!;
    // the avalanche: deep filtered noise that grows as it closes in
    const rs = ctx.createBufferSource(); rs.buffer = this.noise; rs.loop = true; rs.playbackRate.value = 0.5;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 160; lp.Q.value = 0.9;
    this.rumbleFilter = lp;
    this.rumble = ctx.createGain(); this.rumble.gain.value = 0;
    rs.connect(lp); lp.connect(this.rumble); this.rumble.connect(this.master!);
    rs.start();
    this.chimeBufs = { tick: this.toBuffer(menuTick()), chime: this.toBuffer(menuChime()) };
    // wind: filtered noise that opens up with speed
    const src = ctx.createBufferSource(); src.buffer = this.noise; src.loop = true;
    this.windFilter = ctx.createBiquadFilter(); this.windFilter.type = 'bandpass'; this.windFilter.frequency.value = 500; this.windFilter.Q.value = 0.6;
    this.wind = ctx.createGain(); this.wind.gain.value = 0;
    src.connect(this.windFilter); this.windFilter.connect(this.wind); this.wind.connect(this.master!);
    src.start();
    // tyres on wet tarmac: a brighter hiss, only while on the ground
    const src2 = ctx.createBufferSource(); src2.buffer = this.noise; src2.loop = true; src2.playbackRate.value = 1.7;
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 2600;
    this.tyre = ctx.createGain(); this.tyre.gain.value = 0;
    src2.connect(hp); hp.connect(this.tyre); this.tyre.connect(this.master!);
    src2.start();
    // a skidding tyre: the same noise through a narrow, slightly wavering band, so it squeals
    this.skidFilter = ctx.createBiquadFilter(); this.skidFilter.type = 'bandpass'; this.skidFilter.frequency.value = 1900; this.skidFilter.Q.value = 9;
    this.skidGain = ctx.createGain(); this.skidGain.gain.value = 0;
    src2.connect(this.skidFilter); this.skidFilter.connect(this.skidGain); this.skidGain.connect(this.master!);
  }

  private muffle: BiquadFilterNode | null = null;
  private nextBeat = 0;
  /** Heartbeats played (for tests). */
  heartbeats = 0;
  private rumble: GainNode | null = null;
  private rumbleFilter: BiquadFilterNode | null = null;
  private chimeBufs: { tick: AudioBuffer; chime: AudioBuffer } | null = null;
  /** The avalanche's roar just set, 0..1 (for tests). */
  rumbleLevel = 0;

  private toBuffer(data: Float32Array): AudioBuffer {
    const buf = this.ctx!.createBuffer(1, data.length, CHIME_RATE);
    buf.getChannelData(0).set(data);
    return buf;
  }

  private play(buf: AudioBuffer | undefined, vol: number): void {
    const ctx = this.ctx; if (!ctx || !this.master || !buf || !this.enabled) return;
    const src = ctx.createBufferSource(); src.buffer = buf;
    const g = ctx.createGain(); g.gain.value = vol;
    src.connect(g); g.connect(this.master);
    src.start();
  }

  /** The PALAX menu tick: the highlight moved. */
  tick(): void { this.play(this.chimeBufs?.tick, CHIME_LEVEL.tick); }
  /** The PALAX three-bell chime: a choice confirmed. */
  chime(): void { this.play(this.chimeBufs?.chime, CHIME_LEVEL.chime); }

  /** Call every frame: 0..1, how close the avalanche is (1 = on her heels). */
  setRumble(amount: number): void {
    this.rumbleLevel = this.enabled ? amount : 0;
    if (!this.ctx || !this.rumble || !this.rumbleFilter) return;
    const t = this.ctx.currentTime;
    const roar = this.loopLevel('loop_roar', 0.03 + amount * amount * 1.25, t, 0.15);
    this.rumble.gain.setTargetAtTime(this.enabled ? (roar ? 0.25 : 1) * (0.04 + amount * amount * 1.1) : 0, t, 0.15);
    this.rumbleFilter.frequency.setTargetAtTime(110 + amount * 300, t, 0.2);
    // the music sinks under the roar
    if (this.muffle) this.muffle.frequency.setTargetAtTime(amount > 0.35 ? 18000 * Math.pow(0.04, (amount - 0.35) / 0.65) : 18000, t, 0.25);
    // and a heartbeat when it is right behind her, quicker the closer it gets
    if (amount > 0.62 && this.enabled && this.ctx.state === 'running') {
      if (this.nextBeat < t - 1) this.nextBeat = t + 0.05;
      if (t >= this.nextBeat - 0.05) {
        const at = Math.max(0, this.nextBeat - t);
        this.thump(at, 0.5); this.thump(at + 0.2, 0.32);
        this.heartbeats++;
        this.nextBeat += 0.95 - (amount - 0.62) * 1.3;
      }
    } else this.nextBeat = 0;
  }

  private thump(when: number, vol: number): void {
    const ctx = this.ctx; if (!ctx || !this.master) return;
    const t = ctx.currentTime + when;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'sine'; o.frequency.setValueAtTime(68, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.16);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
    o.connect(g); g.connect(this.master); o.start(t); o.stop(t + 0.22);
  }

  /** The snow cracking across the run ahead. */
  crack(): void { if (this.rec('crack', 1, 0.92 + Math.random() * 0.16, 0, 120)) return; this.hiss(0.08, 0.22, 3200, 1.2, 0, 0, 'highpass'); this.tone(1800, 0.05, 'square', 0.04, 0.02, 600); this.hiss(0.25, 0.12, 900, 0.8, 0.06); }
  /** A slab of the bank breaking away. */
  slab(): void { if (this.rec('slab', 1, 0.9 + Math.random() * 0.2, 0, 200)) return; this.hiss(0.7, 0.22, 400, 0.7, 0.05, 120, 'lowpass'); this.tone(90, 0.4, 'sine', 0.2, 0.05, 50); }
  /** A side slide pouring off the bank up ahead. */
  slide(): void { if (this.rec('slide', 1, 1, 0, 300)) return; this.hiss(1.6, 0.3, 500, 0.6, 0, 160, 'lowpass'); this.hiss(1.2, 0.12, 1800, 0.5, 0.2, 700); }
  /** A big piece of debris thumping down past her. */
  debris(): void { if (this.rec('debris', 0.7, 0.85 + Math.random() * 0.3, 0, 90)) return; this.tone(80, 0.22, 'sine', 0.12, 0, 45); this.hiss(0.2, 0.08, 700, 0.8); }

  /** The level of the skid just set (for tests; nothing here can be heard by a test). */
  skidLevel = 0;
  private skidFilter: BiquadFilterNode | null = null;
  private skidGain: GainNode | null = null;

  /** Call every frame with 0..1: how hard the back tyre is skidding. */
  setSkid(amount: number, speedT = 0.5): void {
    this.skidLevel = this.enabled ? amount : 0;
    if (!this.ctx || !this.skidGain || !this.skidFilter) return;
    const t = this.ctx.currentTime;
    this.skidGain.gain.setTargetAtTime(this.enabled ? amount * 0.5 : 0, t, 0.03);
    this.skidFilter.frequency.setTargetAtTime(1500 + speedT * 900 + Math.sin(t * 31) * 120, t, 0.04);
  }

  /** Call every frame: speed 0..1 of top speed, whether the wheels are down, and whether a rush is on. */
  update(speedT: number, grounded: boolean, active: boolean, rush = false): void {
    if (!this.ctx || !this.wind || !this.windFilter || !this.tyre) return;
    const t = this.ctx.currentTime;
    const push = Math.min(1.3, speedT + (rush ? 0.3 : 0));
    const wind = this.loopLevel('loop_wind', active ? 0.12 + push * 0.55 : 0.08, t, 0.2);
    this.wind.gain.setTargetAtTime(wind ? 0 : active ? 0.05 + push * 0.2 : 0.02, t, 0.2);
    this.windFilter.frequency.setTargetAtTime(420 + push * 1100, t, 0.2);
    const carve = this.loopLevel('loop_carve', active && grounded ? 0.25 + push * 0.6 : 0, t, 0.06);
    this.tyre.gain.setTargetAtTime(!carve && active && grounded ? 0.012 + push * 0.035 : 0, t, 0.08);
    this.beat(speedT, active, rush);
  }

  /** Run the music: the recorded track, or the next few sixteenth notes of the fallback beat. */
  private beat(speedT: number, active: boolean, rush: boolean): void {
    const ctx = this.ctx, music = this.music;
    if (!ctx || !music) return;
    const now = ctx.currentTime;
    // the recorded track is the music once it has decoded; the beat below is the fallback
    const track = this.trackState === 'ready' && this.playTrack(active, rush);
    const on = !track && active && this.musicOn && this.enabled;
    music.gain.setTargetAtTime(on ? 0.5 : 0, now, on ? 0.25 : 0.12);
    if (!on || ctx.state !== 'running') { this.nextStep = 0; return; }
    if (this.nextStep < now - 0.25 || this.nextStep === 0) { this.nextStep = now + 0.06; this.step = 0; }
    const bpm = 118 + speedT * 34 + (rush ? 14 : 0);
    const sixteenth = 60 / bpm / 4;
    this.bassFilter!.frequency.setTargetAtTime(420 + speedT * 900 + (rush ? 900 : 0), now, 0.1);
    while (this.nextStep < now + 0.14) {
      const s = this.step % 16, bar = Math.floor(this.step / 16) % 4, at = this.nextStep - now;
      if (s % 4 === 0) this.kick(at);
      if (s === 4 || s === 12) this.snare(at);
      if (s % 2 === 0 || speedT > 0.45 || rush) this.hat(at, s % 4 === 2 ? 0.05 : 0.025);
      const n = BASS[s];
      if (n >= 0) this.note(55 * Math.pow(2, (n + BAR_ROOTS[bar]) / 12), sixteenth * 0.9, 'sawtooth', 0.2, at, this.bassFilter!);
      const l = LEAD[s];
      if (l >= 0 && (speedT > 0.5 || rush)) this.note(220 * Math.pow(2, (l + BAR_ROOTS[bar]) / 12), sixteenth * 0.8, 'square', rush ? 0.05 : 0.032, at, music);
      this.nextStep += sixteenth;
      this.step++;
    }
  }

  private kick(when: number): void {
    const ctx = this.ctx!, t = ctx.currentTime + Math.max(0, when);
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(44, t + 0.11);
    g.gain.setValueAtTime(0.55, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
    o.connect(g); g.connect(this.music!);
    o.start(t); o.stop(t + 0.18);
  }

  private snare(when: number): void {
    this.noiseHit(0.11, 0.2, 1900, 0.7, when, 'bandpass');
    this.note(190, 0.07, 'triangle', 0.1, when, this.music!);
  }

  private hat(when: number, vol: number): void { this.noiseHit(0.03, vol, 7000, 0.8, when, 'highpass'); }

  private noiseHit(dur: number, vol: number, freq: number, q: number, when: number, type: BiquadFilterType): void {
    const ctx = this.ctx!; if (!this.noise) return;
    const t = ctx.currentTime + Math.max(0, when);
    const src = ctx.createBufferSource(); src.buffer = this.noise;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f); f.connect(g); g.connect(this.music!);
    src.start(t, Math.random()); src.stop(t + dur + 0.02);
  }

  /** One note of the beat, into the given node. */
  private note(freq: number, dur: number, type: OscillatorType, vol: number, when: number, out: AudioNode): void {
    const ctx = this.ctx!, t = ctx.currentTime + Math.max(0, when);
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(out);
    o.start(t); o.stop(t + dur + 0.02);
  }

  // ---- building blocks
  private tone(freq: number, dur: number, type: OscillatorType, vol: number, when = 0, slideTo = 0): void {
    const ctx = this.ctx; if (!ctx || !this.master || !this.enabled) return;
    const t = ctx.currentTime + when;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slideTo > 0) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(this.master);
    o.start(t); o.stop(t + dur + 0.03);
  }

  private hiss(dur: number, vol: number, freq: number, q = 0.8, when = 0, slideTo = 0, type: BiquadFilterType = 'bandpass'): void {
    const ctx = this.ctx; if (!ctx || !this.master || !this.noise || !this.enabled) return;
    const t = ctx.currentTime + when;
    const src = ctx.createBufferSource(); src.buffer = this.noise;
    const f = ctx.createBiquadFilter(); f.type = type; f.Q.value = q; f.frequency.setValueAtTime(freq, t);
    if (slideTo > 0) f.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start(t, Math.random()); src.stop(t + dur + 0.03);
  }

  // ---- game events
  /** Coins rise in pitch while a line is being collected. */
  coin(streak: number): void {
    // a sleigh-bell jingle that climbs while a line is being collected
    if (this.rec('coin', 0.85, Math.pow(2, Math.min(streak, 12) / 24), 0, 35)) { this.lastCoin = performance.now(); return; }
    const step = Math.min(streak, 12);
    const f = 880 * Math.pow(2, step / 12);
    this.tone(f, 0.09, 'square', 0.05);
    this.tone(f * 1.5, 0.16, 'sine', 0.09, 0.03);
    this.lastCoin = performance.now();
  }
  jump(ramp: boolean): void { if (this.rec(ramp ? 'jump_ramp' : 'jump', 1, 0.95 + Math.random() * 0.1)) return; this.tone(ramp ? 260 : 220, 0.2, 'triangle', 0.16, 0, ramp ? 720 : 520); this.hiss(0.12, 0.05, 1800); }
  land(hard: boolean): void { if (this.rec(hard ? 'land_hard' : 'land', 1, 0.92 + Math.random() * 0.16)) return; this.tone(hard ? 110 : 140, 0.14, 'sine', hard ? 0.3 : 0.2, 0, 55); this.hiss(0.1, hard ? 0.14 : 0.08, 700); }
  /** A flip going round: a rising swish. */
  flip(): void { if (this.rec('flip')) return; this.hiss(0.55, 0.16, 600, 1.4, 0, 3200); this.tone(330, 0.5, 'sine', 0.07, 0, 880); }
  /** The logo's entrance: a tyre squeal as RUSH skids in, a thump as HOUR lands, a bright ding. Silent until the first tap or key. */
  logoSting(): void { if (this.rec('logo')) return;
    this.hiss(1.0, 0.2, 260, 0.7, 0, 90, 'lowpass'); this.tone(60, 0.9, 'sine', 0.25, 0.1, 40);
    this.tone(1318, 0.14, 'triangle', 0.08, 0.9); this.tone(1760, 0.3, 'triangle', 0.08, 1.0);
  }
  /** A carve to the next lane: the edge biting the snow. */
  lane(): void { if (this.rec('lane', 1, 0.9 + Math.random() * 0.2, 0, 60)) return; this.hiss(0.18, 0.1, 3200, 0.9, 0, 1400, 'highpass'); }
  crouch(): void { this.tone(300, 0.1, 'triangle', 0.07, 0, 180); }
  hit(): void { if (this.rec('hit', 1, 0.95 + Math.random() * 0.1)) return; this.tone(170, 0.28, 'sawtooth', 0.22, 0, 60); this.hiss(0.25, 0.3, 900, 0.5); }
  crash(): void { if (this.rec('crash')) { this.sting('sting_over'); return; }
    this.hiss(0.6, 0.4, 1400, 0.4, 0, 200);
    this.tone(200, 0.5, 'sawtooth', 0.22, 0, 45);
    this.tone(1300, 0.08, 'square', 0.06, 0.1); this.tone(900, 0.08, 'square', 0.05, 0.2);
  }
  trick(points: number): void { if (this.rec('trick', 1, points >= 250 ? 1.12 : points >= 150 ? 1.06 : 1)) return;
    const base = points >= 250 ? 660 : points >= 150 ? 587 : 523;
    this.tone(base, 0.09, 'triangle', 0.14);
    this.tone(base * 1.26, 0.09, 'triangle', 0.14, 0.07);
    this.tone(base * 1.5, 0.18, 'triangle', 0.16, 0.14);
  }
  trickFail(): void { if (this.rec('trick_fail')) return; this.tone(240, 0.22, 'square', 0.08, 0, 120); }
  nearMiss(): void { if (this.rec('near_miss', 1, 0.95 + Math.random() * 0.1, 0, 150)) return; this.hiss(0.4, 0.22, 500, 0.7, 0, 2600); this.tone(988, 0.14, 'sine', 0.09, 0.08); }
  cleanHop(): void { if (this.rec('bell', 0.8, 1.12)) return; this.tone(784, 0.1, 'sine', 0.1); this.tone(1175, 0.14, 'sine', 0.1, 0.06); }
  combo(multiplier: number): void { if (this.rec('combo', 1, Math.pow(2, Math.min(multiplier - 1, 6) * 2 / 12))) return;
    const f = 523 * Math.pow(2, (multiplier - 1) * 2 / 12);
    this.tone(f, 0.1, 'square', 0.07); this.tone(f * 1.5, 0.1, 'square', 0.07, 0.08); this.tone(f * 2, 0.22, 'square', 0.08, 0.16);
  }
  comboLost(): void { if (this.rec('combo_lost')) return; this.tone(330, 0.2, 'triangle', 0.08, 0, 165); }
  /** The avalanche surges forward: a deep boom and a roll of thunder. */
  surge(): void { if (this.rec('surge')) return;
    this.tone(55, 1.2, 'sine', 0.4, 0, 38); this.hiss(1.4, 0.35, 240, 0.7, 0, 90, 'lowpass');
    this.hiss(0.9, 0.18, 700, 0.6, 0.15, 200);
  }
  /** Swallowed by the snow. */
  buried(): void { if (this.rec('buried')) { this.sting('sting_over'); return; } this.hiss(1.6, 0.5, 600, 0.5, 0, 80, 'lowpass'); this.tone(70, 1.2, 'sine', 0.35, 0, 30); }
  /** A yak in the next lane has something to say. */
  yak(): void { if (this.rec('yak', 1, 0.9 + Math.random() * 0.2, 0, 1500)) return; this.tone(120, 0.55, 'sawtooth', 0.09, 0, 90); this.hiss(0.5, 0.08, 500, 3, 0, 350); }
  /** Fresh powder sprayed up. */
  powder(): void { if (this.rec('powder', 1, 0.9 + Math.random() * 0.2, 0, 120)) return; this.hiss(0.35, 0.16, 2600, 0.6, 0, 1200, 'highpass'); }
  /** Something large going past the rider's shoulder. */
  whoosh(big: boolean): void {
    const now = performance.now();
    if (now - this.lastWhoosh < 140) return;
    this.lastWhoosh = now;
    if (this.rec(big ? 'whoosh_big' : 'whoosh', 1, 0.9 + Math.random() * 0.2)) return;
    this.hiss(big ? 0.5 : 0.3, big ? 0.3 : 0.2, big ? 380 : 700, 0.9, 0, big ? 1500 : 2400);
    if (big) this.tone(92, 0.4, 'sine', 0.16, 0, 60);
  }
  powerup(kind: string): void { if (this.rec(kind === 'rush' ? 'powerup_rush' : kind === 'shield' ? 'shield' : 'powerup')) return;
    if (kind === 'rush') {
      this.hiss(0.7, 0.3, 500, 0.8, 0, 4200);
      [392, 523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.16, 'sawtooth', 0.09, i * 0.055));
      this.tone(80, 0.6, 'sine', 0.3, 0, 160);
    } else if (kind === 'magnet') {
      this.tone(330, 0.35, 'sine', 0.14, 0, 990); this.tone(660, 0.3, 'triangle', 0.08, 0.12, 1320);
    } else if (kind === 'shield') {
      [523, 784, 1047].forEach((f, i) => this.tone(f, 0.4, 'sine', 0.1, i * 0.07));
    } else {
      [659, 880, 659, 1319].forEach((f, i) => this.tone(f, 0.12, 'square', 0.07, i * 0.08));
    }
  }
  powerupEnd(kind: string): void { if (this.rec('powerup_end', 0.8, kind === 'rush' ? 0.9 : 1.05)) return;
    if (kind === 'rush') { this.hiss(0.5, 0.18, 3000, 0.8, 0, 400); this.tone(330, 0.35, 'triangle', 0.09, 0, 165); }
    else this.tone(520, 0.18, 'triangle', 0.06, 0, 300);
  }
  smash(): void { if (this.rec('smash', 1, 0.92 + Math.random() * 0.16)) return;
    this.hiss(0.3, 0.4, 1600, 0.5, 0, 300);
    this.tone(140, 0.2, 'square', 0.16, 0, 60);
    this.tone(1200, 0.08, 'square', 0.05, 0.03);
  }
  shieldBreak(): void { if (this.rec('shield_break')) return;
    this.hiss(0.4, 0.3, 4200, 1.5, 0, 900, 'highpass');
    [1568, 1175, 784].forEach((f, i) => this.tone(f, 0.16, 'sine', 0.11, i * 0.06));
  }
  /** Off she goes: the board drops in and the mountain cracks behind her. */
  dropIn(): void { if (this.rec('drop_in')) return; this.hiss(0.6, 0.2, 1800, 0.6, 0, 600); this.tone(65, 0.8, 'sine', 0.3, 0.15, 40); }
  /** Over the line at base camp: a long fanfare. */
  finish(): void { if (this.sting('sting_finish')) { this.rec('cheer', 0.8, 1, 0.3); return; }
    [523, 659, 784, 1047, 784, 1047, 1319].forEach((f, i) => { this.tone(f, 0.3, 'triangle', 0.12, i * 0.12); this.tone(f / 2, 0.3, 'sine', 0.06, i * 0.12); });
    this.tone(1568, 0.9, 'triangle', 0.1, 0.9);
  }
  /** Into a new part of the mountain: a rising fanfare. */
  arrive(): void { if (this.sting('arrive')) return; [392, 523, 659, 784, 1047].forEach((f, i) => { this.tone(f, 0.2, 'triangle', 0.11, i * 0.09); this.tone(f * 2, 0.16, 'sine', 0.04, i * 0.09); }); }
  click(): void { this.chime(); }
  newBest(): void { if (this.sting('new_best')) return; [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.22, 'triangle', 0.13, i * 0.11)); }
}
