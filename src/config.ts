/** Every number that decides how the game feels. Metres, seconds, radians unless noted. */
const deg = Math.PI / 180;
export const CONFIG = {
  plane: {
    /** Main wheels to nose wheel. Shorter swings faster. */
    wheelbase: 10,
    maxPush: 5.2, maxPull: 2.4,
    /** Planes are heavy: slow to start, slow to stop. */
    accel: 1.7, brake: 2.6, coast: 1.5,
  },
  tug: {
    barLength: 4.6, maxAngle: 62 * deg,
    /** How eagerly the tug follows the thumb, and how fast it can scoot round the nose. */
    follow: 3.4, swingRate: 1.25, swingStill: 0.35,
    /** Past this angle the tug wants to keep going: the jackknife you have to catch. */
    jackAngle: 34 * deg, jackPull: 0.16,
  },
  bar: { angle: 60 * deg, power: 2.6, base: 0.5, bySpeed: 0.62, rise: 5, fall: 3, warn: 0.62, snapHold: 0.35 },
  runaway: { slope: 1.0, maxSpeed: 7, minWarning: 3.0, castor: 2.4, chockPeriod: 1.05, chockWindow: 0.17, chockBrake: 5.5, chockCooldown: 0.4, refit: 1.6 },
  hit: { scrape: 0.75, showClearance: 3, nearMiss: 1.0, tight: 0.35, forget: 2.2 },
  goal: { radius: 2.6, angle: 12 * deg, speed: 0.35 },
  clock: { departure: 50, latePerSecond: 90 },
  pay: { base: 1200, early: 25, nearMiss: 250, tight: 600, bar: 1450, chock: 35, scrape: 3800 },
  input: { deadzone: 8, steerPx: 95, throttlePx: 80, idlePush: 0.62 },
  crash: { slowmo: 0.13, slowFor: 1.5, settle: 1.7 },
  jobs: {
    marshal: { time: 34, from: 82, speed: 7.2, grow: 0.6, brake: 1.7, creep: 1.5, turn: 0.32, wander: 0.09, side: 1.3, along: 1.6, button: 34 },
    bags: { time: 45, from: 17, accel: 2.4, max: 5.5, brake: 3.4, dock: 0.9, dent: 0.5, crash: 2.2, count: 8, belt: 2.7, beltGrow: 0.16, half: 0.62, perfect: 0.14, size: 0.62 },
    fuel: { time: 34, ramp: 190, max: 330, dribble: 0.22, under: 22, perfect: 8, over: 14, flood: 170 },
    catering: { time: 48, up: 3.4, down: -2.6, drag: 1.5, low: 1, high: 4.3, tolerance: 0.34, settle: 0.45, roll: 1.35, count: 4, strikes: 3, bob: 0.3 },
    bridge: { time: 36, speed: 3.6, lag: 1.5, radius: 0.55, slow: 0.45, dent: 1.1, bump: 5.6 },
    toilet: { time: 36, swing: 2.1, port: 0.34, push: 2.1, drag: 1.7, half: 0.15, burst: 0.96, burstHold: 0.3, low: 0.1, fill: 0.115 },
    birds: { time: 45, speed: 5.4, ducks: 13, blast: 8.5, flee: 13, cooldown: 0.35, lane: 5.2, ahead: 6.5, wait: 1.3, strikes: 3 },
    engine: { time: 58, up: 1.1, down: 1.7, danger: 0.34, warm: 5.5, every: 2.5, strikes: 3 },
    suitcase: { time: 44, max: 11, accel: 9, turn: 3.6, slip: 22, slipFor: 0.4, reach: 3, bump: 3 },
  },
  jobPay: { base: 900, perfect: 60, early: 20 },
  route: { pushOut: 52, radius: 14, targetX: 15 },
  quality: { low: { dpr: 1.25, shadow: 1024 }, medium: { dpr: 1.75, shadow: 2048 }, high: { dpr: 2, shadow: 4096 } },
} as const;
