import { defineConfig, devices } from '@playwright/test';
// Each project gets its own server and throwaway database, so all can run at the same time and none meets the sign-in limit.
const PART = /choose|library/;
const server = (port: number) => ({
  command: `node tests/e2e/server.mjs ${port}`, url: `http://localhost:${port}/`, reuseExistingServer: false, timeout: 60_000,
});
const desktop = { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } };
export default defineConfig({
  testDir: 'tests/e2e', workers: 4, fullyParallel: false, timeout: 20_000, reporter: 'list',
  use: { trace: 'retain-on-failure', contextOptions: { reducedMotion: 'reduce' } },
  projects: [
    { name: 'desktop', grepInvert: PART, use: { ...desktop, baseURL: 'http://localhost:8791' } },
    { name: 'mobile', grepInvert: PART, use: { ...devices['Pixel 7'], baseURL: 'http://localhost:8792' } },
    { name: 'desktop-2', grep: PART, use: { ...desktop, baseURL: 'http://localhost:8793' } },
    { name: 'mobile-2', grep: PART, use: { ...devices['Pixel 7'], baseURL: 'http://localhost:8794' } },
  ],
  webServer: [8791, 8792, 8793, 8794].map(server),
});
