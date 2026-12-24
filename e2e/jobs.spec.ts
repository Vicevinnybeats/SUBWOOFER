import { expect, test, type Page } from '@playwright/test';
import { play } from './bots';

async function open(page: Page, query = '?test&q=low'): Promise<string[]> { const errors: string[] = []; page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); }); await page.goto(`/${query}`); await page.waitForFunction(() => '__game' in window); return errors; }
const JOBS = ['marshal', 'bridge', 'bags', 'fuel', 'catering', 'toilet', 'engine', 'birds', 'suitcase'];

for (const group of [JOBS.slice(0, 3), JOBS.slice(3, 6), JOBS.slice(6)]) test(`played well, these can be won: ${group.join(', ')}`, async ({ page }) => {
  const errors = await open(page);
  for (const id of group) { const r = await page.evaluate(play, [id, 'good', 80, 7] as const); expect(r, JSON.stringify(r)).toMatchObject({ over: true, win: true }); expect(r.total).toBeGreaterThan(900); await expect(page.locator('#report')).toContainText('Job done'); }
  expect(errors).toEqual([]);
});
test('after ramming traffic the tug can always drive away in some direction', async ({ page }) => {
  await open(page); const worst = await page.evaluate(() => {
    const T = (window as any).__game, A = T.app; T.stop(); A.start('suitcase'); const j = A.job, I = T.input; let low = 99;
    const run = (n: number): void => { for (let i = 0; i < n; i++) j.tick(1 / 60); };
    for (let k = 0; k < 8; k++) {
      const o = j.movers[k % 2]; o.x = -20 + k * 3; j.p = { x: o.x + Math.cos(k * 0.78) * 7, y: o.y - 5 }; j.a = k * 0.78; j.sp = 0; I.jx = Math.sign(o.x - j.p.x); I.jy = 1; run(60);
      const s = { x: j.p.x, y: j.p.y, a: j.a, m: j.movers.map((m: any) => m.x) }; let best = 0;
      for (let d = 0; d < 8; d++) { j.p = { x: s.x, y: s.y }; j.a = s.a; j.sp = 0; j.movers.forEach((m: any, i: number) => { m.x = s.m[i]; }); I.jx = Math.cos(d * Math.PI / 4); I.jy = Math.sin(d * Math.PI / 4); run(90); best = Math.max(best, Math.hypot(j.p.x - s.x, j.p.y - s.y)); }
      low = Math.min(low, best);
    }
    I.jx = I.jy = 0; return low;
  }); expect(worst).toBeGreaterThan(4);
});
test('played badly, jobs end in an incident report', async ({ page }) => {
  const errors = await open(page); for (const id of ['fuel', 'toilet', 'engine', 'birds', 'suitcase']) { const r = await page.evaluate(play, [id, 'wild', 80, 77] as const); expect(r, JSON.stringify(r)).toMatchObject({ over: true, win: false }); expect(r.total).toBeLessThan(0); } expect(errors).toEqual([]);
});
test('menu: every job opens and the way back works', async ({ page }) => {
  const errors = await open(page); await expect(page.locator('#menu .row')).toHaveCount(10); await expect(page.locator('#hud')).toHaveClass('off');
  for (const id of ['push', ...JOBS]) { const row = page.locator(`#menu [data-id=${id}]`); await row.scrollIntoViewIfNeeded(); expect((await row.boundingBox())!.height).toBeGreaterThanOrEqual(56); await row.click(); await expect(page.locator('#menu')).toBeHidden(); await expect(page.locator('#hint')).not.toHaveClass('off'); await page.locator('#back').click(); await expect(page.locator('#menu')).toBeVisible(); }
  expect(errors).toEqual([]);
});
test('a turnaround adds the jobs up, and best pay is remembered', async ({ page }) => {
  await open(page); await page.locator('#menu [data-id=all]').click();
  const a = await page.evaluate(play, ['', 'idle', 0, 7] as const); expect(a.over).toBe(false); expect(await page.evaluate(() => (window as any).__game.app.id)).toBe('marshal');
  const total = await page.evaluate(() => { const A = (window as any).__game.app, j = A.job; j.win('Test', 'Test'); for (let i = 0; i < 200; i++) A.update(1 / 60); return j.ledger.total; });
  await expect(page.locator('#retry')).toHaveText('Next: Bags'); await expect(page.locator('#report')).toContainText('This turnaround'); await page.locator('#jobs').click(); await expect(page.locator('#menu [data-id=marshal] i')).toHaveText(`€${total.toLocaleString('en-US')}`);
  await page.reload(); await expect(page.locator('#menu [data-id=marshal] i')).toHaveText(`€${total.toLocaleString('en-US')}`);
});
test('everything is on the side it is on at a real airport', async ({ page }) => {
  await open(page); const x = await page.evaluate(() => {
    const T = (window as any).__game, A = T.app; T.stop(); const at = (id: string, part: string): number => { A.start(id); A.update(1 / 60); const o = A.job[part]; o.updateWorldMatrix(true, false); return o.matrixWorld.elements[12]; };
    return { bridge: at('bridge', 'head'), toilet: at('toilet', 'body'), bags: at('bags', 'rig'), fuel: at('fuel', 'truck'), catering: at('catering', 'box'), firstEngine: at('engine', 'cone') };
  });
  // The plane faces the terminal, so its left is +x.
  for (const k of ['bridge', 'toilet'] as const) expect(x[k], k).toBeGreaterThan(1.5); for (const k of ['bags', 'fuel', 'catering', 'firstEngine'] as const) expect(x[k], k).toBeLessThan(-1.5);
});
