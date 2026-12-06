export type LaneIndex = 0 | 1 | 2;

/** One frame of player intent, already translated from keys / swipes / buttons / a controller. */
export interface InputFrame {
  left: boolean;      // pressed this frame
  right: boolean;
  jump: boolean;
  crouch: boolean;
  crouchHeld: boolean;
  tuck: boolean;      // held: tuck down for speed
  trick: boolean;
}

export const EMPTY_INPUT: InputFrame = { left: false, right: false, jump: false, crouch: false, crouchHeld: false, tuck: false, trick: false };

/** Position and heading in world space. heading 0 faces -Z, positive turns right. `pitch` is the slope under it. */
export interface Pose { x: number; y: number; z: number; heading: number; }

export type GameState = 'boot' | 'menu' | 'playing' | 'paused' | 'gameover' | 'complete';

export type Quality = 'low' | 'medium' | 'high';
