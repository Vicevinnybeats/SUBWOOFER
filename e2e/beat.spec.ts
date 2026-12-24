import { expect, test } from '@playwright/test';

/* eslint-disable @typescript-eslint/no-explicit-any */
declare const __sub: any;

/** 16-bit mono WAV with a kick every beat. */
function wav(bpm: number, seconds: number): Buffer {
  const rate = 22050, n = rate * seconds, b = Buffer.alloc(44 + n * 2), beat = 60 / bpm;
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) { const k = (i / rate) % beat; b.writeInt16LE(Math.round(Math.sin(2 * Math.PI * 60 * k) * Math.exp(-k * 16) * 26000), 44 + i * 2); }
  return b;
}

test('own beat: load a file, adjust it, keep settings, play on it', async ({ page }) => {
  const bad: string[] = [], sent: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') bad.push(m.text()); });
  page.on('pageerror', (e) => bad.push(e.message));
  page.on('request', (r) => { if (r.method() !== 'GET') sent.push(r.url()); });
  await page.goto('/?test&q=low');
  await page.waitForSelector('#boot.gone', { state: 'attached', timeout: 60_000 });
  // This test is about menus and audio: stop drawing the city so software rendering does not slow it down.
  await page.evaluate(() => __sub.stage.renderer.setAnimationLoop(null));
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('switch', { name: 'Reduced motion' }).click();
  await page.getByRole('button', { name: 'Use my beat' }).click();
  await page.locator('#file').setInputFiles({ name: 'mine.wav', mimeType: 'audio/wav', buffer: wav(140, 14) });
  await expect(page.locator('#bpm')).toHaveValue(/^(139|140)/, { timeout: 30_000 });
  await page.locator('#bpm').fill('141'); await page.locator('#off').fill('250');
  await page.getByRole('button', { name: 'Play with clicks' }).click();
  await expect(page.getByRole('button', { name: 'Stop' })).toBeVisible();
  await page.locator('#done').click();
  await page.getByRole('button', { name: 'Calibrate' }).click();
  await page.locator('#delay').fill('120');
  await page.locator('#done').click();
  await expect(page.locator('#dv')).toHaveText('120 ms');
  await page.locator('#done').click();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await page.waitForFunction(() => __sub.game.mode === 'run');
  expect(await page.evaluate(() => [__sub.audio.clock.bpm, __sub.audio.clock.offset, __sub.audio.userDelay, __sub.game.camera.reduced])).toEqual([141, 0.25, 0.12, true]);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('subwoofer.v1.settings')!).delayMs)).toBe(120);
  expect(sent).toEqual([]);
  expect(bad).toEqual([]);
});
