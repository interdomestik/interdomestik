import { createHmac } from 'node:crypto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { memberListViewer } from '@/server/domains/claims/member-list-viewer';
import { accountTabViewer } from './account-tab-viewer.server';

const key = 'fixture-account-tab-key';
const member = { id: 'member-a', tenantId: 'tenant-a', role: 'member' };

beforeEach(() => vi.stubEnv('BETTER_AUTH_SECRET', key));
afterEach(() => vi.unstubAllEnvs());

it('uses the account label, UTF-8 byte lengths and a 24-hex digest', () => {
  const person = { id: 'A:B', tenantId: 'ë:1', role: 'member' };
  expect(accountTabViewer(person)).toBe(
    createHmac('sha256', key)
      .update('account-tab:v1\0' + '4:ë:13:A:B6:member')
      .digest('hex')
      .slice(0, 24)
  );
  expect(accountTabViewer(member)).not.toBe(memberListViewer(member));
  expect(accountTabViewer({ ...member, id: 'a:b', tenantId: 'c' })).not.toBe(
    accountTabViewer({ ...member, id: 'b', tenantId: 'c:a' })
  );
});

it('preserves the existing member list viewer bytes', () => {
  expect(memberListViewer(member)).toBe(
    createHmac('sha256', key)
      .update('member-list-viewer:v1\0' + '8:tenant-a8:member-a')
      .digest('hex')
      .slice(0, 24)
  );
});
