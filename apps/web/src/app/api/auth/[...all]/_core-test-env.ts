import { vi } from 'vitest';

export function setProductionBuildEnv(doorHost?: string): void {
  vi.stubEnv('NODE_ENV', 'production');
  vi.stubEnv('VERCEL_ENV', undefined);
  if (doorHost) vi.stubEnv('NEUTRAL_DOOR_HOST', doorHost);
}
