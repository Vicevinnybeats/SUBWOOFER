import { defineConfig } from '@playwright/test';

const port = 4199;
export default defineConfig({
  testDir: 'e2e',
  timeout: 120_000,
  workers: 3,
  fullyParallel: true,
  use: { launchOptions: { args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] }, baseURL: `http://localhost:${port}`, trace: 'off' },
  projects: [
    { name: 'phone', use: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 } },
    { name: 'desktop', use: { viewport: { width: 1440, height: 900 } } },
  ],
  webServer: { command: `npx vite build && npx vite preview --port ${port} --strictPort`, port, reuseExistingServer: false, timeout: 60_000 },
});
