import {
  agentClients,
  dbAdmin,
  inArray,
  memberLeads,
  subscriptions,
  user,
} from '@interdomestik/database';
import {
  addMonths,
  skopjeDate,
  skopjeDayStart,
} from '@interdomestik/domain-membership-billing/membership-calendar';
import type { Page, TestInfo } from '@playwright/test';

import mkAgent from '../../src/messages/mk/agent.json';
import sqAgent from '../../src/messages/sq/agent.json';
import { expect } from '../fixtures/auth.fixture';
import { gotoApp } from '../utils/navigation';
import { capture } from './agent-page-pictures.fixture';
import type { AgentMessageFixture } from './agent-message-visibility.fixture';

export async function captureAgentDates({
  page,
  info,
  locale,
  directory,
  fixture,
}: {
  page: Page;
  info: TestInfo;
  locale: 'sq' | 'mk';
  directory: string;
  fixture: AgentMessageFixture;
}) {
  const { tenantId, memberId, agentId, branchId } = fixture;
  const home = `/${locale}/agent`;
  const leadsUrl = `${home}/leads`;
  const renewalUrl = `${home}/clients?filter=renewals`;
  const copy = (locale === 'mk' ? mkAgent : sqAgent).agent;
  const progress = page.getByTestId('agent-contact-progress');
  const leads = page.getByTestId('agent-leads-pro');
  const renewals = page.getByTestId('agent-renewals-view');

  await gotoApp(page, renewalUrl, info, { marker: 'agent-renewals-view' });
  await expect(renewals.getByText(copy.renewals.empty)).toBeVisible();
  await capture(page, renewals, 'renewals-empty', locale, directory);
  await gotoApp(page, leadsUrl, info, { marker: 'agent-leads-pro' });
  await expect(progress.getByTestId('contact-count-current')).toHaveText('0');
  await expect(progress.getByTestId('contact-rate-current')).toHaveCount(0);
  await expect(progress.getByTestId('contact-rate-previous')).toHaveCount(0);
  await capture(page, leads, 'contact-progress-empty', locale, directory);

  const now = new Date();
  const today = skopjeDate(now);
  const prior = addMonths(new Date(`${today}T00:00:00Z`), -1)
    .toISOString()
    .slice(0, 10);
  const extraMembers = Array.from({ length: 6 }, (_, index) => `${agentId}-renewal-${index}`);
  const membershipOwners = [memberId, ...extraMembers];
  const dates = [
    ['converted', memberId, today],
    ['converted', null, today],
    ['payment_pending', null, today],
    ['lost', null, today],
    ['converted', memberId, prior],
    ['new', null, prior],
  ] as const;
  const leadIds = dates.map((_row, index) => `${agentId}-cohort-${index}`);
  try {
    await dbAdmin.insert(user).values(
      extraMembers.map((id, index): typeof user.$inferInsert => ({
        id,
        tenantId,
        branchId,
        role: 'member',
        email: `${id}@example.test`,
        emailVerified: true,
        name: index === 0 ? 'Emërshumëigjatë'.repeat(6) : `Test ${index}`,
        createdAt: now,
        updatedAt: now,
      }))
    );
    await dbAdmin.insert(agentClients).values(
      extraMembers.map(id => ({
        id: `${id}-link`,
        tenantId,
        memberId: id,
        agentId,
        status: 'active',
      }))
    );
    await dbAdmin.insert(subscriptions).values(
      membershipOwners.map((id, index): typeof subscriptions.$inferInsert => ({
        id: `${id}-picture-sub`,
        tenantId,
        branchId,
        userId: id,
        currentPeriodStart: skopjeDayStart(today, -20),
        currentPeriodEnd: skopjeDayStart(today, index + 2),
        provider: 'paddle',
        status: 'active',
        planId: 'standard',
      }))
    );
    await dbAdmin.insert(memberLeads).values(
      dates.map(([status, convertedUserId, day], index): typeof memberLeads.$inferInsert => ({
        id: leadIds[index],
        tenantId,
        branchId,
        agentId,
        firstName: 'Test',
        lastName: `Contact ${index}`,
        email: `${leadIds[index]}@example.test`,
        phone: '+38344000000',
        consentNoticeVersion: 'p1-agent-notice-v1',
        captureChannel: 'agent_assisted',
        consentCapturedAt: now,
        consentCapturedBy: agentId,
        status,
        convertedUserId,
        createdAt: skopjeDayStart(day),
        updatedAt: now,
      }))
    );

    const homeView = page.getByTestId('agent-home-view');
    await gotoApp(page, home, info, { marker: 'agent-home-view' });
    const renewalLink = homeView.getByRole('link', { name: new RegExp(copy.home.renewals) });
    await expect(renewalLink).toHaveAttribute('href', renewalUrl);
    await expect(homeView.getByTestId('agent-renewal-count')).toHaveText(
      String(membershipOwners.length)
    );
    await capture(page, homeView, 'today-renewals', locale, directory);
    await renewalLink.click();
    await expect(renewals.getByTestId('agent-renewal-list').getByRole('listitem')).toHaveCount(
      membershipOwners.length
    );
    await capture(page, renewals, 'renewals-many-long', locale, directory);

    await gotoApp(page, leadsUrl, info, { marker: 'agent-leads-pro' });
    await capture(page, leads, 'contact-progress', locale, directory);
    const filters = [
      ['current', 4],
      ['currentMembers', 1],
      ['previous', 2],
      ['previousMembers', 1],
      ['waiting', 1],
      ['closed', 1],
    ] as const;
    for (const [filter, count] of filters) {
      const metric = progress.getByTestId(`contact-count-${filter}`);
      await expect(metric).toHaveText(String(count));
      const link = progress
        .getByRole('link')
        .filter({ has: page.getByTestId(`contact-count-${filter}`) });
      await expect(link).toHaveAttribute('href', `${leadsUrl}?cohort=${filter}`);
      await link.click();
      await expect(leads.getByTestId(/^lead-row-/).filter({ visible: true })).toHaveCount(count);
      if (filter === 'currentMembers')
        await capture(page, leads, 'contact-members', locale, directory);
      await gotoApp(page, leadsUrl, info, { marker: 'agent-leads-pro' });
    }
  } finally {
    await dbAdmin.transaction(async tx => {
      await tx.delete(memberLeads).where(inArray(memberLeads.id, leadIds));
      await tx.delete(subscriptions).where(
        inArray(
          subscriptions.id,
          membershipOwners.map(id => `${id}-picture-sub`)
        )
      );
      await tx.delete(agentClients).where(inArray(agentClients.memberId, extraMembers));
      await tx.delete(user).where(inArray(user.id, extraMembers));
    });
  }
}
