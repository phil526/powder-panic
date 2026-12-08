// Central tuning values. Everything gameplay-related that is likely to be adjusted during play-testing lives here.

export const VERSION = '0.10.0';
export const GAME_NAME = 'Powder Panic';

export const CFG = {
  slope: {
    laneWidth: 3.0,        // metres between lane centres
    piste: 6.2,            // half width of the flat run before the banks start to rise
    bank: 34,              // how far out the snow banks reach each side
    bankHeight: 13,        // how high they rise at their outer edge
    chunkLength: 40,       // metres per slope segment
    bendRadius: 150,       // metres, the gentle carves of the run
    maxHeading: 0.62,      // radians; the run keeps heading down the mountain, it never doubles back
    grade: 0.36,           // metres of drop per metre along the run (about 20 degrees)
    runOutGrade: 0.04,     // the flat at the bottom, past the finish
  },
  speed: {
    start: 16,             // m/s at the start of a run
    max: 35,               // m/s top speed
    rampDistance: 1500,    // metres; larger = slower build-up
    accel: 9,
    brakeDecel: 24,
    hurtFactor: 0.55,      // speed kept straight after a knock
    tuckFactor: 1.28,      // cruising speed is multiplied by this while TUCK is held
    tuckAccel: 2.2,
    coastDecel: 7,
  },
  player: {
    halfWidth: 0.34,
    halfLength: 0.7,
    height: 1.62,
    crouchHeight: 0.95,
    laneSnap: 14,
    jumpVelocity: 7.9,
    gravity: 22,
    fastFallGravity: 60,
    crouchTime: 0.75,
    jumpBuffer: 0.14,
    hearts: 3,
    invulnerable: 1.7,
    rampLaunch: 10.6,
    rampMinSpeed: 13,
  },
  tricks: {
    duration: 0.44,
    list: [
      { id: 'indy', label: 'Indy grab', points: 100 },
      { id: 'nose', label: 'Nose grab', points: 110 },
      { id: 'method', label: 'Method', points: 120 },
      { id: 'tail', label: 'Tail grab', points: 110 },
      { id: 'spin360', label: '360 spin', points: 180 },
    ],
    ramp: [
      { id: 'backflip', label: 'Backflip', points: 250, duration: 0.78 },
      { id: 'cork', label: 'Cork 540', points: 300, duration: 0.8 },
      { id: 'frontflip', label: 'Front flip', points: 280, duration: 0.78 },
      { id: 'spin540', label: '540 spin', points: 300, duration: 0.8 },
    ],
  },
  score: {
    perMetre: 2.5,
    tuckBonus: 1.25,       // distance points while tucked
    coin: 10,
    nearMiss: 60,
    cleanHop: 40,
    comboTime: 6,
    comboPerLevel: 5,
    maxMultiplier: 3,
    goal: 50000,           // level 1 ends at the bottom of the mountain, once the score reaches this
  },
  spawn: {
    ahead: 280,
    firstRow: 80,
    gapTimeEasy: 1.4,
    gapTimeHard: 0.85,
    hardDistance: 3200,
    coinSpacing: 2.3,
    coinHeight: 0.95,
  },
  powerups: {
    first: 180,
    spacing: [260, 420] as [number, number],
    rushTime: 4.5,
    rushSpeed: 1.42,
    rushGrace: 1.2,
    magnetTime: 10,
    magnetReach: 18,
    shieldTime: 20,
    doubleTime: 12,
    smash: 40,
  },
  avalanche: {
    startGap: 26,          // metres behind the rider when the run starts (it breaks away right behind her)
    rest: 34,              // the gap it settles to while she rides at the mountain's pace
    pull: 0.013,           // how hard it closes a gap larger than `rest`
    pullClose: 0.0025,     // how slowly it lets a smaller gap open again (a knock costs her for a good while)
    surgeEvery: [20, 32] as [number, number],   // seconds between surges
    surge: 16,             // metres a surge eats into the gap, over about two seconds
    warn: 22,              // the gap at which the screen edges start to fill with snow
    finishSlow: 0.6,       // it runs out of steam on the flat at the bottom
  },
  camera: {
    back: 5.4,
    height: 3.6,
    lookAhead: 10,
    lookHeight: 0.6,
    fov: 62,
    fovLandscape: 52, backLandscape: 7.4, heightLandscape: 3.4,
    fovSpeedBoost: 17,
    fovRushBoost: 12,
    lateralFollow: 0.6,
  },
  fog: { near: 110, far: 520 },
};

export const LANE_X = [-CFG.slope.laneWidth, 0, CFG.slope.laneWidth];
