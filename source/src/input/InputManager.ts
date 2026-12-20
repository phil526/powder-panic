// Input manager: keyboard, touch and (since 0.12.0) a game controller are translated into one InputFrame per
// simulation step. Key bindings are data (saved with the settings) so every
// control can be changed. Gameplay never reads the keyboard or touches directly.

import type { InputFrame } from '../core/types';

export type Action = 'left' | 'right' | 'jump' | 'crouch' | 'tuck' | 'trick' | 'pause';

export const ACTIONS: { id: Action; label: string }[] = [
  { id: 'left', label: 'Move left' },
  { id: 'right', label: 'Move right' },
  { id: 'jump', label: 'Jump / trick in the air' },
  { id: 'crouch', label: 'Duck' },
  { id: 'tuck', label: 'Tuck for speed (hold)' },
  { id: 'trick', label: 'Trick (in the air)' },
  { id: 'pause', label: 'Pause' },
];

export type Bindings = Record<Action, string[]>;

export const DEFAULT_BINDINGS: Bindings = {
  left: ['KeyA', 'ArrowLeft'],
  right: ['KeyD', 'ArrowRight'],
  jump: ['KeyW', 'ArrowUp', 'Space'],
  crouch: ['KeyS', 'ArrowDown'],
  tuck: ['ShiftLeft', 'ShiftRight', 'KeyF'],
  trick: ['KeyE'],
  pause: ['Escape'],
};

export function keyLabel(code: string): string {
  if (!code) return '—';
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  const names: Record<string, string> = {
    ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓', Space: 'Space', ShiftLeft: 'Left Shift', ShiftRight: 'Right Shift',
    Escape: 'Esc', Enter: 'Enter', ControlLeft: 'Left Ctrl', ControlRight: 'Right Ctrl', AltLeft: 'Left Alt', AltRight: 'Right Alt',
  };
  return names[code] ?? code;
}

/** What a controller asks of a menu: move the highlight, press the highlighted button, or go back. */
export type PadNav = 'up' | 'down' | 'left' | 'right' | 'accept' | 'back';

/**
 * The controller's buttons, in the browser's "standard" layout (an Xbox pad's own). The layout is fixed for now.
 * View (8) is left alone: in Edge on Xbox it belongs to the browser. Y is a second pause button because holding
 * Menu there hands the controller back to the browser.
 */
export const PAD = { a: 0, b: 1, x: 2, y: 3, lb: 4, rb: 5, lt: 6, rt: 7, menu: 9, up: 12, down: 13, left: 14, right: 15 };
/** What each control is called on screen, for hints and How to play. */
export const PAD_LABELS: Record<Action, string> = {
  left: 'Stick or D-pad left', right: 'Stick or D-pad right', jump: 'A', crouch: 'B', tuck: 'RT', trick: 'X', pause: 'Menu or Y',
};

export class InputManager {
  bindings: Bindings = structuredClone(DEFAULT_BINDINGS);
  swipeSensitivity = 1;         // 0.7 = needs a longer swipe, 1.4 = shorter
  onPause: () => void = () => {};
  /** While set, every key press goes here and nowhere else (entering initials on the leaderboard). */
  typing: ((e: KeyboardEvent) => void) | null = null;
  onFirstGesture: () => void = () => {};
  onGesture: () => void = () => {};
  /** Set while the settings screen is waiting for a key to bind. */
  captureKey: ((code: string) => void) | null = null;
  touchSeen = false;
  /** A controller has been used on this page. */
  padSeen = false;
  /** ...and it was the last thing used, so hints and menus speak controller. */
  padActive = false;
  /** Menus: called while no run is in progress. */
  onPadNav: (dir: PadNav) => void = () => {};
  /** Menus: the right stick scrolls a long panel (pixels this frame, down is positive). */
  onPadScroll: (pixels: number) => void = () => {};
  /** The thing being played with changed (controller, or back to keys, mouse or touch). */
  onDevice: () => void = () => {};

