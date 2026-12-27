import { E2E_USERS, agentClients, and, db, eq, user } from '@interdomestik/database';
import { expect, test } from './fixtures/auth.fixture';
import { routes } from './routes';
import { gotoApp } from './utils/navigation';

test.describe('Agent Member Detail', () => {
  test('agent can view assigned member detail', async ({ agentPage: page }, testInfo) => {
    const agent = await db.query.user.findFirst({
      where: eq(user.email, E2E_USERS.KS_AGENT.email),
      columns: { id: true, tenantId: true },
    });

    if (!agent?.id || !agent.tenantId) {
      throw new Error('Expected seeded agent to exist');
    }

    const assignment = await db.query.agentClients.findFirst({
      where: and(eq(agentClients.agentId, agent.id), eq(agentClients.tenantId, agent.tenantId)),
      columns: { id: true, memberId: true },
      with: {
        member: { columns: { id: true, name: true } },
      },
    });

    if (!assignment?.member?.id) {
      throw new Error('Expected seeded assignment to exist');
    }

    await gotoApp(page, routes.agentMembers(testInfo), testInfo, {
      marker: 'agent-members-list',
    });

    const row = page
      .getByTestId('agent-members-list')
      .filter({ visible: true })
      .getByTestId('agent-member-row')
      .first();
    await expect(row.getByRole('link')).toHaveCount(1);
    await row.getByTestId('agent-member-link').click();

    await expect(
      page.getByTestId('agent-member-detail-ready').filter({ visible: true })
    ).toBeVisible();
    const header = page.getByTestId('agent-member-detail-header');
    await expect(header).toBeVisible();
    await expect(header).toHaveText(/.+/);

    // Attribution never grants claim access: the member detail has no claim section or link.
    await expect(page.getByTestId('agent-member-detail-claims')).toHaveCount(0);
    await expect(page.getByTestId('agent-member-detail-no-claims')).toHaveCount(0);
    await expect(page.locator('a[href*="/claims"]')).toHaveCount(0);
  });

  test('agent cannot access unassigned member', async ({ agentPage: page }, testInfo) => {
    const member = await db.query.user.findFirst({
      where: eq(user.email, E2E_USERS.KS_MEMBER_B1.email),
      columns: { id: true },
    });

    if (!member?.id) {
      throw new Error('Expected seeded unassigned member to exist');
    }

    await gotoApp(page, routes.agentMemberDetail(member.id, testInfo), testInfo, {
      marker: 'not-found-page',
    });

    await expect(page.getByTestId('not-found-page').filter({ visible: true })).toBeVisible();
  });
});
