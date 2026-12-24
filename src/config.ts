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
  route: { pushOut: 52, radius: 14, targetX: 15 },
  quality: { low: { dpr: 1.25, shadow: 1024 }, medium: { dpr: 1.75, shadow: 2048 }, high: { dpr: 2, shadow: 4096 } },
} as const;
