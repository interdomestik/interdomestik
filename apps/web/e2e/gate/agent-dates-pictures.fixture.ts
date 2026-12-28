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
import mkCommon from '../../src/messages/mk/common.json';
import sqAgent from '../../src/messages/sq/agent.json';
import sqCommon from '../../src/messages/sq/common.json';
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
  const { tenantId, agentId, branchId } = fixture;
  const home = `/${locale}/agent`;
  const leadsUrl = `${home}/leads`;
  const renewalUrl = `${home}/clients?filter=renewals`;
  const copy = (locale === 'mk' ? mkAgent : sqAgent).agent;
  const emptyCopy = (locale === 'mk' ? mkCommon : sqCommon).common.officeList;
  const homeView = page.getByTestId('agent-home-view').filter({ visible: true });
  const leads = page.getByTestId('agent-leads-pro').filter({ visible: true });
  const renewals = page.getByTestId('agent-renewals-view').filter({ visible: true });
  const progress = leads.getByTestId('agent-contact-progress');
  const summary = progress.locator('summary');
  const renewalLink = homeView.getByTestId('agent-home-renewals').getByRole('link');
  const paymentLink = homeView.getByTestId('agent-home-payment-queue').getByRole('link');

  await expect(renewalLink).toContainText(copy.home.renewals);
  await expect(renewalLink).toHaveAttribute('href', renewalUrl);
  await expect(renewalLink.getByTestId('agent-renewal-count')).toHaveText('0');
  await renewalLink.click();
  await expect(
    renewals.getByText(copy.renewals.empty, { exact: true }).filter({ visible: true })
  ).toHaveCount(1);
  await capture(page, renewals, 'renewals-empty', locale, directory);

  await gotoApp(page, home, info, { marker: 'agent-home-view' });
  await expect(paymentLink).toContainText(copy.home.waitingForPayment);
  await expect(paymentLink).toHaveAttribute('href', `${leadsUrl}?status=payment_pending`);
  await expect(paymentLink.locator('strong')).toHaveText('0');
  await paymentLink.click();
  const paymentEmpty = leads
    .getByText(copy.home.paymentQueueEmpty, { exact: true })
    .filter({ visible: true });
  await expect(paymentEmpty).toHaveCount(1);

  await gotoApp(page, `${leadsUrl}?cohort=waiting`, info, { marker: 'agent-leads-pro' });
  await expect(paymentEmpty).toHaveCount(1);
  await leads.getByTestId('leads-pro-search').fill('absent-contact-wp18');
  await expect(
    leads.getByText(emptyCopy.filteredEmpty, { exact: true }).filter({ visible: true })
  ).toHaveCount(1);
  await expect(paymentEmpty).toHaveCount(0);

  await gotoApp(page, leadsUrl, info, { marker: 'agent-leads-pro' });
  await expect(progress).toHaveCount(0);
  await capture(page, leads, 'contact-progress-empty', locale, directory);

  const now = new Date();
  const today = skopjeDate(now);
  const prior = addMonths(new Date(`${today}T00:00:00Z`), -1)
    .toISOString()
    .slice(0, 10);
  const extraMembers = Array.from({ length: 7 }, (_, index) => `${agentId}-renewal-${index}`);
  const dates = [
    ['converted', extraMembers[0], today],
    ['converted', extraMembers[1], today],
    ['converted', null, today],
    ['payment_pending', null, today],
    ['lost', null, today],
    ['converted', extraMembers[2], prior],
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
      extraMembers.map((id, index): typeof subscriptions.$inferInsert => ({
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
    const cohortLeads = dates.map(
      ([status, convertedUserId, day], index): typeof memberLeads.$inferInsert => ({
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
      })
    );
    await dbAdmin.insert(memberLeads).values(cohortLeads.slice(5));
    await gotoApp(page, leadsUrl, info, { marker: 'agent-leads-pro' });
    await expect(summary).toHaveText(copy.contactProgress.title);
    await expect(progress).toHaveJSProperty('open', false);
    await summary.click();
    const current = progress.getByRole('region', { name: copy.contactProgress.current });
    await expect(current.getByTestId('contact-count-current')).toHaveText('0');
    await expect(current.getByRole('link')).toHaveCount(0);
    await expect(progress.getByTestId('contact-rate-current')).toHaveCount(0);
    await expect(progress.getByTestId('contact-rate-previous')).toBeVisible();
    await dbAdmin.insert(memberLeads).values(cohortLeads.slice(0, 5));

    await gotoApp(page, home, info, { marker: 'agent-home-view' });
    await expect(renewalLink).toHaveAttribute('href', renewalUrl);
    await expect(homeView.getByTestId('agent-renewal-count')).toHaveText(
      String(extraMembers.length)
    );
    await capture(page, homeView, 'today-renewals', locale, directory);
    await renewalLink.click();
    await expect(renewals.getByTestId('agent-renewal-list').getByRole('listitem')).toHaveCount(
      extraMembers.length
    );
    await capture(page, renewals, 'renewals-many-long', locale, directory);

    await gotoApp(page, leadsUrl, info, { marker: 'agent-leads-pro' });
    await expect(progress).toHaveJSProperty('open', false);
    await expect(summary).toContainText(
      copy.contactProgress.summary.replace('{members}', '2').replace('{contacts}', '5')
    );
    await expect(progress.getByTestId('contact-count-current')).toBeHidden();
    await expect(leads.getByTestId('leads-pro-search')).toBeVisible();
    await capture(page, leads, 'contact-progress', locale, directory);
    const filters = [
      ['current', 5],
      ['currentMembers', 2],
      ['previous', 2],
      ['previousMembers', 1],
      ['waiting', 1],
      ['closed', 1],
    ] as const;
    for (const [filter, count] of filters) {
      await summary.click();
      if (filter === 'current') {
        await capture(page, leads, 'contact-progress-open', locale, directory);
      }
      const metric = progress.getByTestId(`contact-count-${filter}`).filter({ visible: true });
      await expect(metric).toHaveText(String(count));
      const link = progress
        .getByRole('link')
        .filter({ has: page.getByTestId(`contact-count-${filter}`) });
      await expect(link).toHaveAttribute('href', `${leadsUrl}?cohort=${filter}`);
      await link.click();
      await expect(page).toHaveURL(url => url.searchParams.get('cohort') === filter);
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
          extraMembers.map(id => `${id}-picture-sub`)
        )
      );
      await tx.delete(agentClients).where(inArray(agentClients.memberId, extraMembers));
      await tx.delete(user).where(inArray(user.id, extraMembers));
    });
  }
}
