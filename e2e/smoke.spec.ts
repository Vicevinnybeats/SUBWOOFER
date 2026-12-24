import { expect, test, type Page } from '@playwright/test';

/* eslint-disable @typescript-eslint/no-explicit-any */
declare const __sub: any;

/** WebGPU is missing in headless browsers; the fallback notice is expected, everything else is not. */
function watch(page: Page): string[] {
  const bad: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') bad.push(m.text()); });
  page.on('pageerror', (e) => bad.push(e.message));
  return bad;
}
async function begin(page: Page): Promise<void> {
  // Low quality: this checks behaviour, and headless machines render in software.
  await page.goto('/?test&q=low');
  await page.waitForSelector('#boot.gone', { state: 'attached', timeout: 60_000 });
  const play = page.getByRole('button', { name: 'Play' });
  if (await page.evaluate(() => navigator.maxTouchPoints > 0)) await play.tap(); else await play.click();
  await page.waitForFunction(() => __sub.game.mode === 'run');
  await expect(page.locator('#hud')).toBeVisible();
}

test('a full run: load, play, collapse a building, end screen, play again', async ({ page }, info) => {
  const bad = watch(page);
  await begin(page);
  await expect(page.locator('#time')).toHaveText(/^[34]:\d\d$/);

  // Park in front of a building and hold the real BASS control until it is primed.
  await page.evaluate(() => {
    const g = __sub.game, b = g.layout.buildings.find((k: any) => !k.landmark && Math.abs(k.x) < 40 && k.z < -20);
    g.truck.teleport(0, b.z + 22, 0); __sub.input.hz = b.hz; __sub.input.tune(b.hz);
    g.pickTarget = () => { g.target = g.destruction.standing.has(b.id) ? b : null; };
    g.resonators.get(b.id).energy = 0.8; (window as any).B = b;
  });
  const touch = info.project.name === 'phone';
  if (touch) await page.locator('#bass').dispatchEvent('pointerdown', { pointerId: 5, pointerType: 'touch' }); else await page.keyboard.down('Space');
  await page.waitForFunction(() => __sub.game.resonators.get((window as any).B.id).ready, null, { timeout: 60_000 });
  // Drop on the beat of the audio clock.
  await page.evaluate((viaTouch) => new Promise<void>((done) => {
    const poll = setInterval(() => {
      const a = __sub.audio;
      if (Math.abs(a.clock.errorAt(a.heard())) > 0.03) return;
      clearInterval(poll);
      if (viaTouch) document.querySelector('#drop')!.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 6, pointerType: 'touch' }));
      else window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyE' }));
      done();
    }, 2);
  }), touch);
  await page.waitForFunction(() => !__sub.game.destruction.standing.has((window as any).B.id));
  expect(await page.evaluate(() => __sub.game.scoring.buildings)).toBeGreaterThan(0);
  expect(await page.evaluate(() => __sub.game.scoring.score)).toBeGreaterThan(0);

  await page.evaluate(() => { __sub.game.run.timeLeft = 0.05; });
  await expect(page.locator('#end')).toBeVisible({ timeout: 60_000 });
  for (const t of ['Biggest chain', 'Perfect drops', 'Destroyed']) await expect(page.locator('#end')).toContainText(t);
  await page.locator('#again').click();
  await page.waitForFunction(() => __sub.game.mode === 'run' && __sub.game.scoring.score === 0, null, { timeout: 60_000 });
  expect(bad).toEqual([]);
});

test('touch targets are big enough and nothing scrolls', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone');
  const bad = watch(page);
  await begin(page);
  for (const id of ['gas', 'brake', 'bass', 'drop', 'pause', 'stick', 'tuner']) {
    const r = (await page.locator(`#${id}`).boundingBox())!;
    expect(Math.min(r.width, r.height), id).toBeGreaterThanOrEqual(56);
    expect(r.x, id).toBeGreaterThanOrEqual(0); expect(r.y, id).toBeGreaterThanOrEqual(0);
    expect(r.x + r.width, id).toBeLessThanOrEqual(844); expect(r.y + r.height, id).toBeLessThanOrEqual(390);
  }
  expect(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight && document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  // Play goes full screen on phones; a full-screen window cannot be resized.
  await page.evaluate(() => (document.fullscreenElement ? document.exitFullscreen() : undefined));
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('#rotate')).toBeVisible();
  expect(bad).toEqual([]);
});
