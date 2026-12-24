import { expect, test, type Page } from '@playwright/test';

interface Hook { game: { mode: string; flight: number; rig: { x: number; y: number; bar: number; speed: number }; ledger: { total: number; lines: Array<{ text: string }> }; act(): void; update(dt: number): void }; input: { steer: number; push: number | null; update(dt: number): void }; autopilot(): { steer: number; push: number | null }; stop(): void; draw(): void }
declare global { interface Window { __game: Hook } }

async function open(page: Page, query = '?test&q=low&job=push'): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(`/${query}`); await page.waitForFunction(() => window.__game); return errors;
}
/** Runs game time in fixed steps so the result does not depend on how fast the test machine draws. */
const drive = (page: Page, how: 'line' | 'straight' | 'greedy' | 'idle', until: string, limit = 60): Promise<string> => page.evaluate(([how, until, limit]) => {
  const { game, input } = window.__game, real = input.update; window.__game.stop();
  input.update = () => { const c = how === 'line' ? window.__game.autopilot() : how === 'straight' ? { steer: 0, push: 1 } : how === 'greedy' ? { steer: 1, push: 1 } : { steer: 0, push: null }; input.steer = c.steer; input.push = c.push; };
  for (let t = 0; t < limit && game.mode !== until && !(until === 'ready' && !document.querySelector<HTMLElement>('#action')!.hidden); t += 1 / 60) game.update(1 / 60);
  input.update = real; window.__game.draw(); return game.mode;
}, [how, until, limit] as const);

test('loads clean and the controls really push the plane', async ({ page }, info) => {
  const errors = await open(page); const { width, height } = page.viewportSize()!;
  await expect(page.locator('#hint')).toBeVisible();
  if (info.project.name === 'phone') {
    const cdp = await page.context().newCDPSession(page), at = (x: number, y: number) => [{ x, y }];
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(width / 2, height * 0.8) });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(width / 2 + 60, height * 0.8) });
    await page.waitForFunction(() => window.__game.game.rig.y > 28 && window.__game.game.rig.bar > 0.2); await expect(page.locator('#thumb i')).toBeVisible();
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } else { await page.keyboard.down('ArrowUp'); await page.keyboard.down('ArrowRight'); await page.waitForFunction(() => window.__game.game.rig.y > 28 && window.__game.game.rig.bar > 0.2); await page.keyboard.up('ArrowUp'); await page.keyboard.up('ArrowRight'); }
  await page.waitForFunction(() => Math.abs(window.__game.game.rig.speed) < 0.05 || window.__game.game.mode !== 'push');
  expect(await page.evaluate(() => [document.documentElement.scrollWidth <= innerWidth, scrollY])).toEqual([true, 0]); expect(errors).toEqual([]);
});

test('finishes a pushback and starts the next flight', async ({ page }) => {
  const errors = await open(page); await drive(page, 'line', 'ready');
  const go = page.locator('#action'); await expect(go).toHaveText('LET GO'); const b = (await go.boundingBox())!; expect(Math.min(b.width, b.height)).toBeGreaterThan(56);
  await go.dispatchEvent('pointerdown'); expect(await drive(page, 'idle', 'report')).toBe('report');
  await expect(page.locator('#report')).toContainText('Job done'); expect(await page.evaluate(() => window.__game.game.ledger.total)).toBeGreaterThan(1000);
  for (const id of ['#retry', '#jobs', '#snd', '#mot']) expect((await page.locator(id).boundingBox())!.height).toBeGreaterThanOrEqual(56);
  await page.locator('#retry').click(); expect(await page.evaluate(() => [window.__game.game.mode, window.__game.game.flight])).toEqual(['push', 1]); expect(errors).toEqual([]);
});

test('crashes, shows the bill and retries at once', async ({ page }) => {
  const errors = await open(page); expect(await drive(page, 'straight', 'crash')).toBe('crash'); expect(await drive(page, 'idle', 'report')).toBe('report');
  await expect(page.locator('#report')).toContainText('Incident report'); await expect(page.locator('#report')).toContainText('Lamp post');
  await page.locator('#retry').click(); expect(await page.evaluate(() => [window.__game.game.mode, Math.round(window.__game.game.rig.y)])).toEqual(['push', 26]); await expect(page.locator('#report')).toBeHidden(); expect(errors).toEqual([]);
});

test('a snapped bar can be saved with a well timed chock', async ({ page }) => {
  const errors = await open(page); await drive(page, 'greedy', 'runaway'); await expect(page.locator('#action')).toHaveText('CHOCKS!');
  const mode = await page.evaluate(() => { const g = window.__game.game, b = document.querySelector('#action')!; for (let i = 0; i < 400 && g.mode === 'runaway'; i++) { g.update(1 / 60); if (b.className === 'hot') g.act(); } return g.mode; });
  expect(mode).toBe('held'); expect(await drive(page, 'idle', 'push')).toBe('push'); expect(await page.evaluate(() => window.__game.game.ledger.lines.map((l) => l.text))).toContain('Tow bar, now two pieces'); expect(errors).toEqual([]);
});

test('reduced motion skips the slow motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' }); await open(page); await drive(page, 'straight', 'crash');
  expect(await drive(page, 'idle', 'report', 2.6)).toBe('report'); await expect(page.locator('#mot')).toHaveText('Reduced motion');
});
