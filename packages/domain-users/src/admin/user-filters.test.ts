import { describe, expect, it, vi } from 'vitest';

vi.mock('@interdomestik/database', () => ({
  eq: vi.fn((column, value) => ({ op: 'eq', column, value })),
  ilike: vi.fn((column, value) => ({ op: 'ilike', column, value })),
  inArray: vi.fn((column, values) => ({ op: 'inArray', column, values })),
  or: vi.fn((...parts) => ({ op: 'or', parts })),
  user: { role: 'user.role', name: 'user.name', email: 'user.email' },
}));
vi.mock('drizzle-orm', () => ({
  isNotNull: vi.fn(),
  isNull: vi.fn(),
}));

import { buildFilterConditions } from './user-filters';

describe('buildFilterConditions role filter', () => {
  it('lists every office case handler on the Staff tab', () => {
    const [condition] = buildFilterConditions({ role: 'admin,staff' }) as unknown as Array<{
      values: string[];
    }>;
    expect([...condition.values].sort()).toEqual(
      ['admin', 'branch_manager', 'staff', 'tenant_admin'].sort()
    );
  });

  it('keeps other role lists exact', () => {
    const [condition] = buildFilterConditions({ role: 'user,member' }) as unknown as Array<{
      values: string[];
    }>;
    expect(condition.values).toEqual(['user', 'member']);
  });

  it('keeps a single role exact', () => {
    expect(buildFilterConditions({ role: 'agent' })).toEqual([
      { op: 'eq', column: 'user.role', value: 'agent' },
    ]);
  });
});
