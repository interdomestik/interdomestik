import { afterEach, expect, it, vi } from 'vitest';
import type { TenantAuthority } from '../../../database/src/tenant-authority';
import {
  paymentPortTestScheduledAuthority,
  paymentPortTestSession,
} from '../../../database/test/exchange-rates.fixture';
import {
  commandAuthority,
  registeredCommandMatches,
} from './__tests__/registered-authority.test-support';

afterEach(() => vi.useRealTimers());
it('B2a accepts only the registered exact session principal and equal home/access tenant', () => {
  const authority = commandAuthority('home', 'finance', 'staff');
  expect(registeredCommandMatches(authority, 'home', 'finance', 'staff')).toBe(true);
  expect(registeredCommandMatches({} as TenantAuthority, 'home', 'finance', 'staff')).toBe(false);
  expect(registeredCommandMatches({ ...authority }, 'home', 'finance', 'staff')).toBe(false);
  expect(registeredCommandMatches(authority, 'foreign', 'finance', 'staff')).toBe(false);
  expect(registeredCommandMatches(authority, 'home', 'peer', 'staff')).toBe(false);
  expect(registeredCommandMatches(authority, 'home', 'finance', 'tenant_admin')).toBe(false);
  const foreign = paymentPortTestSession('home', 'finance', 'staff', null, 'foreign');
  expect(registeredCommandMatches(foreign, 'home', 'finance', 'staff')).toBe(false);
  expect(
    registeredCommandMatches(paymentPortTestScheduledAuthority('home'), 'home', 'finance', 'staff')
  ).toBe(false);
});
it('B2a rejects an expired registered session before entering the command transaction', () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
  const authority = commandAuthority('home', 'finance', 'staff');
  vi.advanceTimersByTime(10 * 60 * 1000);
  expect(registeredCommandMatches(authority, 'home', 'finance', 'staff')).toBe(false);
});
