import { defineConfig, devices } from '@playwright/test';
// Each layout gets its own server and throwaway database, so both can run at the same time.
const server = (port: number) => ({
  command: `node tests/e2e/server.mjs ${port}`, url: `http://localhost:${port}/`, reuseExistingServer: false, timeout: 60_000,
});
export default defineConfig({
  testDir: 'tests/e2e', workers: 2, fullyParallel: false, timeout: 20_000, reporter: 'list',
  use: { trace: 'retain-on-failure', contextOptions: { reducedMotion: 'reduce' } },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 }, baseURL: 'http://localhost:8791' } },
    { name: 'mobile', use: { ...devices['Pixel 7'], baseURL: 'http://localhost:8792' } },
  ],
  webServer: [server(8791), server(8792)],
});
