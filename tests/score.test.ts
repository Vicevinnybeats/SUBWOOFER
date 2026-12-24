import { describe, expect, it } from 'vitest';
import { CONFIG } from '../src/config';
import { Clock, Ledger, NearMiss, cm, euro, missPay, settle } from '../src/logic/score';

describe('near misses', () => {
  it('pays once, after the gap opens again', () => { const n = new NearMiss(); expect(n.sample(1.5, false)).toBeNull(); expect(n.sample(0.4, false)).toBeNull(); expect(n.sample(0.9, false)).toBeNull(); expect(n.sample(2.5, false)).toBeCloseTo(0.4); expect(n.sample(3, false)).toBeNull(); });
  it('does not pay for a touch or a comfortable gap', () => { const n = new NearMiss(); n.sample(0.2, false); n.sample(0, true); n.sample(0.5, false); expect(n.sample(3, false)).toBeNull(); n.sample(1.4, false); expect(n.sample(3, false)).toBeNull(); });
  it('pays more for a tight one', () => { expect(missPay(0.2)).toBe(CONFIG.pay.tight); expect(missPay(0.8)).toBe(CONFIG.pay.nearMiss); });
});
describe('clock and pay', () => {
  it('counts down, then up, and says once that the flight is late', () => { const c = new Clock(); expect(c.text).toBe('0:50'); expect(c.tick(49)).toBe(false); expect(c.tick(2)).toBe(true); expect(c.tick(1)).toBe(false); expect(c.late).toBeCloseTo(2); expect(c.text).toBe('+0:01'); });
  it('rewards early flights and bills late ones', () => { const a = new Ledger(), c = new Clock(); c.tick(20); settle(a, c); expect(a.total).toBe(CONFIG.pay.base + 30 * CONFIG.pay.early); const b = new Ledger(), d = new Clock(); d.tick(60); settle(b, d); expect(b.total).toBe(CONFIG.pay.base - 10 * CONFIG.clock.latePerSecond); });
  it('adds up the bill', () => { const l = new Ledger(); l.add('Lamp post', -84000); l.add('Lamp post', -1000); l.add('Bonus', 500); expect(l.lines).toHaveLength(2); expect(l.damage).toBe(-85000); expect(l.total).toBe(-84500); });
  it('writes amounts', () => { expect(cm(0.314)).toBe('31 cm'); expect(cm(1.52)).toBe('1.5 m'); expect(euro(-84000)).toBe('−€84,000'); });
});
