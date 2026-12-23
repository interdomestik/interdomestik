import {
  db,
  eq,
  leadPaymentAttempts,
  memberLeads,
  memberNotes,
  user,
} from '@interdomestik/database';
import type { Page, TestInfo } from '@playwright/test';

import mkAgent from '../../src/messages/mk/agent.json';
import mkClaims from '../../src/messages/mk/agent-claims.json';
import mkUsers from '../../src/messages/mk/admin-users.json';
import sqAgent from '../../src/messages/sq/agent.json';
import sqClaims from '../../src/messages/sq/agent-claims.json';
import sqUsers from '../../src/messages/sq/admin-users.json';
import { expect, test } from '../fixtures/auth.fixture';
import { routes } from '../routes';
import { initializeConsent } from '../utils/consent';
import { gotoApp } from '../utils/navigation';
import {
  insertOwnedMemberLead,
  removeOwnedMemberLead,
  type OwnedLead,
} from '../utils/owned-member-lead';
import {
  acceptElsewhere,
  contactOutcomes,
  holdActionAnswers,
  isMk,
  isRead,
  leaveAndComeBack,
  provideRandomUuid,
  removeBranch,
  seedCharges,
  softGo,
  visible,
  watchRouteReads,
  withRefreshFixture,
} from './tenant-cookie-action-refresh.fixture';

const STAFF_PAGES = [
  '/staff/support-handoffs',
  '/staff/crm',
  '/staff/settings',
  '/staff/sponsors',
] as const;
const SPONSOR_LEAVE_PAGES = [
  '/staff/support-handoffs',
  '/staff/crm',
  '/staff/settings',
  '/staff/claims',
] as const;
const AGENT_PAGES = ['/agent/members', '/agent/crm', '/agent/leads', '/agent/commissions'] as const;
const ADMIN_PAGES = [
  '/admin/branches',
  '/admin/claims',
  '/admin/users',
  '/admin/settings',
] as const;

const copy = (info: TestInfo) =>
  isMk(info)
    ? { agent: mkAgent.agent, claims: mkClaims['agent-claims'], users: mkUsers.admin }
    : { agent: sqAgent.agent, claims: sqClaims['agent-claims'], users: sqUsers.admin };

async function openStaffCase(page: Page, info: TestInfo, claimId: string) {
  await initializeConsent(page);
  await gotoApp(page, routes.staffClaimDetail(claimId, info), info, {
    marker: 'staff-claim-detail-messaging',
  });
}

/** Reads the messages with the panel's button and returns the headers of that action's answer. */
async function readMessages(page: Page) {
  const panel = visible(page.getByTestId('messaging-panel'));
  await expect(panel).toHaveAttribute('aria-busy', 'false');
  const [response] = await Promise.all([
    page.waitForResponse(
      answer =>
        answer.request().method() === 'POST' && Boolean(answer.request().headers()['next-action'])
    ),
    panel.getByTestId('messaging-refresh').click(),
  ]);
  expect(response.ok()).toBe(true);
  const headers = await response.allHeaders();
  await expect(panel).toHaveAttribute('aria-busy', 'false');
  return { cookie: headers['set-cookie'], revalidated: headers['x-action-revalidated'] };
}

