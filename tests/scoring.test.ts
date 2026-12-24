import { describe, expect, it } from 'vitest';
import { CONFIG } from '../src/config';
import { Scoring } from '../src/logic/scoring';

describe('scoring', () => {
  it('raises the combo with destruction and resets it after 6 quiet seconds', () => {
    const s = new Scoring(1000);
    s.building(0, 100, 1);
    s.building(2, 100, 1);
    expect(s.combo).toBe(1 + 2 * CONFIG.scoring.comboStep);
    s.update(7.9);
    expect(s.combo).toBeGreaterThan(1);
    s.update(8.1);
    expect(s.combo).toBe(1);
  });
  it('multiplies points by the combo', () => {
    const s = new Scoring(1000);
    const first = s.building(0, 1000, 1);
    expect(s.building(1, 1000, 1)).toBe(Math.round(first * 1.5));
  });
  it('caps the combo', () => {
    const s = new Scoring(1000);
    for (let i = 0; i < 50; i++) s.building(i, 1, 1);
    expect(s.combo).toBe(CONFIG.scoring.maxCombo);
  });
  it('rewards chains and records the longest', () => {
    const s = new Scoring(1000);
    const a = s.building(0, 100, 1);
    const t = new Scoring(1000);
    expect(t.building(0, 100, 3)).toBe(a + 2 * CONFIG.scoring.chainBonus);
    expect(t.bestChain).toBe(3);
  });
  it('counts perfect drops and gives them more than good ones', () => {
    const s = new Scoring(1);
    expect(s.drop('perfect')).toBeGreaterThan(s.drop('good'));
    expect(s.drop('miss')).toBe(0);
    expect(s.perfects).toBe(1);
    expect(s.drops).toBe(3);
  });
  it('tracks destroyed share and progress to the target', () => {
    const s = new Scoring(1000);
    s.building(0, 1000 * CONFIG.run.targetShare * 0.5, 1);
    expect(s.progress).toBeCloseTo(0.5);
    s.building(0, 900, 1);
    expect(s.progress).toBe(1);
  });
  it('props keep a combo alive without growing it', () => {
    const s = new Scoring(1000);
    s.building(0, 1, 1);
    const c = s.combo;
    s.prop(5);
    s.update(10);
    expect(s.combo).toBe(c);
  });
});
