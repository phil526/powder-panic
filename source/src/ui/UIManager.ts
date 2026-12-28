// UI manager (from Rush Hour): HUD, menus, settings, pause, game over and level complete screens, on-screen
// touch buttons and first-run control hints. Plain DOM over the 3D canvas. It never changes game state itself;
// it calls back into the game state manager.

import './ui.css';
import { CFG, VERSION } from '../core/config';
import { POWERUPS, POWERUP_IDS, type PowerUpId } from '../world/PowerUpManager';
import { POWERUP_ICON } from '../render/EntityViews';
import { NAME_CHARS, cleanName, type BoardEntry, type RunResult, type SaveSystem, type QualitySetting } from '../core/SaveSystem';
import type { GameState } from '../core/types';
import { ACTIONS, DEFAULT_BINDINGS, PAD_LABELS, keyLabel, type Action, type InputManager, type PadNav } from '../input/InputManager';
import { ICON } from './icons';
import portraitUrl from '../../assets/art/pp_ui_portrait.jpg?url';
import logoUrl from '../../assets/art/pp_art_logo.webp?url';
import basecampUrl from '../../assets/art/pp_art_basecamp.jpg?url';

const powerUpIconUrl = (id: PowerUpId, _c?: number) => POWERUP_ICON[id];
const clock = (secs: number) => `${Math.floor(secs / 60)}:${String(Math.floor(secs % 60)).padStart(2, '0')}`;
import type { World } from '../world/World';

// Played from the Trocadero Arcade website (phil526.github.io): the main menu and the pause menu then offer
// "Back to arcade", which opens the arcade's home page. Hidden on the Claude link and elsewhere (?arcade shows it anywhere).
const ARCADE = /^(phil526\.github\.io|(www\.)?trocaderoarcade\.com)$/.test(location.hostname) || new URLSearchParams(location.search).has('arcade');
const goToArcade = () => { setTimeout(() => { location.href = (/trocaderoarcade\.com$/.test(location.hostname) ? location.origin + '/' : 'https://www.trocaderoarcade.com/'); }, 200); };

export interface UICallbacks {
  play(): void;
  resume(): void;
  restart(): void;
  toMenu(): void;
  pause(): void;
  applySettings(): void;
  resetProgress(): void;
  click(): void;
  /** The controller's highlight moved to another button. */
  tick(): void;
  /** The logo's entrance has started (it has a sound). */
  logoIn(): void;
}

type Panel = 'none' | 'settings' | 'how' | 'board';

const HEART = '<svg viewBox="0 0 26 24"><path d="M13 22.3 3.2 12.6C.6 10 .6 5.8 3.2 3.3c2.5-2.5 6.6-2.5 9.1 0l.7.7.7-.7c2.5-2.5 6.6-2.5 9.1 0 2.6 2.5 2.6 6.7 0 9.3L13 22.3z" fill="#e4002b" stroke="#fff" stroke-width="2"/></svg>';
const fmt = (n: number) => Math.floor(n).toLocaleString('en-GB');

export class UIManager {
  private root: HTMLElement;
  private hud!: HTMLElement; private menu!: HTMLElement; private pauseEl!: HTMLElement; private over!: HTMLElement;
  private settingsEl!: HTMLElement; private howEl!: HTMLElement; private boot!: HTMLElement;
  private hearts: HTMLElement[] = [];
  private comboSegs: HTMLElement[] = [];
  private coinPill!: HTMLElement; private coinText!: HTMLElement; private mult!: HTMLElement;
  private scoreEl!: HTMLElement; private distEl!: HTMLElement; private popups!: HTMLElement;
  private warn!: HTMLElement; private hurtEl!: HTMLElement; private touch!: HTMLElement; private keys!: HTMLElement;
  private actBtn!: HTMLElement; private hintEls: Record<string, HTMLElement> = {};
  private fpsEl!: HTMLElement; private bestEl!: HTMLElement; private walletEl!: HTMLElement; private logoEl!: Element;
  private mphEl!: HTMLElement; private speedFx!: HTMLElement; private rushFx!: HTMLElement;
  private chips = {} as Record<PowerUpId, { el: HTMLElement; bar: HTMLElement; on: boolean; frac: number }>;
  private state: GameState = 'boot';
  private panel: Panel = 'none';
  private panelFrom: GameState = 'menu';
  private last = { hearts: -1, coins: -1, score: -1, dist: -1, mult: -1, segs: -1, air: false, warn: false, hint: '', mph: -1, vig: -1, rush: false, fast: false, prog: -1, gap: -1, av: -1 };
  private hintStage = 0;
  private hintUntil = 0;
  private hintDone: Record<string, boolean> = {};
  private hintsActive = false;
  private resetArmed = false;
  showFps = false;
  /** The television layout (an Xbox): see `setTv`. */
  private tv = false;
  /** The button a controller has highlighted, and how to find it again after its screen is redrawn. */
  private padEl: HTMLElement | null = null;
  private padKey = '';
  private noteEl!: HTMLElement;
  private bannerEl!: HTMLElement;
  private progFill!: HTMLElement; private progRider!: HTMLElement; private progAva!: HTMLElement;
  private gauge!: HTMLElement; private gaugeText!: HTMLElement;
  /** The leaderboard screen, the last run as the game over screen shows it, and the initials being entered. */
  private boardEl!: HTMLElement;
  private overRun: { r: RunResult; records: { newBestScore: boolean; newBestDistance: boolean; newBestTime?: boolean }; placed: { rank: number; entry: BoardEntry } | null } | null = null;
  private entry: { chars: string[]; slot: number } | null = null;

  constructor(parent: HTMLElement, private save: SaveSystem, private input: InputManager, private cb: UICallbacks) {
    this.root = document.createElement('div');
    this.root.className = 'ui';
    parent.appendChild(this.root);
    this.build();
    this.show('boot');
  }

  private el(html: string): HTMLElement {
    const t = document.createElement('template');
    t.innerHTML = html.trim();
    return t.content.firstElementChild as HTMLElement;
  }

  /** Buttons fire on click; `data-a` names the action. */
  private wire(scope: HTMLElement, actions: Record<string, () => void>): void {
    scope.addEventListener('click', e => {
      const b = (e.target as HTMLElement).closest('[data-a]') as HTMLElement | null;
      if (!b || !scope.contains(b)) return;
      const fn = actions[b.dataset.a!];
      if (fn) { this.cb.click(); fn(); }
    });
  }