  private held = new Set<string>();
  private edge = { left: false, right: false, jump: false, crouch: false, trick: false };
  private touchTuck = false;
  private gestured = false;
  private pointerId = -1;
  private startX = 0; private startY = 0; private startT = 0; private swiped = false;
  private lastDir = '';
  private padWas: boolean[] = [];
  private padDir = { left: false, right: false, up: false, down: false };
  private padHold = { crouch: false, tuck: false };
  private mouseTravel = 0;
  private padRepeat = { dir: '' as PadNav | '', at: 0, polls: 0 };
  private padTime = 0;
  // Some browsers on consoles also send arrow keys or Enter for the same press. Whichever arrives second is dropped.
  private keyAt = -1e9; private padAt = -1e9;
  /** This browser has been seen to send a key as well as the controller press. */
  private padDoubles = false;
  enabled = false;              // only feeds the game while a run is in progress

  constructor(private surface: HTMLElement) {
    window.addEventListener('keydown', e => this.keyDown(e));
    window.addEventListener('keyup', e => this.held.delete(e.code));
    window.addEventListener('blur', () => { this.held.clear(); this.touchTuck = false; this.padHold.crouch = this.padHold.tuck = false; });
    surface.addEventListener('pointerdown', e => this.pointerDown(e));
    surface.addEventListener('pointermove', e => this.pointerMove(e));
    window.addEventListener('mousemove', e => this.mouseMove(e));
    surface.addEventListener('pointerup', e => this.pointerUp(e));
    surface.addEventListener('pointercancel', e => this.pointerUp(e));
    surface.addEventListener('contextmenu', e => e.preventDefault());
  }

  /** The first input unlocks sound. Every later one tries again: a console's browser may not count the first. */
  private gesture(): void { if (!this.gestured) { this.gestured = true; this.onFirstGesture(); } else this.onGesture(); }

  private actionFor(code: string): Action | null {
    for (const a of ACTIONS) if (this.bindings[a.id].includes(code)) return a.id;
    return null;
  }

  /** Keys, mouse or touch are in use again. */
  private notPad(): void { if (this.padActive) { this.padActive = false; this.onDevice(); } }

  /** True when a controller press was handled a moment ago (see `keyAt`). */
  get padJustActed(): boolean { return performance.now() - this.padAt < 120; }

  private keyDown(e: KeyboardEvent): void {
    this.gesture();
    if (this.captureKey) { e.preventDefault(); const fn = this.captureKey; this.captureKey = null; fn(e.code); return; }
    if (this.typing) {
      // initials are being entered: every key goes there, none of them steers or pauses
      if (this.padJustActed) { e.preventDefault(); return; }
      this.keyAt = performance.now();
      if (!this.padDoubles) this.notPad();
      this.typing(e);
      return;
    }
    const action = this.actionFor(e.code);
    if (!action) return;
    if (this.padJustActed) { e.preventDefault(); return; }      // the controller already did this
    this.keyAt = performance.now();
    if (!this.padDoubles) this.notPad();
    if (this.enabled || action === 'pause') e.preventDefault();
    if (e.repeat) return;
    this.held.add(e.code);
    if (action === 'pause') { this.onPause(); return; }
    if (!this.enabled) return;
    if (action === 'left') this.edge.left = true;
    else if (action === 'right') this.edge.right = true;
    else if (action === 'jump') this.edge.jump = true;
    else if (action === 'crouch') this.edge.crouch = true;
    else if (action === 'trick') this.edge.trick = true;
  }

  private isHeld(action: Action): boolean {
    for (const code of this.bindings[action]) if (this.held.has(code)) return true;
    return false;
  }

  private threshold(): number {
    const base = Math.max(24, Math.min(window.innerWidth, window.innerHeight) * 0.06);
    return base / this.swipeSensitivity;
  }

  private pointerDown(e: PointerEvent): void {
    this.gesture();
    if (e.pointerType === 'touch') this.touchSeen = true;
    this.notPad();
    if (this.pointerId !== -1) return;
    this.pointerId = e.pointerId;
    this.startX = e.clientX; this.startY = e.clientY; this.startT = performance.now(); this.swiped = false; this.lastDir = '';
  }

  /** A mouse moved a real distance (a console's on-screen pointer too): the controller's highlight gives way, and the pointer shows again. */
  private mouseMove(e: MouseEvent): void {
    if (!this.padActive) return;
    this.mouseTravel += Math.abs(e.movementX) + Math.abs(e.movementY);
    if (this.mouseTravel > 24) { this.mouseTravel = 0; this.notPad(); }
  }

