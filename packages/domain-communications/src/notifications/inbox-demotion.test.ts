import { beforeEach, describe, expect, it } from 'vitest';

// Load the harness before the readers so Vitest can register its module mocks.
import { inboxRow, ids, login, row, store, TENANT, users } from './inbox-demotion.test-support';
import { getNotificationsCore } from './get';
import { markAllAsReadCore, markAsReadCore } from './mark-read';

describe('inbox after a staff account is demoted', () => {
  beforeEach(() => {
    users.clear();
    users.set('staff-1', { role: 'staff', tenantId: TENANT });
    users.set('staff-2', { role: 'staff', tenantId: TENANT });
    store.rows.splice(
      0,
      store.rows.length,
      inboxRow('staff-submitted', 'staff-1', 'staff_claim_submitted', '/staff/claims/c1', 1),
      inboxRow('staff-sla', 'staff-1', 'sla_warning', '/staff/claims/c2', 2),
      inboxRow('staff-assigned', 'staff-1', 'claim_assigned', '/staff/claims/c3', 3),
      inboxRow('seasonal', 'staff-1', 'sla_warning', '/dashboard', 4),
      inboxRow('ordinary', 'staff-1', 'claim_status_changed', '/member/claims/c4', 5),
      inboxRow('no-link-sla', 'staff-1', 'sla_warning', null, 6),
      inboxRow('colleague', 'staff-2', 'staff_claim_submitted', '/staff/claims/c5', 7),
      {
        ...inboxRow('other-tenant', 'staff-1', 'claim_status_changed', '/member', 8),
        tenantId: 'x',
      }
    );
  });

  it('hides staff notices from the same login once its stored role is member', async () => {
    const asStaff = await getNotificationsCore(login('staff-1'));
    expect(ids(asStaff)).toEqual([
      'no-link-sla',
      'ordinary',
      'seasonal',
      'staff-assigned',
      'staff-sla',
      'staff-submitted',
    ]);

    users.set('staff-1', { role: 'member', tenantId: TENANT });

    const asMember = await getNotificationsCore(login('staff-1'));
    expect(ids(asMember)).toEqual(['no-link-sla', 'ordinary', 'seasonal']);

    expect(
      await markAsReadCore({ ...login('staff-1'), notificationId: 'staff-submitted' })
    ).toEqual({ success: false, error: 'Notification not found' });
    expect(await markAsReadCore({ ...login('staff-1'), notificationId: 'seasonal' })).toEqual({
      success: true,
      notificationId: 'seasonal',
    });
    expect(await markAllAsReadCore(login('staff-1'))).toEqual({ success: true });

    for (const id of ['staff-submitted', 'staff-sla', 'staff-assigned']) {
      expect(row(id).isRead).toBe(false);
    }
    for (const id of ['seasonal', 'ordinary', 'no-link-sla']) {
      expect(row(id).isRead).toBe(true);
    }
    expect(row('colleague').isRead).toBe(false);
    expect(row('other-tenant').isRead).toBe(false);

    users.set('staff-1', { role: 'staff', tenantId: TENANT });
    const promoted = await getNotificationsCore(login('staff-1'));
    expect(promoted.filter(candidate => !candidate.isRead).map(candidate => candidate.id)).toEqual([
      'staff-assigned',
      'staff-sla',
      'staff-submitted',
    ]);
  });

  it('hides an answered information request notice once the assignee is demoted', async () => {
    store.rows.push(
      inboxRow('answered', 'staff-1', 'information_request_answered', '/staff/claims/c6', 9)
    );
    expect(ids(await getNotificationsCore(login('staff-1')))).toContain('answered');

    users.set('staff-1', { role: 'member', tenantId: TENANT });

    expect(ids(await getNotificationsCore(login('staff-1')))).not.toContain('answered');
    expect(await markAsReadCore({ ...login('staff-1'), notificationId: 'answered' })).toEqual({
      success: false,
      error: 'Notification not found',
    });
    expect(await markAllAsReadCore(login('staff-1'))).toEqual({ success: true });
    expect(row('answered').isRead).toBe(false);
  });

  it('keeps seasonal reminders visible and markable for a member', async () => {
    users.set('staff-1', { role: 'member', tenantId: TENANT });
    const rows = await getNotificationsCore(login('staff-1'));
    expect(ids(rows)).toContain('seasonal');
    expect(await markAsReadCore({ ...login('staff-1'), notificationId: 'seasonal' })).toEqual({
      success: true,
      notificationId: 'seasonal',
    });
  });
});

describe('inbox after a member account becomes an agent', () => {
  beforeEach(() => {
    users.clear();
    users.set('member-1', { role: 'member', tenantId: TENANT });
    users.set('member-2', { role: 'member', tenantId: TENANT });
    store.rows.splice(
      0,
      store.rows.length,
      inboxRow('claim-status', 'member-1', 'claim_status_changed', '/member/claims/c1', 1),
      inboxRow('claim-submitted', 'member-1', 'claim_submitted', null, 2),
      inboxRow('claim-message', 'member-1', 'new_message', '/member/claims/c2', 3),
      inboxRow('dashboard-message', 'member-1', 'new_message', '/dashboard/claims/c3', 4),
      inboxRow('seasonal', 'member-1', 'sla_warning', '/dashboard', 5),
      inboxRow('no-link-system', 'member-1', 'system', null, 6),
      inboxRow('colleague-claim', 'member-2', 'claim_status_changed', '/member/claims/c4', 7)
    );
  });

  it('hides claim notices from the same login once its stored role is agent', async () => {
    const asMember = await getNotificationsCore(login('member-1'));
    expect(ids(asMember)).toEqual([
      'no-link-system',
      'seasonal',
      'dashboard-message',
      'claim-message',
      'claim-submitted',
      'claim-status',
    ]);

    users.set('member-1', { role: 'agent', tenantId: TENANT });

    // The list also feeds the unread badge, so the count follows it.
    const asAgent = await getNotificationsCore(login('member-1'));
    expect(ids(asAgent)).toEqual(['no-link-system', 'seasonal']);
  });

  it('refuses single and bulk acknowledgement of claim notices for the agent', async () => {
    users.set('member-1', { role: 'agent', tenantId: TENANT });

    const refused = await markAsReadCore({ ...login('member-1'), notificationId: 'claim-status' });
    await markAllAsReadCore(login('member-1'));

    expect(refused).toEqual({ success: false, error: 'Notification not found' });
    for (const id of ['claim-status', 'claim-submitted', 'claim-message', 'dashboard-message']) {
      expect(row(id).isRead).toBe(false);
    }
    expect(row('seasonal').isRead).toBe(true);
    expect(row('no-link-system').isRead).toBe(true);
    expect(row('colleague-claim').isRead).toBe(false);
  });

  it('lets a member acknowledge their own claim notice', async () => {
    const result = await markAsReadCore({ ...login('member-1'), notificationId: 'claim-status' });

    expect(result).toEqual({ success: true, notificationId: 'claim-status' });
    expect(row('claim-status').isRead).toBe(true);
  });
});