  private build(): void {
    // ---- HUD
    this.hud = this.el(`
      <div class="hud hidden">
        <div class="speedfx"></div>
        <div class="rushfx"></div>
        <div class="hud-tl">
          <div class="portrait" title="The rider"></div>
          <div class="vitals">
            <div class="hearts">${HEART}${HEART}${HEART}</div>
            <div class="combo-bar" title="Combo">${'<i></i>'.repeat(8)}</div>
          </div>
        </div>
        <div class="hud-score"><div class="score">0</div><div class="sub"><span class="dist">0 m</span><span class="mph">0 mph</span></div></div>
        <div class="prog" title="The way down to base camp: ${CFG.score.goal.toLocaleString('en-GB')} points">
          <span class="flag top">▲</span><div class="track"><i class="fill"></i><b class="ava"></b><b class="me"></b></div><span class="flag camp">⛺</span>
        </div>
        <div class="gauge"><span class="gl">AVALANCHE</span><div class="gbar"><i></i></div><span class="gt">40 m</span></div>
        <div class="pups">${POWERUP_IDS.map(id => `<div class="pup ${id}" data-p="${id}"><img alt="" src="${powerUpIconUrl(id, POWERUPS[id].colour)}"><span>${POWERUPS[id].short}</span><i><b></b></i></div>`).join('')}</div>
        <div class="hud-tr">
          <div class="row"><div class="pill"><span class="coin"></span><span class="n">0</span></div><button class="pause-btn" data-a="pause" aria-label="Pause"></button></div>
          <div class="mult x1">x1</div>
        </div>
        <div class="popups"></div>
        <div class="district-banner"><b></b><span></span><em></em></div>
        <div class="warn hidden"><b>!</b>AVALANCHE<br>RIGHT BEHIND YOU</div>
        <div class="slidewarn hidden"><b>!</b><span>SLIDE</span></div>
        <div class="shout hidden"><span></span></div>
        <div class="hints">
          <div class="hint lr" data-h="lr"><span class="arrow">↔</span><span class="t"></span></div>
          <div class="hint up" data-h="up"><span class="arrow">↑</span><span class="t"></span></div>
          <div class="hint down" data-h="down"><span class="arrow">↓</span><span class="t"></span></div>
        </div>
        <div class="touch hidden">
          <button class="tbtn tuck" aria-label="Tuck for speed (hold)">${ICON.tuck}<span>TUCK</span></button>
          <button class="tbtn act" aria-label="Jump or trick">${ICON.jump}<span class="l">JUMP</span></button>
        </div>
        <div class="keys hidden"></div>
        <div class="hurt"></div>
      </div>`);
    this.root.appendChild(this.hud);
    (this.hud.querySelector('.portrait') as HTMLElement).style.backgroundImage = `url(${portraitUrl})`;
    this.hearts = [...this.hud.querySelectorAll('.hearts svg')] as unknown as HTMLElement[];
    this.comboSegs = [...this.hud.querySelectorAll('.combo-bar i')] as HTMLElement[];
    this.coinPill = this.hud.querySelector('.pill')!; this.coinText = this.hud.querySelector('.pill .n')!;
    this.mult = this.hud.querySelector('.mult')!;
    this.scoreEl = this.hud.querySelector('.score')!; this.distEl = this.hud.querySelector('.dist')!;
    this.popups = this.hud.querySelector('.popups')!; this.warn = this.hud.querySelector('.warn')!;
    this.slideEl = this.hud.querySelector('.slidewarn')!; this.shoutEl = this.hud.querySelector('.shout')!;
    this.hurtEl = this.hud.querySelector('.hurt')!; this.touch = this.hud.querySelector('.touch')!;
    this.keys = this.hud.querySelector('.keys')!;
    this.mphEl = this.hud.querySelector('.mph')!; this.speedFx = this.hud.querySelector('.speedfx')!; this.rushFx = this.hud.querySelector('.rushfx')!;
    for (const id of POWERUP_IDS) {
      const el = this.hud.querySelector(`.pup[data-p="${id}"]`) as HTMLElement;
      this.chips[id] = { el, bar: el.querySelector('b') as HTMLElement, on: false, frac: -1 };
    }
    this.progFill = this.hud.querySelector('.prog .fill')!; this.progRider = this.hud.querySelector('.prog .me')!; this.progAva = this.hud.querySelector('.prog .ava')!;
    this.gauge = this.hud.querySelector('.gauge')!; this.gaugeText = this.hud.querySelector('.gauge .gt')!;
    this.hud.querySelectorAll('.hint').forEach(h => { this.hintEls[(h as HTMLElement).dataset.h!] = h as HTMLElement; });
    this.wire(this.hud, { pause: () => this.cb.pause() });

    // touch buttons: TUCK is held, the action button jumps on the snow and does tricks in the air
    const tuck = this.hud.querySelector('.tbtn.tuck') as HTMLElement;
    const setTuck = (down: boolean) => { this.input.setTuck(down); tuck.classList.toggle('down', down); };
    tuck.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); tuck.setPointerCapture(e.pointerId); setTuck(true); });
    for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) tuck.addEventListener(ev, () => setTuck(false));
    this.actBtn = this.hud.querySelector('.tbtn.act') as HTMLElement;
    this.actBtn.addEventListener('pointerdown', e => {
      e.preventDefault(); e.stopPropagation();
      this.input.press('jump');
      this.actBtn.classList.add('down'); setTimeout(() => this.actBtn.classList.remove('down'), 110);
    });

    // ---- main menu
    this.menu = this.el(`
      <div class="screen menu hidden">
        <div class="menu-top">
          <div class="pill wallet"><span class="coin"></span><span class="n">0</span></div>
          <div class="pill best"></div>
        </div>
        <div class="logo"><img class="logo-img" alt="Powder Panic" src="${logoUrl}"></div>
        <div class="menu-foot">
          <div class="tip">Outrun the avalanche to base camp</div>
          <button class="btn primary" data-a="play">${ICON.play}<span>PLAY</span></button>
          <button class="btn" data-a="board">${ICON.cup}<span>Leaderboard</span></button>
          <div class="btn-row"><button class="btn" data-a="how">${ICON.book}<span>How to play</span></button><button class="btn" data-a="settings">${ICON.gear}<span>Settings</span></button></div>
          ${ARCADE ? `<button class="btn" data-a="arcade">${ICON.back}<span>Back to arcade</span></button>` : ''}
          <div class="xbox-tip hidden"><b>Xbox:</b> hold the Menu button <i>☰</i> and choose <b>Use game controls</b> to play with the controller. Hold the View button <i>⧉</i> for full screen.</div>
          <div class="note">Prototype ${VERSION} · Level 1: The Great Descent<br>Festive music and sound made with Higgsfield</div>
        </div>
      </div>`);
    this.root.appendChild(this.menu);
    this.bestEl = this.menu.querySelector('.best')!;
    this.walletEl = this.menu.querySelector('.wallet .n')!;
    this.logoEl = this.menu.querySelector('.logo-img')!;
    this.noteEl = this.menu.querySelector('.xbox-tip')!;
    this.bannerEl = this.hud.querySelector('.district-banner')!;
    this.wire(this.menu, { play: () => this.cb.play(), board: () => this.openPanel('board'), how: () => this.openPanel('how'), settings: () => this.openPanel('settings'), arcade: goToArcade });

    // ---- pause
    this.pauseEl = this.el(`
      <div class="screen dim hidden">
        <div class="panel">
          <h2>Paused</h2>
          <button class="btn primary" data-a="resume">${ICON.play}<span>RESUME</span></button>
          <button class="btn" data-a="restart">${ICON.again}<span>Restart run</span></button>
          <div class="btn-row"><button class="btn" data-a="how">${ICON.book}<span>How to play</span></button><button class="btn" data-a="settings">${ICON.gear}<span>Settings</span></button></div>
          <button class="btn" data-a="menu">${ICON.home}<span>Main menu</span></button>
          ${ARCADE ? `<button class="btn" data-a="arcade">${ICON.back}<span>Back to arcade</span></button>` : ''}
        </div>
      </div>`);
    this.root.appendChild(this.pauseEl);
    this.wire(this.pauseEl, { resume: () => this.cb.resume(), restart: () => this.cb.restart(), menu: () => this.cb.toMenu(), how: () => this.openPanel('how'), settings: () => this.openPanel('settings'), arcade: goToArcade });

    // ---- game over
    this.over = this.el(`<div class="screen dim hidden"><div class="panel"></div></div>`);
    this.root.appendChild(this.over);
    this.wire(this.over, { restart: () => this.cb.restart(), menu: () => this.cb.toMenu(), ok: () => this.entryDone(), more: () => this.showStats() });
    this.over.addEventListener('click', e => this.entryClick(e));

    // ---- settings and how to play (shared by menu and pause)
    this.settingsEl = this.el(`<div class="screen dim hidden"><div class="panel"></div></div>`);
    this.root.appendChild(this.settingsEl);
    this.settingsEl.addEventListener('click', e => this.settingsClick(e));
    this.howEl = this.el(`<div class="screen dim hidden"><div class="panel"></div></div>`);
    this.root.appendChild(this.howEl);
    this.wire(this.howEl, { back: () => this.closePanel() });
    this.boardEl = this.el(`<div class="screen dim hidden"><div class="panel"></div></div>`);
    this.root.appendChild(this.boardEl);
    this.wire(this.boardEl, { back: () => this.closePanel() });

    this.fpsEl = this.el('<div class="fps hidden"></div>');
    this.root.appendChild(this.fpsEl);
    this.boot = this.el('<div class="boot">LOADING…</div>');
    this.root.appendChild(this.boot);
  }

  get panelOpen(): boolean { return this.panel !== 'none'; }
  private get padMode(): boolean { return this.input.padActive; }
  /** On a television nothing is a touch screen until a finger has actually touched it. */
  private get touchMode(): boolean { return !this.padMode && (this.input.touchSeen || (!this.tv && matchMedia('(pointer: coarse)').matches)); }

  // ---------------------------------------------------------------- television and controller (0.12.0)
  /**
   * The television layout: the whole interface is drawn larger (it is read from a sofa, and a console's browser
   * reports a 1080-line page), and kept clear of the screen's edges, which some televisions cut off.
   */
  setTv(on: boolean): void {
    this.tv = on;
    this.root.classList.toggle('tv', on);
    this.noteEl.classList.toggle('hidden', !on);
    const fit = () => { this.root.style.setProperty('--tv', String(Math.min(2, Math.max(1, window.innerHeight / 720)))); };
    if (on) { fit(); window.addEventListener('resize', fit); }
  }

  /** The controller came into use, or keys, mouse or touch took over again. */
  deviceChanged(): void {
    this.root.classList.toggle('pad', this.padMode);
    if (this.state === 'playing') { this.refreshControls(); const h = this.last.hint; this.last.hint = ''; this.setHint(h); }
    if (this.panel === 'how') this.renderHow();
    if (this.entry) this.renderOver();
    this.syncFocus();
  }

  /** The screen a controller is steering through, if any. */
  private get padScope(): HTMLElement | null {
    if (this.panel === 'settings') return this.settingsEl;
    if (this.panel === 'how') return this.howEl;
    if (this.panel === 'board') return this.boardEl;
    return this.state === 'menu' ? this.menu : this.state === 'paused' ? this.pauseEl : this.state === 'gameover' ? this.over : null;
  }

  private padButtons(scope: HTMLElement): HTMLElement[] {
    return ([...scope.querySelectorAll('button')] as HTMLElement[]).filter(b => b.getClientRects().length > 0);
  }

  private static keyOf(b: HTMLElement): string {
    const d = b.dataset;
    return d.set ? `[data-set="${d.set}"][data-v="${d.v}"]` : d.bind ? `[data-bind="${d.bind}"]` : d.a ? `[data-a="${d.a}"]` : '';
  }

  private setFocus(b: HTMLElement | null, reveal = false): void {
    if (this.padEl && this.padEl !== b) this.padEl.classList.remove('padfocus');
    this.padEl = b;
    if (!b) return;
    b.classList.add('padfocus');
    this.padKey = UIManager.keyOf(b);
    if (reveal) b.scrollIntoView({ block: 'nearest' });
  }

  /** Put the highlight back after a screen was shown or redrawn: on the same button if it is still there, else the main one. */
  private syncFocus(): void {
    const scope = this.padScope;
    if (!scope || !this.padMode || this.entry) { this.setFocus(null); return; }       // entering initials has its own highlight
    const all = this.padButtons(scope);
    const same = this.padKey ? all.find(b => UIManager.keyOf(b) === this.padKey) : undefined;
    const main = scope.querySelector('.btn.primary') as HTMLElement | null;
    this.setFocus(same ?? (main && all.includes(main) ? main : this.panel === 'how' ? all[all.length - 1] : all[0]) ?? null);
  }

  private scroller(scope: HTMLElement): HTMLElement | null {
    for (const el of [scope.firstElementChild as HTMLElement | null, scope]) if (el && el.scrollHeight > el.clientHeight + 2) return el;
    return null;
  }

  /** A controller's direction, A or B while a menu is up. */
  padNav(dir: PadNav): void {
    const scope = this.padScope;
    if (!scope || scope.classList.contains('locked')) return;
    if (this.entry) { this.entryNav(dir); return; }
    if (dir === 'back') {
      if (this.panel !== 'none') { this.cb.click(); this.closePanel(); }
      else if (this.state === 'paused') { this.cb.click(); this.cb.resume(); }
      else if (this.state === 'gameover') { this.cb.click(); this.cb.toMenu(); }
      return;
    }
    const all = this.padButtons(scope);
    if (!this.padEl || !all.includes(this.padEl)) { this.syncFocus(); if (dir !== 'accept') return; }
    const cur = this.padEl;
    if (!cur) return;
    if (dir === 'accept') { cur.click(); return; }
    const c = cur.getBoundingClientRect(), cx = c.left + c.width / 2, cy = c.top + c.height / 2;
    const vertical = dir === 'up' || dir === 'down', sign = dir === 'down' || dir === 'right' ? 1 : -1;
    let best: HTMLElement | null = null, bestScore = Infinity;
    for (const b of all) {
      if (b === cur) continue;
      const r = b.getBoundingClientRect();
      const dx = r.left + r.width / 2 - cx, dy = r.top + r.height / 2 - cy;
      const along = (vertical ? dy : dx) * sign;
      // going up or down, a button that spans the column counts as dead ahead however wide it is
      const across = vertical ? Math.max(0, r.left - cx, cx - r.right) : Math.abs(dy);
      // it must lie that way, and not merely be the next button along the same row
      if (along < 4 || (vertical ? along < r.height * 0.4 : across > Math.max(c.height, r.height) * 0.6)) continue;
      const score = along + across * (vertical ? 2 : 4);
      if (score < bestScore - 1) { bestScore = score; best = b; }       // near enough equal: the first (leftmost) wins
    }
    if (best) { this.cb.tick(); this.setFocus(best, true); }
    else if (vertical) this.padScroll(sign * 160);       // nothing further that way: move a long page instead
  }

  /** Scroll the open panel (the right stick, or a direction with nowhere left to go). */
  padScroll(pixels: number): void {
    const scope = this.padScope;
    const el = scope && this.scroller(scope);
    if (el) el.scrollTop += pixels;
  }

  // ---------------------------------------------------------------- screens
  show(state: GameState): void {
    this.state = state;
    this.panel = 'none';
    this.resetArmed = false;
    this.input.captureKey = null;
    this.hud.classList.toggle('hidden', state === 'boot' || state === 'menu');
    this.menu.classList.toggle('hidden', state !== 'menu');
    this.pauseEl.classList.toggle('hidden', state !== 'paused');
    this.over.classList.toggle('hidden', state !== 'gameover');
    this.settingsEl.classList.add('hidden');
    this.howEl.classList.add('hidden');
    this.boardEl.classList.add('hidden');
    if (state !== 'gameover') this.entryEnd();
    if (state !== 'boot') this.boot.classList.add('gone');
    if (state === 'menu') { this.refreshBest(); this.playLogo(); }
    if (state === 'playing') this.refreshControls();
    if (state !== 'playing') { this.warn.classList.add('hidden'); this.last.warn = false; this.setHint(''); this.rushFx.classList.remove('on'); this.last.rush = false; }
    this.padKey = '';
    this.syncFocus();
  }

  private refreshBest(): void {
    const b = this.save.data.best;
    this.bestEl.innerHTML = `${ICON.cup}<span>Best</span><b>${fmt(b.score)}</b>${b.time > 0 ? `<i>⛺ ${clock(b.time)}</i>` : ''}`;
    this.bestEl.classList.toggle('hidden', b.score <= 0);
    this.bestEl.title = b.score > 0 ? `Best distance ${fmt(b.distance)} m` : '';
    this.walletEl.textContent = fmt(this.save.data.wallet);
  }

  /** The name of a part of the mountain across the screen as she rides into it. */
  banner(name: string, tagline: string, fresh = false): void {
    const el = this.bannerEl;
    (el.querySelector('b') as HTMLElement).textContent = name;
    (el.querySelector('span') as HTMLElement).textContent = tagline;
    (el.querySelector('em') as HTMLElement).textContent = fresh ? 'First time down here' : '';
    el.classList.remove('on');
    void el.offsetWidth;
    el.classList.add('on');
  }

  /** Run the logo's entrance: it drops in and settles with a bounce. */
  playLogo(): void {
    this.logoEl.classList.remove('play');
    void (this.logoEl as HTMLElement).getBoundingClientRect();   // restart the animation
    this.logoEl.classList.add('play');
    this.cb.logoIn();
  }

  /** Touch buttons on touch devices, a reminder strip of keys or controller buttons otherwise. */
  private refreshControls(): void {
    const touch = this.touchMode;
    this.touch.classList.toggle('hidden', !touch);
    this.keys.classList.toggle('hidden', touch);
    if (this.padMode) {
      this.keys.innerHTML = [
        ['stick', '◄ ►', 'Carve'], ['a', 'A', 'Jump'], ['b', 'B', 'Duck'], ['x', 'X', 'Trick'], ['trig', 'RT', 'Tuck'], ['y', 'Y', 'Pause'],
      ].map(([cls, glyph, label]) => `<span><kbd class="pb ${cls}">${glyph}</kbd>${label}</span>`).join('');
    } else if (!touch) {
      const k = (a: Action) => keyLabel(this.input.bindings[a][0] ?? '').replace(/^(Left|Right) /, '');
      this.keys.innerHTML = [
        ['left', 'Left'], ['right', 'Right'], ['jump', 'Jump'], ['crouch', 'Duck'], ['tuck', 'Tuck'], ['trick', 'Trick'], ['pause', 'Pause'],
      ].map(([a, label]) => `<span><kbd>${k(a as Action)}</kbd>${label}</span>`).join('');
    }
  }

  private openPanel(p: Panel): void {
    this.panelFrom = this.state;
    this.panel = p;
    this.menu.classList.add('hidden'); this.pauseEl.classList.add('hidden');
    if (p === 'board') { this.boardEl.classList.remove('hidden'); this.renderBoard(); }
    if (p === 'settings') { this.settingsEl.classList.remove('hidden'); this.renderSettings(); }
    if (p === 'how') { this.howEl.classList.remove('hidden'); this.renderHow(); }
    this.padKey = '';
    this.syncFocus();
  }

  closePanel(): void {
    if (this.panel === 'none') return;
    this.save.save();
    this.show(this.panelFrom);
  }

  private renderHow(): void {
    const k = (a: Action) => this.input.bindings[a].map(keyLabel).join(' or ') || '—';
    const pad = `
      <h3>Controller</h3>
      <div class="how">
        <b>Left stick or D-pad ◄ ►</b><span>Carve into the next lane</span>
        <b>${PAD_LABELS.jump}, or push up</b><span>Jump. Press again in the air for a trick</span>
        <b>${PAD_LABELS.crouch}, or pull down</b><span>Duck under prayer flags, ice arches and branches. In the air: drop fast</span>
        <b>${PAD_LABELS.trick}</b><span>Trick (in the air)</span>
        <b>RT, LT, RB or LB</b><span>Hold to tuck: faster, and a quarter more points for the distance</span>
        <b>${PAD_LABELS.pause}</b><span>Pause. In menus: A chooses, B goes back, the right stick scrolls</span>
      </div>
      ${this.tv ? '<p>On an Xbox the controller starts as a pointer. Hold the Menu button and choose Use game controls, and it plays the game instead. Hold the View button for full screen.</p>' : ''}`;
    const padFirst = this.padMode || this.tv;
    this.howEl.firstElementChild!.innerHTML = `
      <h2>How to play</h2>
      <p>Pema has woken the mountain. Ride down from the summit with the avalanche on your tail, dodge, jump and duck everything in the way, and collect coins. Three knocks and you are down, and if the snow catches you it is over.</p>
      <p>Reach ${fmt(CFG.score.goal)} points and base camp comes into view. Cross the line at the bottom to finish Level 1.</p>
      ${padFirst ? pad : ''}
      <h3>Touch</h3>
      <div class="how">
        <b>Swipe ← →</b><span>Carve into the next lane</span>
        <b>Swipe ↑</b><span>Jump. Swipe up again in the air for a trick</span>
        <b>Swipe ↓</b><span>Duck. In the air: drop fast</span>
        <b>JUMP button</b><span>Same as swipe up. Turns into TRICK in the air</span>
        <b>TUCK button</b><span>Hold to tuck: faster, and a quarter more points for the distance</span>
      </div>
      <h3>Keyboard</h3>
      <div class="how">
        <b>${k('left')}</b><span>Carve left</span>
        <b>${k('right')}</b><span>Carve right</span>
        <b>${k('jump')}</b><span>Jump, trick in the air</span>
        <b>${k('crouch')}</b><span>Duck</span>
        <b>${k('tuck')}</b><span>Tuck for speed (hold)</span>
        <b>${k('trick')}</b><span>Trick (in the air)</span>
        <b>${k('pause')}</b><span>Pause</span>
      </div>
      ${padFirst ? '' : pad}
      <h3>The avalanche</h3>
      <p>The gauge at the top shows how far behind you the avalanche is. It keeps pace with the mountain and surges forward every so often. A knock slows you down and lets it close in; tucking and turbo wax open the gap again. Once it is within about 15 m you will see it breaking behind you, throwing snowballs past you. Blue arrows on the snow point to the clear lanes.</p>
      <p>Watch for side slides: snow pouring off the bank into an outer lane. A red SLIDE sign shows which side it is coming from. You cannot hop it, so steer into another lane.</p>
      <h3>Scoring</h3>
      <p>Tricks, clean jumps and close calls build your combo, and the combo raises the score multiplier up to x${CFG.score.maxMultiplier}. A knock, or leaving it too long, drops it. Every snow kicker throws you into a backflip, a cork or a front flip by itself, and leaves time for one more trick of your own.</p>
      <p>A run in the top ten goes on the leaderboard under three initials. The table is kept on this device and starts with ten house scores to beat, from the pika on 1,000 to the yeti on 70,000.</p>
      <h3>Power-ups</h3>
      <div class="how pu">
        ${POWERUP_IDS.map(id => `<b><img alt="" src="${powerUpIconUrl(id, POWERUPS[id].colour)}">${POWERUPS[id].short}</b><span>${({ rush: 'Turbo wax: a burst of speed. Smash through anything in your way for points', magnet: 'Pulls in coins from every lane', shield: 'Takes one knock for you', double: 'Everything scores double' } as Record<PowerUpId, string>)[id]}</span>`).join('')}
      </div>
      <button class="btn" data-a="back">${ICON.back}<span>Back</span></button>`;
  }

  // ---------------------------------------------------------------- settings
  private renderSettings(): void {
    const s = this.save.data.settings;
    const seg = (name: string, options: [string, string][], current: string) =>
      `<div class="seg">${options.map(([v, label]) => `<button data-set="${name}" data-v="${v}" class="${v === current ? 'on' : ''}">${label}</button>`).join('')}</div>`;
    const swipe = s.swipe < 0.9 ? '0.7' : s.swipe > 1.1 ? '1.4' : '1';
    this.settingsEl.firstElementChild!.innerHTML = `
      <h2>Settings</h2>
      <div class="opt"><span>Sound</span>${seg('sound', [['1', 'On'], ['0', 'Off']], s.sound ? '1' : '0')}</div>
      <div class="opt"><span>Music</span>${seg('music', [['1', 'On'], ['q', 'Quiet'], ['0', 'Off']], !s.music ? '0' : s.musicQuiet ? 'q' : '1')}</div>
      <div class="opt"><span>Speed effects</span>${seg('speedfx', [['1', 'On'], ['0', 'Off']], s.speedFx ? '1' : '0')}</div>
      <div class="opt"><span>Vibration</span>${seg('vibration', [['1', 'On'], ['0', 'Off']], s.vibration !== false ? '1' : '0')}</div>
      <div class="opt"><span>Graphics</span>${seg('quality', [['auto', 'Auto'], ['low', 'Low'], ['medium', 'Med'], ['high', 'High']], s.quality)}</div>
      <div class="opt"><span>Swipe length</span>${seg('swipe', [['1.4', 'Short'], ['1', 'Normal'], ['0.7', 'Long']], swipe)}</div>
      <div class="opt"><span>3D models</span>${seg('models', [['1', 'On'], ['0', 'Off']], s.models ? '1' : '0')}</div>
      <h3>Keyboard controls</h3>
      <div class="binds">${ACTIONS.map(a => `<div class="bind"><span>${a.label}</span><button data-bind="${a.id}">${this.input.bindings[a.id].map(keyLabel).join(' / ') || '—'}</button></div>`).join('')}</div>
      <p>Choose a control, then press the key you want. Esc cancels.</p>
      <button class="btn small" data-a="defaults">Reset controls to default</button>
      <button class="btn small danger" data-a="reset">${this.resetArmed ? 'Tap again to erase scores and coins' : 'Reset progress'}</button>
      ${this.save.available ? '' : '<p>Saving is not available in this browser window, so scores will not be kept after you close it.</p>'}
      <button class="btn" data-a="back">${ICON.back}<span>Back</span></button>`;
    this.syncFocus();
  }

  private settingsClick(e: Event): void {
    const t = e.target as HTMLElement;
    const s = this.save.data.settings;
    const set = t.closest('[data-set]') as HTMLElement | null;
    const bind = t.closest('[data-bind]') as HTMLElement | null;
    const act = t.closest('[data-a]') as HTMLElement | null;
    if (!set && !bind && !act) return;
    this.cb.click();
    if (set) {
      const v = set.dataset.v!;
      switch (set.dataset.set) {
        case 'sound': s.sound = v === '1'; break;
        case 'music': s.music = v !== '0'; s.musicQuiet = v === 'q'; break;
        case 'speedfx': s.speedFx = v === '1'; break;
        case 'vibration': s.vibration = v === '1'; break;
        case 'quality': s.quality = v as QualitySetting; break;
        case 'swipe': s.swipe = parseFloat(v); break;
        case 'models': s.models = v === '1'; break;
      }
      this.resetArmed = false;
      this.save.save(); this.cb.applySettings(); this.renderSettings();
    } else if (bind) {
      const action = bind.dataset.bind as Action;
      this.resetArmed = false;
      this.renderSettings();
      const btn = this.settingsEl.querySelector(`[data-bind="${action}"]`) as HTMLElement;
      btn.classList.add('wait'); btn.textContent = 'Press a key…';
      this.input.captureKey = code => {
        if (code !== 'Escape') {
          // one key, one job: take it away from any other control
          for (const a of ACTIONS) s.bindings[a.id] = s.bindings[a.id].filter(c => c !== code);
          s.bindings[action] = [code];
          if (s.bindings.pause.length === 0) s.bindings.pause = ['Escape'];
          this.save.save(); this.cb.applySettings();
        }
        this.renderSettings();
      };
    } else if (act) {
      switch (act.dataset.a) {
        case 'back': this.closePanel(); break;
        case 'defaults':
          s.bindings = structuredClone(DEFAULT_BINDINGS);
          this.save.save(); this.cb.applySettings(); this.renderSettings();
          break;
        case 'reset':
          if (!this.resetArmed) { this.resetArmed = true; }
          else { this.resetArmed = false; this.cb.resetProgress(); }
          this.renderSettings();
          break;
      }
    }
  }

  // ---------------------------------------------------------------- game over
  gameOver(r: RunResult & { caught?: boolean }, records: { newBestScore: boolean; newBestDistance: boolean; newBestTime?: boolean }, placed: { rank: number; entry: BoardEntry } | null = null): void {
    this.overRun = { r, records, placed };
    this.statsOpen = false;
    // a run on the leaderboard: initials first. They start as the ones used last time, and then OK is already
    // chosen, so that one press keeps them
    this.entryEnd();
    if (placed) {
      const known = !!this.save.data.settings.name;
      this.entry = { chars: placed.entry.name.split(''), slot: known ? 3 : 0 };
      this.input.typing = e => this.entryKey(e);
    }
    this.renderOver();
    // a short lock so a swipe that was already under way cannot press a button
    this.over.classList.add('locked');
    setTimeout(() => this.over.classList.remove('locked'), 450);
    this.padKey = '';
    this.syncFocus();
  }

  private renderOver(): void {
    const run = this.overRun;
    if (!run) return;
    const { records, placed } = run;
    const r = run.r as RunResult & { caught?: boolean };
    const panel = this.over.firstElementChild as HTMLElement;
    const score = `<div><div class="stat-big">${fmt(r.score)}</div><div class="stat-label">Score</div></div>`;
    panel.classList.toggle('wide', !this.entry);
    if (this.entry && placed) {
      const en = this.entry;
      const how = this.padMode ? 'Up and down change a letter, A moves on' : this.touchMode ? 'Tap the arrows to change a letter' : 'Type them, or use the arrow keys, then Enter';
      panel.innerHTML = `
        <h2>${r.completed ? 'Base camp! Top ten!' : 'Top ten!'}</h2>
        <div class="badge">No. ${placed.rank} on the leaderboard</div>
        ${score}
        <p style="text-align:center">Enter your initials</p>
        <div class="initials">${en.chars.map((c, i) => `
          <div class="slot${i === en.slot ? ' on' : ''}" data-slot="${i}">
            <button data-step="1" aria-label="Next letter">▲</button><b>${c}</b><button data-step="-1" aria-label="Previous letter">▼</button>
          </div>`).join('')}
        </div>
        <p class="entry-how" style="text-align:center">${how}</p>
        <button class="btn primary${en.slot === 3 ? ' entry-on' : ''}" data-a="ok"><span>OK</span></button>`;
      return;
    }
    const b = this.save.data.best;
    const badge = placed ? `<div class="badge">No. ${placed.rank} on the leaderboard</div>`
      : records.newBestTime ? '<div class="badge">Quickest ride down</div>'
      : records.newBestScore ? '<div class="badge">New best score</div>' : records.newBestDistance ? '<div class="badge">New best distance</div>' : '';
    if (r.completed && !this.statsOpen) {
      panel.classList.remove('wide');
      panel.innerHTML = `
        <div class="complete-art" style="background-image:url(${basecampUrl})"><span>LEVEL 1 COMPLETE</span></div>
        <h2>You made it to base camp!</h2>
        ${badge}
        ${score}
        <div class="stats three">
          <div>${clock(r.time ?? 0)}<small>Time</small></div>
          <div>${fmt(r.coins)}<small>Coins</small></div>
          <div>${fmt(r.tricks)}<small>Tricks</small></div>
        </div>
        <p style="text-align:center">More of the mountain is coming: Level 2 is next on the list.</p>
        <div class="over-btns">
          <button class="btn primary" data-a="restart">${ICON.again}<span>RIDE AGAIN</span></button>
          <button class="btn" data-a="more">${ICON.cup}<span>Leaderboard</span></button>
          <button class="btn" data-a="menu">${ICON.home}<span>Main menu</span></button>
        </div>`;
      return;
    }
    const table = this.save.leaderboard();
    // level with a house score is enough; one of the player's own has to be beaten
    const last = table[table.length - 1];
    const need = placed ? '' : `<p style="text-align:center">${fmt(last.house ? last.score : last.score + 1)} gets you on the table</p>`;
    panel.innerHTML = `
      <div class="over-main">
        <h2>${r.completed ? 'Level 1 complete' : r.caught ? 'Buried by the avalanche!' : 'Wiped out!'}</h2>
        ${badge}
        ${score}
        <div class="stats three">
          <div>${r.completed ? clock(r.time ?? 0) : fmt(r.distance) + ' m'}<small>${r.completed ? 'Time' : 'Distance'}</small></div>
          <div>${fmt(r.coins)}<small>Coins</small></div>
          <div>${fmt(r.tricks)}<small>Tricks</small></div>
          <div>x${r.multiplier}<small>Best multiplier</small></div>
          <div>${Math.round((r.topSpeed ?? 0) * 2.237)} mph<small>Top speed</small></div>
          <div>${fmt(r.smashes ?? 0)}<small>Smashes</small></div>
        </div>
        <p style="text-align:center">Best score ${fmt(b.score)} · Best distance ${fmt(b.distance)} m</p>
      </div>
      <div class="over-board"><h3>Leaderboard</h3>${this.boardHtml(placed?.entry)}${need}</div>
      <div class="over-btns">
        <button class="btn primary" data-a="restart">${ICON.again}<span>RIDE AGAIN</span></button>
        <button class="btn" data-a="menu">${ICON.home}<span>Main menu</span></button>
      </div>`;
  }

  /** The level complete screen's Leaderboard button: the usual results with the table. */
  private statsOpen = false;
  private showStats(): void { this.statsOpen = true; this.renderOver(); this.padKey = ''; this.syncFocus(); }

  // ---------------------------------------------------------------- leaderboard (0.13.0)
  /** The top ten as a table. `mark` is the line to pick out (the run just finished). */
  private boardHtml(mark?: BoardEntry | null): string {
    return `<div class="board">${this.save.leaderboard().map((e, i) =>
      `<div class="row${e === mark ? ' me' : ''}${e.house ? ' house' : ''}"><i>${i + 1}</i><b>${e.name}</b><span>${fmt(e.score)}</span><small>${fmt(e.distance)} m</small></div>`).join('')}</div>`;
  }

  private renderBoard(): void {
    const mine = this.save.data.board.length;
    this.boardEl.firstElementChild!.innerHTML = `
      <h2>Leaderboard</h2>
      ${this.boardHtml()}
      <p style="text-align:center">${mine ? 'The ten best runs on this device.' : 'Ten house scores to beat. Get a run on the table and put your initials on it.'}</p>
      ${this.save.available ? '' : '<p style="text-align:center">Saving is not available in this browser window, so the table will not be kept after you close it.</p>'}
      <button class="btn" data-a="back">${ICON.back}<span>Back</span></button>`;
  }

  /** True while the game over screen is asking for initials. */
  get entering(): boolean { return !!this.entry; }

  private entryEnd(): void { this.entry = null; this.input.typing = null; }

  private entryStep(slot: number, by: number): void {
    const en = this.entry;
    if (!en || slot < 0 || slot > 2) return;
    const n = NAME_CHARS.length;
    en.chars[slot] = NAME_CHARS[(NAME_CHARS.indexOf(en.chars[slot]) + by + n) % n];
    en.slot = slot;
    this.cb.click();
    this.renderOver();
  }

  private entryMove(to: number): void {
    const en = this.entry;
    if (!en) return;
    const slot = Math.max(0, Math.min(3, to));
    if (slot !== en.slot) { en.slot = slot; this.cb.click(); this.renderOver(); }
  }

  /** Keep the initials: on the line that is already on the table, and for next time. */
  private entryDone(): void {
    const en = this.entry, placed = this.overRun?.placed;
    if (!en || !placed) return;
    const name = cleanName(en.chars.join(''));
    placed.entry.name = name;
    this.save.data.settings.name = name;
    this.save.save();
    this.entryEnd();
    this.renderOver();
    this.padKey = '';
    this.syncFocus();
  }

  /** Mouse and touch: the arrows above and below each letter, or the letter itself to choose it. */
  private entryClick(e: Event): void {
    if (!this.entry) return;
    const t = e.target as HTMLElement;
    const slot = t.closest('[data-slot]') as HTMLElement | null;
    if (!slot) return;
    const i = Number(slot.dataset.slot);
    const step = t.closest('[data-step]') as HTMLElement | null;
    if (step) this.entryStep(i, Number(step.dataset.step));
    else this.entryMove(i);
  }

  /** Keyboard: type the initials straight in, or use the arrows; Enter keeps them. */
  private entryKey(e: KeyboardEvent): void {
    const en = this.entry;
    if (!en || e.ctrlKey || e.metaKey || e.altKey) return;
    if (this.over.classList.contains('locked')) { e.preventDefault(); return; }
    const ch = e.key.length === 1 ? e.key.toUpperCase() : '';
    if (ch && NAME_CHARS.includes(ch)) {
      const slot = en.slot > 2 ? 0 : en.slot;          // typing with OK chosen starts the initials again
      en.chars[slot] = ch; en.slot = slot + 1;
      this.cb.click(); this.renderOver();
    } else if (e.code === 'Enter' || e.code === 'NumpadEnter') { this.cb.click(); this.entryDone(); }
    else if (e.code === 'Backspace' || e.code === 'ArrowLeft') this.entryMove(en.slot - 1);
    else if (e.code === 'ArrowRight' || e.code === 'Tab') this.entryMove(en.slot + 1);
    else if (e.code === 'ArrowUp') this.entryStep(en.slot, 1);
    else if (e.code === 'ArrowDown') this.entryStep(en.slot, -1);
    else return;
    e.preventDefault();
  }

  /** Controller: up and down change the letter, left and right (or A and B) move along, A on OK keeps them. */
  private entryNav(dir: PadNav): void {
    const en = this.entry;
    if (!en) return;
    if (dir === 'up') this.entryStep(en.slot, 1);
    else if (dir === 'down') this.entryStep(en.slot, -1);
    else if (dir === 'left' || dir === 'back') this.entryMove(en.slot - 1);
    else if (dir === 'right') this.entryMove(en.slot + 1);
    else if (en.slot < 3) this.entryMove(en.slot + 1);
    else { this.cb.click(); this.entryDone(); }
  }

  // ---------------------------------------------------------------- HUD
  /** Called when a run starts: reset the HUD and decide whether to show hints. */
  startRun(): void {
    this.last = { hearts: -1, coins: -1, score: -1, dist: -1, mult: -1, segs: -1, air: false, warn: false, hint: '', mph: -1, vig: -1, rush: false, fast: false, prog: -1, gap: -1, av: -1 };
    this.popups.innerHTML = '';
    this.bannerEl.classList.remove('on');
    this.hintsActive = this.save.data.settings.hintsShown < 3;
    this.hintStage = 0;
    this.hintUntil = 0; this.hintDone = {};
    if (this.hintsActive) { this.save.data.settings.hintsShown++; this.save.save(); }
  }

  private setHint(id: string): void {
    if (this.last.hint === id) return;
    this.last.hint = id;
    for (const key in this.hintEls) this.hintEls[key].classList.toggle('on', key === id);
    if (!id) return;
    const touch = this.touchMode;
    const k = (a: Action) => this.input.bindings[a].slice(0, 2).map(keyLabel).join(' or ');
    const text: Record<string, string> = this.padMode
      ? { lr: 'Stick or D-pad left and right <br>to carve', up: 'A to jump', down: 'B to duck' }
      : touch
      ? { lr: 'Swipe left or right <br>to carve', up: 'Swipe up to jump', down: 'Swipe down to duck' }
      : { lr: `${k('left')} and ${k('right')} <br>to carve`, up: `${k('jump')} to jump`, down: `${k('crouch')} to duck` };
    this.hintEls[id].querySelector('.t')!.innerHTML = text[id];
  }

  /** Each move is taught until it has been tried once (or a few seconds pass). */
  noteAction(kind: 'lane' | 'jump' | 'crouch'): void {
    if (this.hintsActive) this.hintDone[kind] = true;
  }

  update(world: World): void {
    const p = world.player, sc = world.score, L = this.last;
    if (p.hearts !== L.hearts) {
      for (let i = 0; i < this.hearts.length; i++) {
        const lost = i >= p.hearts;
        if (lost && L.hearts > i) { this.hearts[i].classList.remove('pop'); void this.hearts[i].getBoundingClientRect(); this.hearts[i].classList.add('pop'); }
        this.hearts[i].classList.toggle('lost', lost);
      }
      L.hearts = p.hearts;
    }
    if (sc.coins !== L.coins) {
      this.coinText.textContent = fmt(sc.coins);
      if (L.coins >= 0) { this.coinPill.classList.remove('bump'); void this.coinPill.offsetWidth; this.coinPill.classList.add('bump'); }
      L.coins = sc.coins;
    }
    const score = Math.floor(sc.score);
    if (score !== L.score) { this.scoreEl.textContent = fmt(score); L.score = score; }
    const dist = Math.floor(sc.distance);
    if (dist !== L.dist) { this.distEl.textContent = fmt(dist) + ' m'; L.dist = dist; }
    if (sc.multiplier !== L.mult) {
      this.mult.textContent = 'x' + sc.multiplier;
      this.mult.classList.toggle('x1', sc.multiplier <= 1);
      if (sc.multiplier > L.mult && L.mult > 0) { this.mult.classList.remove('pulse'); void this.mult.offsetWidth; this.mult.classList.add('pulse'); }
      L.mult = sc.multiplier;
    }
    const segs = Math.ceil(sc.comboFraction * this.comboSegs.length);
    if (segs !== L.segs) { for (let i = 0; i < this.comboSegs.length; i++) this.comboSegs[i].classList.toggle('on', i < segs); L.segs = segs; }

    const air = !p.grounded && p.alive;
    if (air !== L.air) {
      this.actBtn.classList.toggle('air', air);
      this.actBtn.querySelector('.l')!.textContent = air ? 'TRICK' : 'JUMP';
      L.air = air;
    }

    // ---- pace: speedometer, a tightening vignette, and the rush glow
    const mph = Math.round(p.speed * 2.237);
    if (mph !== L.mph) { this.mphEl.textContent = mph + ' mph'; L.mph = mph; }
    const fast = mph >= 60;
    if (fast !== L.fast) { this.mphEl.classList.toggle('fast', fast); L.fast = fast; }
    const vig = Math.round(Math.min(1, Math.max(0, (p.speed - 16) / 20)) * 20) / 20;
    if (vig !== L.vig) { this.speedFx.style.opacity = String(vig); L.vig = vig; }
    const pu = world.powerups;
    const rush = pu.has('rush') && p.alive;
    if (rush !== L.rush) { this.rushFx.classList.toggle('on', rush); L.rush = rush; }
    for (const id of POWERUP_IDS) {
      const chip = this.chips[id];
      const on = pu.has(id) && p.alive;
      if (on !== chip.on) { chip.el.classList.toggle('on', on); chip.on = on; }
      if (on) {
        const frac = Math.round(pu.fraction(id) * 50) / 50;
        if (frac !== chip.frac) { chip.bar.style.transform = `scaleX(${frac})`; chip.el.classList.toggle('low', pu.time[id] < 2.5); chip.frac = frac; }
      }
    }

    // ---- the way down, and the avalanche on her tail
    const prog = Math.round(world.progress * 200) / 200;
    if (prog !== L.prog) {
      this.progFill.style.transform = `scaleX(${prog})`;
      this.progRider.style.left = `${prog * 100}%`;
      L.prog = prog;
    }
    const gap = Math.max(0, Math.round(world.gap));
    if (gap !== L.gap) {
      const A = CFG.avalanche;
      const close = Math.max(0, Math.min(1, 1 - gap / (A.rest * 1.6)));
      this.gauge.style.setProperty('--close', String(close));
      this.gaugeText.textContent = world.mode === 'won' ? 'SAFE' : gap + ' m';
      this.gauge.classList.toggle('danger', gap < A.warn && world.mode !== 'won');
      // the avalanche's place on the way down, just behind her
      this.progAva.style.left = `${Math.max(0, prog - Math.min(0.2, gap / 2000)) * 100}%`;
      L.gap = gap;
    }
    const warn = p.alive && world.mode === 'run' && world.gap < CFG.avalanche.warn * 0.6;
    if (warn !== L.warn) { this.warn.classList.toggle('hidden', !warn); L.warn = warn; }

    if (this.hintsActive) {
      const order = [['lane', 'lr'], ['jump', 'up'], ['crouch', 'down']] as const;
      while (this.hintStage < 3 && this.hintDone[order[this.hintStage][0]]) { this.hintStage++; this.hintUntil = 0; }
      if (this.hintStage < 3 && this.hintUntil === 0) this.hintUntil = world.time + (this.hintStage === 0 ? 8 : 6);
      if (this.hintStage < 3 && world.time > this.hintUntil) { this.hintStage++; this.hintUntil = 0; }
      const show = p.alive && this.hintStage < 3 && world.time > 0.8;
      this.setHint(show ? order[this.hintStage][1] : '');
      if (this.hintStage >= 3) this.hintsActive = false;
    } else if (L.hint) this.setHint('');
  }

  private slideEl!: HTMLElement; private shoutEl!: HTMLElement;
  private slideSide = 0; private shoutUntil = 0;

  /** A side slide is pouring in ahead from this side (-1 left, 1 right, 0 none). */
  slideWarn(side: number): void {
    if (side === this.slideSide) return;
    this.slideSide = side;
    this.slideEl.classList.toggle('hidden', !side);
    this.slideEl.classList.toggle('right', side > 0);
  }

  /** Pema shouts (a speech bubble by her head for a moment). */
  shout(text: string): void {
    this.shoutEl.firstElementChild!.textContent = text;
    this.shoutEl.classList.remove('hidden', 'pop'); void this.shoutEl.offsetWidth; this.shoutEl.classList.add('pop');
    this.shoutUntil = performance.now() + 1700;
  }

  /** Keep the bubble by her head: screen position in pixels, or null when she is off screen. */
  placeShout(x: number | null, y: number): void {
    if (this.shoutEl.classList.contains('hidden')) return;
    if (x === null || performance.now() > this.shoutUntil) { this.shoutEl.classList.add('hidden'); return; }
    // the television layout zooms the whole interface: undo that for a position measured on the screen
    const z = this.tv ? parseFloat(this.root.style.getPropertyValue('--tv')) || 1 : 1;
    this.shoutEl.style.transform = `translate(${(x / z).toFixed(0)}px, ${(y / z).toFixed(0)}px)`;
  }

  /** 0..1 while the camera looks back at the avalanche: the wall along the bottom gives way to the real thing. */
  lookBack(amount: number): void { this.hud.style.setProperty('--lb', amount.toFixed(2)); }

  popup(text: string, tone: 'good' | 'bad' | 'info'): void {
    while (this.popups.childElementCount >= 3) this.popups.firstElementChild!.remove();
    const d = document.createElement('div');
    d.className = 'popup ' + tone;
    d.textContent = text;
    d.addEventListener('animationend', () => d.remove());
    this.popups.appendChild(d);
  }

  /** Off = no flickering lines or pulsing at the screen edges (the mph, glow and power-ups stay). */
  setSpeedFx(on: boolean): void { this.hud.classList.toggle('calm', !on); }

  hurt(): void { this.hurtEl.classList.remove('on'); void this.hurtEl.offsetWidth; this.hurtEl.classList.add('on'); }

  setFps(text: string): void {
    this.fpsEl.classList.toggle('hidden', !this.showFps);
    if (this.showFps) this.fpsEl.textContent = text;
  }
}
