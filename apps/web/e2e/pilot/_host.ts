import type { TestInfo } from '@playwright/test';

// The configuration names the port of this run in NEXT_PUBLIC_APP_URL.
const port = new URL(process.env.NEXT_PUBLIC_APP_URL ?? 'http://127.0.0.1:3000').port;
const DEFAULT_MK_HOST = `mk.127.0.0.1.nip.io:${port}`;

/** The Macedonian actor's host, whatever tenant the project itself belongs to. */
export const MK_ACTOR_HOST = process.env.C2_ACTOR_HOST ?? process.env.MK_HOST ?? DEFAULT_MK_HOST;

export function resolveActorHost(testInfo: TestInfo): string {
  if (process.env.C2_ACTOR_HOST) {
    return process.env.C2_ACTOR_HOST;
  }

  const forwardedHost = testInfo.project.use.extraHTTPHeaders?.['x-forwarded-host'];
  if (typeof forwardedHost === 'string' && forwardedHost.trim().length > 0) {
    return forwardedHost;
  }

  const baseURL = testInfo.project.use.baseURL?.toString();
  if (baseURL) {
    try {
      return new URL(baseURL).host;
    } catch {
      // Ignore malformed baseURL and fall through to env/default fallback.
    }
  }

  return process.env.MK_HOST ?? DEFAULT_MK_HOST;
}

export function isAlActorHost(host: string): boolean {
  return host.toLowerCase().startsWith('al.');
}