test.describe('tenant cookie on server actions', () => {
  test('one action reads no route again, a wrong cookie is corrected, a page load renews', async ({
    staffPage: page,
  }, info) => {
    await withRefreshFixture(info, async ({ claimId }) => {
      await openStaffCase(page, info, claimId);
      const origin = new URL(page.url()).origin;
      const tenant = isMk(info) ? 'tenant_mk' : 'tenant_ks';
      const tenantCookie = async () =>
        (await page.context().cookies(origin)).find(cookie => cookie.name === 'tenantId');
      const reads = watchRouteReads(page);

      // The router handles answers in order: a read caused by the first comes before the second.
      expect(await readMessages(page)).toEqual({ cookie: undefined, revalidated: undefined });
      expect(await readMessages(page)).toEqual({ cookie: undefined, revalidated: undefined });
      expect(reads).toEqual([]);

      const loaded = await tenantCookie();
      expect(loaded?.value).toBe(tenant);
      await page.context().addCookies([{ ...loaded!, value: 'tenant_other' }]);
      const corrected = await readMessages(page);
      expect(corrected.cookie).toContain(`tenantId=${tenant};`);
      expect(corrected.revalidated).toBe('1');
      await expect.poll(() => reads.length).toBeGreaterThan(0);
      const afterCorrection = await tenantCookie();
      expect(afterCorrection?.value).toBe(tenant);

      expect(await readMessages(page)).toEqual({ cookie: undefined, revalidated: undefined });
      expect((await tenantCookie())?.expires).toBe(afterCorrection!.expires);
      await page.reload();
      await expect(visible(page.getByTestId('messaging-panel'))).toHaveCount(1);
      expect((await tenantCookie())!.expires).toBeGreaterThan(afterCorrection!.expires);
    });
  });

  test('a support request taken by a colleague leaves the open state after the refusal', async ({
    staffPage: page,
  }, info) => {
    await withRefreshFixture(info, async ({ handoffSubject }) => {
      await initializeConsent(page);
      const queue = `${routes.staffSupportHandoffs(info)}?search=${handoffSubject}`;
      await gotoApp(page, queue, info, { marker: 'staff-page-ready' });
      const row = visible(
        page.getByTestId('staff-support-handoffs-row').filter({ hasText: handoffSubject })
      );
      const accept = row.getByTestId('staff-support-handoff-accept');
      await expect(accept).toBeVisible();
      await acceptElsewhere(handoffSubject);
      await accept.click();
      await expect(accept).toHaveCount(0);
    });
  });

  test('a follow-up completed in another tab disappears after the refusal', async ({
    agentPage: page,
  }, info) => {
    await withRefreshFixture(info, async ({ leadId }) => {
      const other = await page.context().newPage();
      const open = async (tab: Page) => {
        await initializeConsent(tab);
        await gotoApp(tab, `/agent/leads/${leadId}`, info, { marker: 'agent-lead-detail-ready' });
        const card = visible(tab.getByTestId('agent-lead-follow-up-card'));
        return {
          complete: card.getByTestId('agent-lead-complete-follow-up'),
          schedule: card.getByTestId('agent-lead-schedule-follow-up'),
        };
      };
      const first = await open(page);
      await first.schedule.click();
      await expect(first.complete).toBeVisible();
      const second = await open(other);
      await second.complete.click();
      await expect(second.schedule).toBeVisible();

      await expect(first.complete).toBeVisible();
      await first.complete.click();
      await expect(first.schedule).toBeVisible();
    });
  });

  test('the unread badge of the user list is gone after reading and going back', async ({
    adminPage: page,
  }, info) => {
    await withRefreshFixture(info, async ({ claimId, email, memberId, messageId }) => {
      await initializeConsent(page);
      const list = `${routes.adminUsers(info)}?search=${encodeURIComponent(email)}`;
      await gotoApp(page, list, info, { marker: 'admin-users-page' });
      const start = page.url();
      const badge = visible(page.locator(`a[href*="/admin/claims/${claimId}"]`));
      const receipt = page.waitForResponse(answer =>
        Boolean(answer.request().postData()?.includes(messageId))
      );
      await badge.click();
      await expect(page).toHaveURL(url => url.pathname.endsWith(`/admin/claims/${claimId}`));
      expect((await receipt).ok()).toBe(true);
      await expect.poll(() => isRead(messageId)).toBe(true);
      await page.goBack();
      await expect(page).toHaveURL(start);
      await expect(visible(page.getByText(memberId, { exact: true })).first()).toBeVisible();
      await expect(badge).toHaveCount(0);
    });
  });

  // Each change below is saved while the page is left: its answer arrives on another page.
  test('a branch created on a user page is in the branch list after going back', async ({
    adminPage: page,
  }, info) => {
    const name = `Refresh ${info.project.name} ${Date.now()}`;
    const text = copy(info).users.users_page.roles_panel;
    try {
      await withRefreshFixture(info, async ({ memberId }) => {
        await initializeConsent(page);
        await gotoApp(page, routes.adminBranches(info), info, { marker: 'branches-screen' });
        const start = page.url();
        await softGo(page, info, `/admin/users/${memberId}`);
        await visible(page.getByLabel(text.new_branch_name, { exact: true })).fill(name);
        const create = page.getByRole('button', { name: text.create_branch, exact: true });
        await expect(create).toBeEnabled();
        const answer = await holdActionAnswers(page);
        await create.click();
        await answer.saved;
        await page.goBack();
        await expect(page).toHaveURL(start);
        await answer.deliver();
        await expect(visible(page.getByTestId('branches-cards'))).toContainText(name);
      });
    } finally {
      await removeBranch(name);
    }
  });

  test('a note deleted on a staff case stays deleted after going back', async ({
    staffPage: page,
  }, info) => {
    await withRefreshFixture(info, async ({ claimId, memberId, staffId, tenantId }) => {
      const contents = [`${memberId} deleted note`, `${memberId} kept note`] as const;
      await db
        .insert(memberNotes)
        .values(
          contents.map(content => ({ id: content, tenantId, memberId, authorId: staffId, content }))
        );
      await openStaffCase(page, info, claimId);
      const note = (content: string) => visible(page.getByText(content, { exact: true }));
      await note(contents[0]).locator('..').getByRole('button').click();
      const answer = await holdActionAnswers(page);
      await page
        .getByRole('menuitem', { name: copy(info).agent.notes.delete, exact: true })
        .click();
      await answer.saved;
      await leaveAndComeBack(page, info, STAFF_PAGES, answer.deliver);
      await expect(note(contents[1])).toHaveCount(1);
      await expect(note(contents[0])).toHaveCount(0);
    });
  });

  test('a contact request is kept for staff and stays closed for the agent after going back', async ({
    agentPage,
    staffPage,
  }, info) => {
    await withRefreshFixture(info, async ({ claimId, memberId }) => {
      await provideRandomUuid(staffPage);
      await openStaffCase(staffPage, info, claimId);
      const create = staffPage.getByRole('button', {
        name: copy(info).claims.claims.officeContact.create,
        exact: true,
      });
      const requests = visible(staffPage.getByTestId('office-agent-contact-row'));
      await create.click();
      await expect(requests).toHaveCount(1);
      await expect(create).toBeEnabled();
      const second = await holdActionAnswers(staffPage);
      await create.click();
      await second.saved;
      await leaveAndComeBack(staffPage, info, STAFF_PAGES, second.deliver);
      await expect(requests).toHaveCount(2);

      await initializeConsent(agentPage);
      await gotoApp(agentPage, routes.agentWorkspace(info), info, { marker: 'agent-pro-shell' });
      const rows = visible(
        agentPage.getByTestId('agent-contact-request-row').filter({ hasText: memberId })
      );
      await expect(rows).toHaveCount(2);
      const row = rows.first();
      await row.locator('select[name="outcome"]').selectOption('contacted');
      await row.locator('textarea[name="note"]').fill('Reached by phone');
      const outcome = await holdActionAnswers(agentPage);
      await row.locator('button[type="submit"]').click();
      await outcome.saved;
      await leaveAndComeBack(agentPage, info, AGENT_PAGES, outcome.deliver);
      // The open request proves that the list loaded; the answered one is gone and is stored.
      await expect(rows).toHaveCount(1);
      expect(await contactOutcomes(memberId)).toEqual([null, 'contacted']);
    });
  });

  // This caller refreshes from the browser after the answer, as every register form of the case does.
  test('a saved case detail is kept after going back', async ({ staffPage: page }, info) => {
    await withRefreshFixture(info, async ({ claimId }) => {
      await openStaffCase(page, info, claimId);
      const field = visible(page.locator('input[name="insuranceProofReference"]'));
      const form = visible(
        page.locator('form', { has: page.locator('input[name="insuranceProofReference"]') })
      );
      await field.fill('REFRESH-1');
      const answer = await holdActionAnswers(page);
      await form.locator('button[type="submit"]').click();
      await answer.saved;
      await leaveAndComeBack(page, info, STAFF_PAGES, answer.deliver);
      await expect(field).toHaveValue('REFRESH-1');
    });
  });

  test('an acknowledged sponsor charge stays closed after going back', async ({
    staffPage: page,
  }, info) => {
    await withRefreshFixture(info, async member => {
      const [acknowledged, open] = await seedCharges(member);
      await initializeConsent(page);
      const tasks = `/${routes.getLocale(info)}/staff/sponsors/tasks`;
      await gotoApp(page, tasks, info, { marker: 'staff-sponsor-tasks-page-ready' });
      const form = (id: string) =>
        visible(page.locator('form', { has: page.locator(`input[value="${id}"]`) }));
      await expect(form(open)).toHaveCount(1);
      const answer = await holdActionAnswers(page);
      await form(acknowledged).locator('button[type="submit"]').click();
      await answer.saved;
      await leaveAndComeBack(page, info, SPONSOR_LEAVE_PAGES, answer.deliver);
      await expect(form(open)).toHaveCount(1);
      await expect(form(acknowledged)).toHaveCount(0);
    });
  });

  test('an already active member is offered no new invite after going back', async ({
    adminPage: page,
  }, info) => {
    let lead: OwnedLead | undefined;
    try {
      lead = await insertOwnedMemberLead(isMk(info) ? 'mk' : 'ks', 'refresh', 'Invite');
      const { id, email } = lead;
      const [owner] = await db.select().from(memberLeads).where(eq(memberLeads.id, id));
      const now = new Date();
      await db.insert(user).values({
        id: `${id}_member`,
        tenantId: owner.tenantId,
        branchId: owner.branchId,
        name: id,
        email,
        role: 'member',
        emailVerified: false,
        createdAt: now,
        updatedAt: now,
      });
      await db.insert(leadPaymentAttempts).values({
        id: `${id}_attempt`,
        tenantId: owner.tenantId,
        leadId: id,
        method: 'cash',
        status: 'succeeded',
        amount: 15000,
      });
      await db
        .update(memberLeads)
        .set({ status: 'converted', convertedUserId: `${id}_member` })
        .where(eq(memberLeads.id, id));

      await initializeConsent(page);
      const history = `/admin/leads?${new URLSearchParams({ view: 'history', query: email })}`;
      await gotoApp(page, history, info, { marker: 'verification-ops-page' });
      const row = visible(page.getByTestId('cash-verification-row').filter({ hasText: email }));
      const resend = row.getByTestId('resend-activation-invite');
      await expect(resend).toBeVisible();
      await db
        .update(user)
        .set({ emailVerified: true })
        .where(eq(user.id, `${id}_member`));
      const answer = await holdActionAnswers(page);
      await resend.click();
      await answer.saved;
      await leaveAndComeBack(page, info, ADMIN_PAGES, answer.deliver);
      await expect(row).toHaveCount(1);
      await expect(resend).toHaveCount(0);
    } finally {
      await removeOwnedMemberLead(lead);
    }
  });
});
