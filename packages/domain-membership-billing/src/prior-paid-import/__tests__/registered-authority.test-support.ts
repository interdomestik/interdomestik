import assert from 'node:assert/strict';
import {
  readTenantAuthority,
  type TenantAuthority,
} from '../../../../database/src/tenant-authority';
import { paymentPortTestSession } from '../../../../database/test/exchange-rates.fixture';

assert.ok(process.env.VITEST, 'B2a registered session proof requires the test runner');
export const commandAuthority = (tenant: string, actor: string, role: string): TenantAuthority =>
  paymentPortTestSession(tenant, actor, role);
export function registeredCommandMatches(
  authority: TenantAuthority,
  tenant: string,
  actor: string,
  role: string
): boolean {
  try {
    const descriptor = readTenantAuthority(authority);
    return (
      descriptor.purpose === 'session' &&
      descriptor.tenantId === tenant &&
      descriptor.accessTenantId === tenant &&
      descriptor.principal?.userId === actor &&
      descriptor.principal.role === role
    );
  } catch {
    return false;
  }
}
