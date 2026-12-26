import { defineConfig } from '@playwright/test';
import { hosted, origin } from './e2e/door-7b-hosted/hosted-origin';

const { storageOrigin } = hosted();
process.env.PLAYWRIGHT_NO_COPY_PROMPT = '1';

export default defineConfig({
  testDir: './e2e/door-7b-hosted',
  testMatch: '**/*.evidence.ts',
  outputDir: './test-results/door-7b-hosted',
  reporter: [['./e2e/door-7b-hosted/outcomes.ts']],
  workers: 1,
  retries: 0,
  forbidOnly: true,
  timeout: 300_000,
  expect: { timeout: 15_000 },
  projects: [
    {
      name: 'door-7b-hosted',
      use: {
        browserName: 'chromium',
        baseURL: origin,
        serviceWorkers: 'block',
        trace: 'off',
        screenshot: 'off',
        video: 'off',
        ignoreHTTPSErrors: false,
        launchOptions: {
          // Chromium applies the proxy to every hop, including redirects invisible to route().
          args: [
            '--proxy-server=http://127.0.0.1:1',
            `--proxy-bypass-list=<-loopback>;${origin}:443;${storageOrigin}:443`,
            '--disable-quic',
            '--force-webrtc-ip-handling-policy=disable_non_proxied_udp',
          ],
        },
      },
    },
  ],
});
