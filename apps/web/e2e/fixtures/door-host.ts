import type { TestInfo } from '@playwright/test';
import { resolvePlaywrightNetwork } from '../../playwright-network';

/**
 * The one local door authority (`host:port`) every E2E lane uses (owner, 2026-12-19).
 * playwright.config.ts sets NEUTRAL_DOOR_HOST; the fallback is the config's default door.
 * No ida or tenant host is a door.
 */
export function e2eDoorHost(env: Record<string, string | undefined> = process.env): string {
  const configured = env.NEUTRAL_DOOR_HOST?.trim();
  if (configured) return configured;
  return `interdomestik.localhost:${resolvePlaywrightNetwork(env).PORT}`;
}

export function e2eDoorOrigin(env: Record<string, string | undefined> = process.env): string {
  return `http://${e2eDoorHost(env)}`;
}

/**
 * A front-door project: it runs on the configured door and names its seeded tenant with
 * `x-tenant-id` (front-door-ks/mk, setup-door-ks, smoke-door). Tenant lanes run on the same door
 * without that header.
 */
export function isFrontDoorProject(info: TestInfo): boolean {
  const baseURL = info.project.use.baseURL?.toString();
  if (!baseURL || !info.project.use.extraHTTPHeaders?.['x-tenant-id']) return false;
  return new URL(baseURL).host.toLowerCase() === e2eDoorHost().toLowerCase();
}
