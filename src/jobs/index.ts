import type { Job, Stage } from './job';
import { Birds, Bridge, Marshal, Suitcase } from './driving';
import { Bags, Catering, Engine, Fuel, Toilet } from './service';

export type JobId = 'marshal' | 'bridge' | 'bags' | 'fuel' | 'catering' | 'toilet' | 'birds' | 'suitcase' | 'engine' | 'push';
export interface Entry { id: JobId; name: string; blurb: string; make?: new (s: Stage, lvl: number) => Job }
/** Order of the departures board. Pushback runs in the Game class. */
export const JOBS: Entry[] = [
  { id: 'push', name: 'Pushback', blurb: 'Big plane, tiny tug' },
  { id: 'marshal', name: 'Marshal', blurb: 'Park it, not in the shop', make: Marshal },
  { id: 'bridge', name: 'Jet bridge', blurb: 'Do not spill the people', make: Bridge },
  { id: 'bags', name: 'Bags', blurb: 'Stack them. Higher.', make: Bags },
  { id: 'fuel', name: 'Fuel', blurb: 'Let go in time', make: Fuel },
  { id: 'catering', name: 'Catering', blurb: '212 chicken dinners', make: Catering },
  { id: 'toilet', name: 'Toilet truck', blurb: 'Stay in the green', make: Toilet },
  { id: 'engine', name: 'Engine start', blurb: 'Is anyone behind it?', make: Engine },
  { id: 'birds', name: 'Bird patrol', blurb: 'Honk at ducks', make: Birds },
  { id: 'suitcase', name: 'Lost suitcase', blurb: 'It will fall off', make: Suitcase },
];
/** One whole visit of one plane. */
export const TURNAROUND: JobId[] = ['marshal', 'bags', 'fuel', 'toilet', 'push'];
