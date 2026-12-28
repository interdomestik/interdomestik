import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { drizzle } from 'drizzle-orm/pg-proxy';
import { expect, it, vi } from 'vitest';
import { readAgentHomeCrmContact } from './agent-home-contact-repository';

const hoisted = vi.hoisted(() => ({ run: vi.fn() }));

vi.mock('@interdomestik/database/tenant-authority-context', () => ({
  withTenantAuthority: hoisted.run,
}));

const authority = mintTestTenantAuthority('tenant-a', {
  userId: 'agent-a',
  branchId: 'branch-a',
  role: 'agent',
});

it('builds one ranked CRM-only query with own-record predicates for each clock', async () => {
  const execute = vi.fn((_query: string, _params: unknown[]) =>
    Promise.resolve({
      rows: [['lead-a', 'Contact', null, 'tenant-a', 'branch-a', 'agent-a']],
    })
  );
  const db = drizzle(execute);
  hoisted.run.mockImplementationOnce((_authority, read) => read(db));

  await expect(readAgentHomeCrmContact(authority)).resolves.toMatchObject({ leadId: 'lead-a' });
  expect(hoisted.run).toHaveBeenCalledExactlyOnceWith(authority, expect.any(Function));
  expect(execute).toHaveBeenCalledTimes(1);
  const [query, params] = execute.mock.calls[0];
  for (const [table, owner, count] of [
    ['crm_leads', 'agent_id', 1],
    ['crm_activities', 'agent_id', 2],
    ['crm_tasks', 'assigned_actor_id', 1],
  ] as const) {
    for (const [field, value] of [
      ['tenant_id', 'tenant-a'],
      ['branch_id', 'branch-a'],
      [owner, 'agent-a'],
    ] as const) {
      const predicates = [
        ...query.matchAll(new RegExp(`"${table}"\\."${field}" = \\$(\\d+)`, 'g')),
      ];
      expect(predicates.map(([, parameter]) => params[Number(parameter) - 1])).toEqual(
        Array(count).fill(value)
      );
    }
  }
  expect(query).toMatch(/order by least\(.+ asc nulls last, coalesce\(.+ asc nulls first/s);
  expect(query).not.toContain('member_leads');
  expect(params.at(-1)).toBe(1);
});

it.each([
  { userId: 'agent-a', role: 'agent', branchId: null },
  { userId: 'office-a', role: 'staff', branchId: 'branch-a' },
])('refuses to query for $role with branch $branchId', principal => {
  hoisted.run.mockClear();
  expect(() => readAgentHomeCrmContact(mintTestTenantAuthority('tenant-a', principal))).toThrow(
    'Agent contact read requires agent branch scope'
  );
  expect(hoisted.run).not.toHaveBeenCalled();
});
