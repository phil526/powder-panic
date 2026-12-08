// Tiny typed event bus. Gameplay systems emit; audio, UI and effects listen.
// Gameplay code never touches the DOM, Web Audio or Three.js directly.

export interface GameEvents {
  coin: { streak: number; s: number; x: number; y: number };
  jump: { ramp: boolean };
  land: { hard: boolean };
  crouch: {};
  laneChange: { dir: number };
  hit: { hearts: number; kind: string };
  crash: { kind: string };
  trick: { id: string; label: string; points: number };
  trickFail: {};
  nearMiss: { points: number };
  cleanHop: { points: number };
  combo: { combo: number; multiplier: number };
  comboLost: {};
  powder: { s: number; x: number };
  popup: { text: string; tone: 'good' | 'bad' | 'info' };
  runStart: {};
  runEnd: { score: number; distance: number; coins: number; caught: boolean };
  powerup: { kind: string; label: string };
  powerupEnd: { kind: string };
  smash: { s: number; x: number; y: number };
  shieldBreak: {};
  whoosh: { big: boolean };
  /** The avalanche has surged forward. */
  surge: {};
  /** The avalanche has caught the rider. */
  caught: {};
  /** A new part of the mountain. */
  zone: { id: string; name: string };
  /** The score has reached the goal: the finish is coming up. */
  homeStretch: { s: number };
  /** Over the finish line at the bottom: level complete. */
  finish: { score: number; distance: number; coins: number; time: number };
  /** A heart given back (a new part of the mountain). */
  heart: { hearts: number };
  /** 0.9.0: a set piece: `warn` as it comes into view, `go` as it springs, `done` once she is through. */
  setPiece: { kind: string; phase: 'warn' | 'go' | 'done' };
  /** A yak in the next lane bellowed. */
  yak: {};
}

type Handler<T> = (payload: T) => void;

export class EventBus {
  private handlers = new Map<string, Handler<any>[]>();

  on<K extends keyof GameEvents>(type: K, fn: Handler<GameEvents[K]>): void {
    const list = this.handlers.get(type) ?? [];
    list.push(fn);
    this.handlers.set(type, list);
  }

  emit<K extends keyof GameEvents>(type: K, payload: GameEvents[K]): void {
    const list = this.handlers.get(type);
    if (!list) return;
    for (let i = 0; i < list.length; i++) list[i](payload);
  }
}
