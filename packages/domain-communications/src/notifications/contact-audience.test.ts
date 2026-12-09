import { officeAgentContactRequests } from '@interdomestik/database/schema';
import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import type { SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import { drizzle } from 'drizzle-orm/postgres-js';
import { describe, expect, it, vi } from 'vitest';

import { contactRequestInboxCondition, requiresContactPrincipal } from './contact-audience';
import { getNotificationsCore } from './get';
import { readInboxOwner } from './inbox-owner';
import { markAllAsReadCore, markAsReadCore } from './mark-read';

const { withPrincipalTenantContext, withTenantAuthority } = vi.hoisted(() => ({
  withPrincipalTenantContext: vi.fn(),
  withTenantAuthority: vi.fn(),
}));
vi.mock('@interdomestik/database/free-start-drafts', () => ({ withPrincipalTenantContext }));
vi.mock('@interdomestik/database/tenant-authority-context', () => ({ withTenantAuthority }));

const dialect = new PgDialect();
const selectOnly = drizzle.mock();
const activeRequestPolicy = "pg_catalog.row_security_active('public.office_agent_contact_requests'";

function owner(role: string, accessTenantId?: string, purpose: 'session' | 'test' = 'session') {
  const authority = mintTestTenantAuthority('tenant_ks', {
    userId: 'recipient',
    role,
    accessTenantId,
    purpose,
  });
  return readInboxOwner({ user: { id: 'recipient', role: 'untrusted' } }, authority);
}

describe('office/agent inbox link verification', () => {
  it('admits an agent request only if a visible same-tenant request links back to that recipient', () => {
    const query = dialect.sqlToQuery(contactRequestInboxCondition(selectOnly, owner('agent')));

    expect(query.sql).toContain('exists');
    expect(query.sql).toContain(activeRequestPolicy);
    expect(query.sql).toContain(
      '"office_agent_contact_requests"."tenant_id" = "notifications"."tenant_id"'
    );
    expect(query.sql).toContain(
      '"office_agent_contact_requests"."agent_notice_id" = "notifications"."id"'
    );
    expect(query.sql).toContain(
      '"office_agent_contact_requests"."agent_id" = "notifications"."user_id"'
    );
    expect(query.sql).not.toContain('"office_agent_contact_requests"."office_notice_id"');
    expect(query.params).toEqual([
      'office_agent_contact_requested',
      'office_agent_contact_outcome_recorded',
      'office_agent_contact_requested',
      '/agent/workspace',
    ]);
  });

  it.each(['staff', 'branch_manager'])(
    'admits only the exact terminal office link for %s',
    role => {
      const query = dialect.sqlToQuery(contactRequestInboxCondition(selectOnly, owner(role)));

      expect(query.sql).toContain('exists');
      expect(query.sql).toContain(activeRequestPolicy);
      expect(query.sql).toContain(
        '"office_agent_contact_requests"."office_notice_id" = "notifications"."id"'
      );
      expect(query.sql).toContain('"office_agent_contact_requests"."outcome" is not null');
      expect(query.sql).not.toContain('"office_agent_contact_requests"."agent_notice_id"');
      expect(query.params).toEqual([
        'office_agent_contact_requested',
        'office_agent_contact_outcome_recorded',
        'office_agent_contact_outcome_recorded',
        '/staff/claims',
      ]);
    }
  );

  it.each([
    owner('member'),
    owner('admin'),
    owner('tenant_admin'),
    owner('agent', 'tenant_mk'),
    owner('agent', undefined, 'test'),
  ])('blocks both linked notice types without a qualifying registered session', inboxOwner => {
    const query = dialect.sqlToQuery(contactRequestInboxCondition(selectOnly, inboxOwner));
    expect(query.sql).not.toContain('exists');
    expect(query.sql).not.toContain(activeRequestPolicy);
    expect(query.params).toEqual([
      'office_agent_contact_requested',
      'office_agent_contact_outcome_recorded',
    ]);
  });

  it('checks the linked, visible request in reads and both acknowledgement statements', async () => {
    const agent = owner('agent');
    const request = { session: { user: { id: agent.userId } }, authority: agent.authority };
    const statements: SQL[] = [];
    const query = {
      select: (fields: { id?: unknown }) =>
        fields.id === officeAgentContactRequests.id && Object.keys(fields).length === 1
          ? selectOnly.select({ id: officeAgentContactRequests.id })
          : query,
      from: () => query,
      leftJoin: () => query,
      orderBy: () => query,
      update: () => query,
      set: () => query,
      where: (predicate: SQL) => {
        statements.push(predicate);
        return query;
      },
      limit: () => Promise.resolve([]),
      returning: () => Promise.resolve([]),
    };
    withPrincipalTenantContext.mockImplementation((_authority, run) => run(query));

    await expect(getNotificationsCore(request)).resolves.toEqual([]);
    await expect(
      markAsReadCore({ ...request, notificationId: 'previously-visible' })
    ).resolves.toEqual({ success: false, error: 'Notification not found' });
    await expect(markAllAsReadCore(request)).resolves.toEqual({ success: true });

    expect(statements).toHaveLength(3);
    for (const statement of statements) {
      const parsed = dialect.sqlToQuery(statement);
      expect(parsed.sql).toContain(activeRequestPolicy);
      expect(parsed.sql).toContain(
        '"office_agent_contact_requests"."agent_notice_id" = "notifications"."id"'
      );
      expect(parsed.sql).toContain(
        '"office_agent_contact_requests"."agent_id" = "notifications"."user_id"'
      );
      expect(parsed.params).toContain('office_agent_contact_requested');
      expect(parsed.params).toContain('/agent/workspace');
    }
  });

  it('sets request RLS principal context for eligible inbox operations only', async () => {
    withPrincipalTenantContext.mockReset().mockResolvedValue([]);
    withTenantAuthority.mockReset().mockResolvedValue([]);
    const agent = owner('agent');
    const member = owner('member');
    expect(requiresContactPrincipal(agent)).toBe(true);
    expect(requiresContactPrincipal(member)).toBe(false);
    await getNotificationsCore({
      session: { user: { id: agent.userId } },
      authority: agent.authority,
    });
    await getNotificationsCore({
      session: { user: { id: member.userId } },
      authority: member.authority,
    });
    expect(withPrincipalTenantContext).toHaveBeenCalledExactlyOnceWith(
      agent.authority,
      expect.any(Function)
    );
    expect(withTenantAuthority).toHaveBeenCalledExactlyOnceWith(
      member.authority,
      expect.any(Function)
    );
  });
});
