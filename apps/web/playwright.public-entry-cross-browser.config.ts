import { defineConfig, devices } from '@playwright/test';
import baseConfig from './playwright.config';

// This opt-in evidence config targets only the local door; the base config sets NEUTRAL_DOOR_HOST.
const baseURL = `http://${process.env.NEUTRAL_DOOR_HOST}/sq`; // NOSONAR -- local test transport only.
const extraHTTPHeaders = {};
const testMatch = [
  'gate/premium-free-start-result.spec.ts',
  'evidence/public-accident-safety-cross-browser.evidence.ts',
  'evidence/public-injury-safety-cross-browser.evidence.ts',
  'evidence/public-property-safety-cross-browser.evidence.ts',
  'evidence/public-flight-disruption-cross-browser.evidence.ts',
];

export default defineConfig({
  ...baseConfig,
  projects: [
    {
      name: 'public-entry-firefox',
      testMatch,
      use: { ...devices['Desktop Firefox'], baseURL, extraHTTPHeaders },
    },
    {
      name: 'public-entry-webkit',
      testMatch,
      use: { ...devices['Desktop Safari'], baseURL, extraHTTPHeaders },
    },
  ],
});
