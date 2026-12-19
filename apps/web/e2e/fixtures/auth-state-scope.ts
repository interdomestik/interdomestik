import { type TestInfo } from '@playwright/test';

import { getTenantFromTestInfo, type Tenant } from './auth.project';
import { e2eDoorHost } from './door-host';

export type AuthStateScope = Tenant | 'door-ks' | 'door-mk';

/**
 * Every lane runs on the one door. The front-door projects (which name their seeded tenant with
 * `x-tenant-id`) keep their own state files, so they never reuse a tenant lane's session. The
 * door match is exact on the configured authority: no prefix or pattern.
 */
export function getAuthStateScopeFromTestInfo(testInfo: TestInfo): AuthStateScope {
  const tenant = getTenantFromTestInfo(testInfo);
  const baseURL = testInfo.project.use.baseURL?.toString();
  const authority = baseURL ? new URL(baseURL).host.toLowerCase() : '';
  const doorProject = Boolean(testInfo.project.use.extraHTTPHeaders?.['x-tenant-id']);

  if (doorProject && authority === e2eDoorHost().toLowerCase() && tenant !== 'pilot') {
    return tenant === 'mk' ? 'door-mk' : 'door-ks';
  }

  return tenant;
}
