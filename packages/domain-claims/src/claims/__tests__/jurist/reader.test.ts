import { describe, expect, it } from 'vitest';
import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import type { TenantAuthority } from '@interdomestik/database/tenant-authority';
import { admitJurist, parsePage, parseReference } from './reader.test-support';

const binding = { tenantId: 'd1-a', principalId: 'jurist-a' };
const authority = (options: Parameters<typeof mintTestTenantAuthority>[1] = {}) =>
  mintTestTenantAuthority(binding.tenantId, {
    purpose: 'session',
    userId: binding.principalId,
    role: 'legal',
    ...options,
  });

describe('dormant jurist authority and request admission', () => {
  it('admits only the matching registered session principal', () => {
    expect(admitJurist(authority(), binding, Date.now())).toEqual(binding);
    for (const token of [
      null,
      {},
      authority({ purpose: 'test' }),
      authority({ role: 'staff' }),
      authority({ role: 'tenant_admin' }),
      authority({ userId: 'jurist-b' }),
      authority({ accessTenantId: 'd1-b' }),
      mintTestTenantAuthority('d1-b', { purpose: 'session', userId: 'jurist-a', role: 'legal' }),
    ])
      expect(admitJurist(token as TenantAuthority, binding, Date.now())).toBeNull();
  });

  it('refuses a registered session after its expiry', () => {
    const token = authority();
    expect(admitJurist(token, binding, Date.now() + 600_001)).toBeNull();
  });

  it('accepts normalized references and refuses caller scope fields', () => {
    expect(parseReference({ reference: 'KS-2026-0001' })).toBe('KS-2026-0001');
    expect(parseReference({ reference: 'MË-Ж-😀' })).toBe('MË-Ж-😀');
    expect(parseReference({ reference: 'D1-\ufffd' })).toBe('D1-\ufffd');
    expect(parseReference({ reference: '😀'.repeat(128) })).toBe('😀'.repeat(128));
    for (const input of [
      null,
      {},
      { reference: '' },
      { reference: ' A ' },
      { reference: 'a\n' },
      { reference: 'A'.repeat(129) },
      ...[
        '\u0000',
        '\u001f',
        '\u007f',
        '\u00a0',
        '\u1680',
        '\u2007',
        '\u2028',
        '\u202f',
        '\u205f',
        '\u3000',
        '\ufeff',
        '\ud800',
        '\udfff',
      ].map(value => ({ reference: `A${value}B` })),
      { reference: 'A', tenantId: 'd1-b' },
      { reference: 'A', principalId: 'jurist-b' },
      { reference: 'A', assignmentId: 'invented' },
    ])
      expect(parseReference(input)).toBeNull();
  });

  it('bounds deterministic reference pagination', () => {
    expect(parsePage({ limit: 2, after: 'A' })).toEqual({ limit: 2, after: 'A' });
    expect(parsePage({ limit: 100 })).toEqual({ limit: 100 });
    for (const after of ['D1-\ufffd', 'D1-😀']) {
      expect(parsePage({ limit: 1, after })).toEqual({ limit: 1, after });
    }
    for (const input of [
      null,
      {},
      { limit: 0 },
      { limit: 101 },
      { limit: 1.5 },
      { limit: 2, after: '' },
      { limit: 2, after: 'D1-\ud800' },
      { limit: 2, after: 'D1-\udfff' },
      { limit: 2, tenantId: 'd1-b' },
      { limit: 2, offset: 5 },
    ])
      expect(parsePage(input)).toBeNull();
  });
});
