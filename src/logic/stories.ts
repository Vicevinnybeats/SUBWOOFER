import type { Kind, Part } from './level';

/** What each accident costs and what the incident report says about it. */
export const COST: Record<Kind, number> = { post: 84000, catering: 61500, fuel: 148000, bags: 23400, car: 190000, jet: 410000, terminal: 72000, pond: 2400000 };
const HEAD: Record<Kind, string[]> = {
  post: ['{Part} met lamp post. Lamp post won.', 'Lamp post had been standing there since 1987.', 'The apron is now slightly darker.'],
  catering: ['212 chicken dinners are now on the apron.', 'Lunch has been served. To everyone. At once.', 'The catering truck did not see it coming. Nor did the soup.'],
  fuel: ['The fuel truck moved. Everyone else moved faster.', 'Smoking area closed until further notice.'],
  bags: ['Bags have been sorted by distance.', 'All luggage is now lost luggage.', 'One suitcase reached the correct aircraft.'],
  car: ["The director's car was new. Parts of it still are.", 'The director would like a word.', 'He had owned it since Tuesday.'],
  jet: ['Two planes now share one wing.', 'Neighbours have been introduced.', 'The other pilot has seen you.'],
  terminal: ['The tug has entered the departure hall.', 'Gate 1 is now a drive-through.'],
  pond: ['The aircraft is now a boat.', 'Passengers may exit by paddling.', 'The ducks have been offered an upgrade.'],
};
const PART: Record<Part, string> = { body: 'Nose', wingL: 'Wing', wingR: 'Wing', tailL: 'Tail', tailR: 'Tail', tug: 'Tug' };
export const headline = (k: Kind, part: Part, n: number): string => HEAD[k][n % HEAD[k].length]!.replace('{Part}', PART[part]);
export const NOTES = ['Passengers were told it was turbulence.', 'Cause: confidence.', 'The crew jumped clear and is being very quiet.', 'Witnesses say the tug “looked so sure”.', 'Captain has asked to walk next time.', 'Please return the wing to Lost and Found.'];
export const CLEAN = ['Nobody saw how close that was.', 'The captain has stopped screaming.', 'Textbook. Do not ask which book.', 'Tower is pretending not to be impressed.'];
export const RADIO = { start: ['Tower: push approved. Try to keep the wings.', 'Tower: you are clear. Mostly.', 'Captain: gently, please. I have coffee.'], late: 'Tower: your slot was a minute ago.', snap: 'Captain: why are we moving?', saved: 'Crew: new bar coming. Nobody panic.', scrape: 'Captain: what was that noise?', bar: 'Tug: the bar is making a sound.' };
