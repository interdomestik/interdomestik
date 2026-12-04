import { defineConfig, devices } from '@playwright/test';
import { configuredDoorOrigin } from './e2e/door-7b/door-origin';

const origin = configuredDoorOrigin();

// Playwright 1.63 captures failure-only DOM snapshots separately from trace and screenshot.
process.env.PLAYWRIGHT_NO_COPY_PROMPT = '1';

export default defineConfig({
  testDir: './e2e/door-7b',
  testMatch:
    process.env.PW_DOOR_7B_CREDENTIAL_WITNESS === '1'
      ? '**/credential-artifact.witness.ts'
      : '**/*.evidence.ts',
  outputDir: './test-results/door-7b',
  reporter: 'list',
  timeout: 90_000,
  expect: { timeout: 15_000 },
  retries: 0,
  workers: 1,
  projects: [
    {
      name: 'door-7b',
      use: {
        ...devices['Desktop Chrome'],
        baseURL: origin,
        serviceWorkers: 'block',
        trace: 'off',
        screenshot: 'off',
        video: 'off',
        launchOptions: {
          // Route interception does not cover redirect hops. Chromium may connect directly
          // only to the selected scheme, loopback host and port, even on a redirect.
          args: [
            '--proxy-server=http://127.0.0.1:1',
            `--proxy-bypass-list=<-loopback>;${origin}`,
            '--disable-quic',
            '--force-webrtc-ip-handling-policy=disable_non_proxied_udp',
          ],
        },
      },
    },
  ],
});
