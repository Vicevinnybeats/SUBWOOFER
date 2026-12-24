import { expect, it } from 'vitest';
import { place, v } from '../src/logic/geom';
import { makeLevel } from '../src/logic/level';

it('on the stand, the left of the plane is +x: bridge there, bags, catering and fuel opposite', () => {
  const l = makeLevel(0), left = place(v(8.75, 1.67), l.start, l.start.a), right = place(v(8.75, -1.67), l.start, l.start.a);
  expect(left.x).toBeCloseTo(1.67); expect(left.y).toBeCloseTo(17.25); expect(right.x).toBeCloseTo(-1.67);
});