  private pointerMove(e: PointerEvent): void {
    if (e.pointerId !== this.pointerId || !this.enabled) return;
    const dx = e.clientX - this.startX, dy = e.clientY - this.startY;
    const t = this.threshold();
    if (Math.abs(dx) < t && Math.abs(dy) < t) return;
    // fire the moment the finger has travelled far enough, without waiting for release
    const dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy < 0 ? 'jump' : 'crouch');
    // re-arm from here: carrying on in the same direction never repeats the move
    // (one swipe = one lane), but turning the finger chains a second move
    this.startX = e.clientX; this.startY = e.clientY;
    if (dir === this.lastDir) return;
    this.lastDir = dir;
    this.edge[dir] = true;
    this.swiped = true;
  }

  private pointerUp(e: PointerEvent): void {
    if (e.pointerId !== this.pointerId) return;
    this.pointerId = -1;
    // a quick tap is the trick button
    if (this.enabled && !this.swiped && performance.now() - this.startT < 260) this.edge.trick = true;
  }

  // ---- on-screen buttons (wired by the UI manager)
  setTuck(down: boolean): void { this.gesture(); this.touchTuck = down; }
  pressTrick(): void { this.gesture(); if (this.enabled) this.edge.trick = true; }
  press(action: 'left' | 'right' | 'jump' | 'crouch'): void { if (this.enabled) this.edge[action] = true; }

  // ---- game controller (polled once a frame by the game loop; there are no events for buttons)
  private firstPad(): Gamepad | null {
    let pads: (Gamepad | null)[] = [];
    try { pads = navigator.getGamepads ? [...((globalThis as typeof globalThis & { TrocaderoPad?: { read(): ReturnType<Navigator['getGamepads']> } }).TrocaderoPad?.read() ?? navigator.getGamepads())] : []; } catch { return null; }
    let any: Gamepad | null = null;
    for (const g of pads) {
      if (!g || !g.connected || g.buttons.length < 4) continue;
      if (g.mapping === 'standard') return g;
      any ??= g;
    }
    return any;
  }

  /** Shake the controller (0.2.0, the chase): `strong` and `weak` 0..1 for the two motors. Off in Settings. */
  vibrate = true;
  private rumbleUntil = 0;
  rumble(strong: number, weak: number, ms: number): void {
    if (!this.vibrate) return;
    const now = performance.now();
    // a long shake already running is not cut short by a small one
    if (now < this.rumbleUntil && ms < this.rumbleUntil - now && strong < 0.5) return;
    const pad = this.firstPad() as (Gamepad & { vibrationActuator?: { playEffect?: (t: string, p: object) => Promise<unknown> } }) | null;
    const act = pad?.vibrationActuator;
    if (act?.playEffect) {
      try {
        void act.playEffect('dual-rumble', { startDelay: 0, duration: ms, strongMagnitude: Math.min(1, strong), weakMagnitude: Math.min(1, weak) })?.catch?.(() => { /* not allowed */ });
        this.rumbleUntil = now + ms;
      } catch { /* not supported */ }
    }
  }

  /** Read the controller. `now` is the frame's time in milliseconds. */
  pollPad(now: number): void {
    const dt = Math.min(0.1, Math.max(0, (now - this.padTime) / 1000));
    this.padTime = now;
    const pad = this.firstPad();
    const hold = this.padHold, dir = this.padDir;
    if (!pad) { hold.crouch = hold.tuck = false; dir.left = dir.right = dir.up = dir.down = false; this.padWas.length = 0; return; }
    const down = (i: number) => { const b = pad.buttons[i]; return !!b && (b.pressed || b.value > 0.5); };
    const was = this.padWas;
    const hit = (i: number) => down(i) && !was[i];
    // the stick counts as a direction past 0.6 and lets go under 0.35, so that it never chatters at the edge
    const ax = pad.axes[0] ?? 0, ay = pad.axes[1] ?? 0;
    const lean = (v: number, held: boolean) => v > (held ? 0.35 : 0.6);
    const next = {
      left: down(PAD.left) || lean(-ax, dir.left), right: down(PAD.right) || lean(ax, dir.right),
      up: down(PAD.up) || lean(-ay, dir.up), down: down(PAD.down) || lean(ay, dir.down),
    };
    const turned = { left: next.left && !dir.left, right: next.right && !dir.right, up: next.up && !dir.up, down: next.down && !dir.down };
    let used = next.left || next.right || next.up || next.down || Math.abs(pad.axes[3] ?? 0) > 0.5;
    let fresh = false;
    for (let i = 0; i < pad.buttons.length; i++) if (down(i)) { used = true; if (!was[i]) fresh = true; }
    const woke = used && !this.padActive;
    if (used) {
      if (woke || fresh) this.gesture();
      if (woke) { this.padActive = true; this.padSeen = true; this.mouseTravel = 0; this.onDevice(); }
    }
    const echo = used && performance.now() - this.keyAt < 120;      // the same press already came as a key
    if (echo) this.padDoubles = true;
    const act = () => { this.padAt = performance.now(); };
    if (echo) {
      // nothing: only remember what is held
    } else if (this.captureKey) {
      // Settings is waiting for a key: B gives up
      if (hit(PAD.b)) { act(); const fn = this.captureKey; this.captureKey = null; fn('Escape'); }
    } else if (this.enabled) {
      if (turned.left) { this.edge.left = true; act(); }
      if (turned.right) { this.edge.right = true; act(); }
      if (turned.up || hit(PAD.a)) { this.edge.jump = true; act(); }
      if (turned.down || hit(PAD.b)) { this.edge.crouch = true; act(); }
      if (hit(PAD.x)) { this.edge.trick = true; act(); }
      if (hit(PAD.menu) || hit(PAD.y)) { act(); this.onPause(); }
    } else {
      let go: PadNav | '' = '';
      for (const d of ['up', 'down', 'left', 'right'] as const) if (turned[d]) go = d;
      const heldDir = (['up', 'down', 'left', 'right'] as const).find(d => next[d]) ?? '';
      // a direction held down repeats, after a pause. It has to have been held for that long AND seen held on that
      // many frames: on a machine drawing only a few frames a second a short press would otherwise count twice
      const rep = this.padRepeat;
      if (go) { rep.dir = woke ? '' : go; rep.at = now + 420; rep.polls = 8; }
      else if (heldDir && heldDir === rep.dir) {
        if (--rep.polls <= 0 && now >= rep.at) { go = heldDir; rep.at = now + 150; rep.polls = 3; }
      } else rep.dir = '';
      if (woke) go = '';                       // the first touch of the stick only brings up the highlight
      if (hit(PAD.a)) go = 'accept';
      else if (hit(PAD.b)) go = 'back';
      if (go) { act(); this.onPadNav(go); }
      else if (hit(PAD.menu) || hit(PAD.y)) { act(); this.onPause(); }
      const scroll = pad.axes[3] ?? 0;
      if (Math.abs(scroll) > 0.2) this.onPadScroll(scroll * dt * 900);
    }
    // a run that began with this very press must not also hop or duck: read what is held only after acting
    hold.crouch = next.down || down(PAD.b);
    hold.tuck = down(PAD.rt) || down(PAD.rb) || down(PAD.lt) || down(PAD.lb);
    dir.left = next.left; dir.right = next.right; dir.up = next.up; dir.down = next.down;
    for (let i = 0; i < pad.buttons.length; i++) was[i] = down(i);
  }

  /** Collect this step's input and clear the one-shot presses. */
  frame(out: InputFrame): InputFrame {
    out.left = this.edge.left; out.right = this.edge.right; out.jump = this.edge.jump; out.crouch = this.edge.crouch; out.trick = this.edge.trick;
    out.crouchHeld = this.enabled && (this.isHeld('crouch') || this.padHold.crouch);
    out.tuck = this.enabled && (this.touchTuck || this.isHeld('tuck') || this.padHold.tuck);
    this.edge.left = this.edge.right = this.edge.jump = this.edge.crouch = this.edge.trick = false;
    return out;
  }

  clear(): void {
    this.edge.left = this.edge.right = this.edge.jump = this.edge.crouch = this.edge.trick = false;
    this.touchTuck = false;
  }
}
