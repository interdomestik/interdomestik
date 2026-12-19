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

/** The door origin; `https:` serves a door behind TLS (the host never changes). */
export function e2eDoorOrigin(
  env: Record<string, string | undefined> = process.env,
  protocol: 'http:' | 'https:' = 'http:'
): string {
  return new URL(`${protocol}//${e2eDoorHost(env)}`).origin;
}

/** Host comparison through URL parsing: lower case, default ports dropped, scheme ignored. */
export function isDoorAuthority(origin: string): boolean {
  return new URL(origin).host === new URL(e2eDoorOrigin()).host;
}

/**
 * A front-door project: it runs on the configured door and names its seeded tenant with
 * `x-tenant-id` (front-door-ks/mk, setup-door-ks, smoke-door). Tenant lanes run on the same door
 * without that header. The config selects door-only specs per project; specs assert this instead
 * of skipping, so a lane cannot pass with zero door tests.
 */
export function isFrontDoorProject(info: TestInfo): boolean {
  const baseURL = info.project.use.baseURL?.toString();
  if (!baseURL || !info.project.use.extraHTTPHeaders?.['x-tenant-id']) return false;
  return isDoorAuthority(baseURL);
}
