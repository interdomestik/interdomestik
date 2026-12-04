/**
 * Setup Spec - Generate StorageState for Gate Tests
 * Tight, deterministic version for CI.
 */

import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { test as authTest, expect } from './fixtures/auth.fixture';
import { getAuthStateScopeFromTestInfo } from './fixtures/auth-state-scope';
import { codeLoginProofPaths } from '../../../scripts/ci/code-login-proof-paths.mjs';

const COOKIE_CONSENT_STORAGE_KEY = 'interdomestik_cookie_consent_v1';
const COOKIE_CONSENT_COOKIE_NAME = 'cookie_consent';

async function persistCookieConsent(page: Page) {
  await page.evaluate(
    ({ cookieName, storageKey }) => {
      window.localStorage.setItem(storageKey, 'accepted');
      document.cookie = `${cookieName}=accepted; Max-Age=${60 * 60 * 24 * 365}; Path=/; SameSite=Lax`;
    },
    {
      cookieName: COOKIE_CONSENT_COOKIE_NAME,
      storageKey: COOKIE_CONSENT_STORAGE_KEY,
    }
  );
}

authTest.describe('E2E Setup', () => {
  authTest('save auth storage state', async ({ page, saveState }, testInfo) => {
    const proof = codeLoginProofPaths();
    const stateDir =
      proof?.subdirectory('state') ?? path.resolve(__dirname, '..', '.playwright', 'state');
    // Ensure directory exists
    if (!fs.existsSync(stateDir)) {
      fs.mkdirSync(stateDir, { recursive: true });
    }

    // 1. Derive tenant/session state scope from explicit project context.
    const filename = `${getAuthStateScopeFromTestInfo(testInfo)}.json`;
    const outFile = proof?.file('state', filename) ?? path.join(stateDir, filename);

    console.log(`[Setup] Generating state -> ${outFile}`);

    // Perform login (using the robust saveState fixture)
    await saveState('member');
    await persistCookieConsent(page);

    // Extract storage state and save to the specific gate path
    await page.context().storageState({ path: outFile });

    for (const role of ['staff', 'admin', 'agent', 'branch_manager'] as const) {
      await saveState(role);
    }

    // Verify file exists
    expect(fs.existsSync(outFile)).toBeTruthy();
    expect(path.basename(outFile)).toBe(filename);
    console.log(`[Setup] Successfully saved state to ${outFile}`);
  });
});
