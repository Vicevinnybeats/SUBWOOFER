/** Every gameplay tuning value lives here. Distances in metres, time in seconds. */
export const CONFIG = {
  bass: {
    minHz: 35,
    maxHz: 90,
    /** Tuning match is exactly 1 inside this error... */
    fullMatchHz: 2,
    /** ...and practically 0 beyond this one. */
    zeroMatchHz: 12,
    /** Energy per second at perfect tuning, point-blank, for a building of "mass 1". */
    gainPerSecond: 0.3,
    /** Energy lost per second while no useful bass reaches the building. */
    decayPerSecond: 0.05,
    /** Grace period before decay begins. */
    decayDelay: 0.8,
    fullRange: 14,
    maxRange: 46,
    /** Heat per second while bass is held, and cooling per second when not. */
    heatPerSecond: 0.105,
    coolPerSecond: 0.2,
    overheatSeconds: 4,
    tuneHzPerSecond: 22,
    wheelStepHz: 1,
  },
  stages: { rattle: 0.25, glass: 0.5, detach: 0.75, ready: 1 },
  drop: {
    perfectMs: 60,
    goodMs: 120,
    missEnergyLoss: 0.3,
    heatCost: 0.12,
    /** Radius and strength of the shockwave by judgement. */
    perfect: { radius: 62, power: 1.45, energy: 0.42 },
    good: { radius: 40, power: 1, energy: 0.22 },
    cooldown: 0.35,
  },
  beat: { bpm: 150, beatsPerBar: 4, phraseBars: 16 },
  scoring: {
    pointsPerTon: 1,
    prop: 60,
    perfectBonus: 1500,
    goodBonus: 400,
    chainBonus: 800,
    nearMiss: 350,
    landmarkBonus: 12000,
    comboWindow: 6,
    comboStep: 0.5,
    maxCombo: 8,
    /** Building volume (m^3) to points. */
    pointsPerCubicMetre: 0.22,
  },
  run: {
    seconds: 240,
    /** Share of the whole district's volume that wins the run. */
    targetShare: 0.4,
    /** Progress toward the target at which the landmark wakes up. */
    landmarkWake: 0.6,
    landmarkPerfects: 3,
    landmarkHz: 36,
  },
  truck: {
    mass: 9000,
    maxSpeed: 31,
    reverseSpeed: 9,
    accel: 12.5,
    brake: 22,
    coast: 2.2,
    grip: 7.5,
    driftGrip: 1.7,
    steerRate: 1.85,
    driftSteer: 1.4,
    minTurnRadius: 7,
    maxHealth: 100,
    /** Chunk kinetic damage: (mass in tonnes)*(speed) * scale. */
    debrisDamage: 0.16,
    /** A chunk at least this heavy (t) and this fast (m/s) landing on the truck ends the run. */
    crushMass: 14,
    crushSpeed: 7,
    nearMissRadius: 7,
  },
  chain: {
    /** Energy a neighbour gains per tonne*m/s of falling mass that hits it. */
    energyPerImpulse: 0.0011,
    maxPerHit: 0.34,
    /** Buildings that reach 100% from impacts fall by themselves after this delay. */
    autoCollapseDelay: 0.55,
  },
  physics: { step: 1 / 60, maxSubSteps: 4, gravity: 13.5 },
  music: { volume: 0.8 },
} as const;

export const COLORS = { cream: '#fff7e8', amber: '#ffc46b', navy: '#0a0d12' } as const;
