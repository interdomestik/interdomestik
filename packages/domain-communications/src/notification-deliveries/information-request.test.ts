import type { TenantTransaction } from '@interdomestik/database';
import { auditLog, notifications } from '@interdomestik/database/schema';
import { PgDialect } from 'drizzle-orm/pg-core';
import type { SQL } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vitest';
import { enqueueClaimAssignedNotification } from './claim-assigned';
import {
  enqueueInformationRequestAnsweredNotification,
  enqueueInformationRequestCreatedNotification,
} from './information-request';

const pg = new PgDialect();
const scope = {
  tenantId: 'tenant-ks',
  claimId: 'claim-1',
  requestId: 'request-1',
  claimTitle: 'Car damage',
};

/** `users` models the recipient lock: only a row of the queried tenant is visible. */
function setup(users: Array<{ id: string; tenantId: string; role: string }> = []) {
  const lookups: Array<{ params: unknown[] }> = [];
  const select = vi.fn(() => ({
    from: () => ({
      where: (where: SQL) => ({
        for: () => {
          const { params } = pg.sqlToQuery(where);
          lookups.push({ params });
          const [tenantId, id] = params;
          return Promise.resolve(
            users
              .filter(user => user.tenantId === tenantId && user.id === id)
              .map(({ id: userId, role }) => ({ id: userId, role, emailVerified: true }))
          );
        },
      }),
    }),
  }));
  const values = vi.fn((rows: { id?: string } | Array<{ id?: string }>) => ({
    onConflictDoNothing: () => ({
      returning: () =>
        Promise.resolve((Array.isArray(rows) ? rows : [rows]).map(row => ({ id: row.id }))),
    }),
  }));
  const insert = vi.fn((_table: unknown) => ({ values }));
  const rowsFor = (table: unknown) =>
    insert.mock.calls.flatMap(([target], index) => {
      if (target !== table) return [];
      const written: unknown = values.mock.calls[index][0];
      return Array.isArray(written) ? written : [written];
    });
  return { tx: { select, insert } as unknown as TenantTransaction, lookups, rowsFor };
}

describe('information request notices', () => {
  it('notifies the claim member once per request, in the claim tenant', async () => {
    const h = setup([{ id: 'member-1', tenantId: 'tenant-ks', role: 'member' }]);
    await expect(
      enqueueInformationRequestCreatedNotification(h.tx, { ...scope, memberId: 'member-1' })
    ).resolves.toBe(true);
    expect(h.lookups).toEqual([{ params: ['tenant-ks', 'member-1'] }]);
    expect(h.rowsFor(notifications)).toEqual([
      expect.objectContaining({
        id: 'ntf_information_request:tenant-ks:request-1:in_app',
        tenantId: 'tenant-ks',
        userId: 'member-1',
        type: 'document_requested',
        content: 'Update on: Car damage',
        actionUrl: '/member/claims/claim-1',
      }),
    ]);
  });

  it('records an unrouted notice instead of reaching a member of another tenant', async () => {
    const h = setup([{ id: 'member-1', tenantId: 'tenant-mk', role: 'member' }]);
    await expect(
      enqueueInformationRequestCreatedNotification(h.tx, { ...scope, memberId: 'member-1' })
    ).resolves.toBe(false);
    expect(h.rowsFor(notifications)).toEqual([]);
    expect(h.rowsFor(auditLog)).toEqual([
      expect.objectContaining({
        tenantId: 'tenant-ks',
        action: 'notification.unrouted',
        entityType: 'claim_information_request',
        entityId: 'request-1',
        metadata: { kind: 'document_requested' },
      }),
    ]);
  });

  it('notifies the assigned staff member of an answer, keyed by request and document', async () => {
    const h = setup([{ id: 'staff-1', tenantId: 'tenant-ks', role: 'staff' }]);
    const answer = { ...scope, documentId: 'doc-1', staffId: 'staff-1' };
    await expect(enqueueInformationRequestAnsweredNotification(h.tx, answer)).resolves.toBe(true);
    await enqueueInformationRequestAnsweredNotification(h.tx, answer);
    const rows = h.rowsFor(notifications);
    expect(rows).toEqual([
      expect.objectContaining({
        id: 'ntf_information_request_answered:tenant-ks:request-1:doc-1:staff-1',
        tenantId: 'tenant-ks',
        userId: 'staff-1',
        type: 'information_request_answered',
        actionUrl: '/staff/claims/claim-1',
      }),
      rows[0],
    ]);
    expect(h.lookups).toEqual([
      { params: ['tenant-ks', 'staff-1'] },
      { params: ['tenant-ks', 'staff-1'] },
    ]);
  });

  it.each([
    { label: 'no assignee', staffId: null, users: [] },
    {
      label: 'an assignee of another tenant',
      staffId: 'staff-1',
      users: [{ id: 'staff-1', tenantId: 'tenant-mk', role: 'staff' }],
    },
    {
      label: 'an assignee who is no longer staff',
      staffId: 'staff-1',
      users: [{ id: 'staff-1', tenantId: 'tenant-ks', role: 'member' }],
    },
  ])('routes no answer notice to $label', async ({ staffId, users }) => {
    const h = setup(users);
    const answer = { ...scope, documentId: 'doc-1', staffId };
    await expect(enqueueInformationRequestAnsweredNotification(h.tx, answer)).resolves.toBe(false);
    expect(h.rowsFor(notifications)).toEqual([]);
    expect(h.rowsFor(auditLog)).toEqual([
      expect.objectContaining({
        action: 'notification.unrouted',
        metadata: { kind: 'information_request_answered' },
      }),
    ]);
    if (staffId === null) expect(h.lookups).toEqual([]);
  });

  it('writes one assignment notice per assignment to the staff inbox', async () => {
    const h = setup();
    const assignedAt = new Date('2026-12-08T10:00:00.000Z');
    const args = { ...scope, staffId: 'staff-2', assignedAt };
    await enqueueClaimAssignedNotification(h.tx, args);
    expect(h.rowsFor(notifications)).toEqual([
      expect.objectContaining({
        id: `ntf_claim_assigned:tenant-ks:claim-1:staff-2:${assignedAt.getTime()}`,
        tenantId: 'tenant-ks',
        userId: 'staff-2',
        type: 'claim_assigned',
        content: 'Update on: Car damage',
        actionUrl: '/staff/claims/claim-1',
      }),
    ]);
  });
});
