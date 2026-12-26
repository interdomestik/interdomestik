import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { vi } from 'vitest';

const caseOpen = vi.hoisted(() => ({
  recordCaseOpened: vi.fn(() => Promise.resolve()),
  recordCaseOpenRefused: vi.fn(() => Promise.resolve()),
}));
/** The session authority of a person who gets no staff reader. */
export const refusedAuthority = mintTestTenantAuthority('tenant-a', { userId: 'user-1' });

vi.mock('@/lib/case-open-record', () => caseOpen);
vi.mock('@/lib/tenant-authority.server', () => ({
  authorizeSessionUserTenant: () => Promise.resolve(refusedAuthority),
}));

export { caseOpen };
