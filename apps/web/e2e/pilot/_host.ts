import type { TestInfo } from '@playwright/test';

import { e2eDoorHost } from '../fixtures/door-host';

// One entry door (owner, 2026-12-19): every actor enters through the door; its session, never the
// host, names the tenant.
export function resolveActorHost(testInfo: TestInfo): string {
  if (process.env.C2_ACTOR_HOST) {
    return process.env.C2_ACTOR_HOST;
  }

  const baseURL = testInfo.project.use.baseURL?.toString();
  if (baseURL) {
    try {
      return new URL(baseURL).host;
    } catch {
      // Ignore malformed baseURL and fall through to the configured door.
    }
  }

  return e2eDoorHost();
}
