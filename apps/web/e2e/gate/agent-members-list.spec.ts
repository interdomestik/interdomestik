import { E2E_USERS, E2E_USER_IDS, db, eq, user } from '@interdomestik/database';
import { expect, test } from '../fixtures/auth.fixture';
import { routes } from '../routes';
import { gotoApp } from '../utils/navigation';
import { isKsGateProject, isMkGateProject } from './gate-project-identity';

test.describe('Agent Members List', () => {
  test('Agent can view assigned members and cannot open unassigned member', async ({
    agentPage: page,
  }, testInfo) => {
    await gotoApp(page, routes.agentMembers(testInfo), testInfo, {
      marker: 'dashboard-page-ready',
    });

    // React streaming can briefly hold a hidden copy of the page (<div hidden id="S:n">) outside the
    // shell before it swaps it in, so scope reads to the role shell (gate-mk-mk, 2026-11-27).
    const shell = page.getByTestId('role-shell');
    await expect(shell.getByTestId('agent-members-list')).toBeVisible();
    const firstRow = shell.getByTestId('agent-member-row').first();
    await expect(firstRow).toBeVisible();

    await Promise.all([
      page.waitForURL(/\/agent\/members\/[^/]+$/),
      firstRow.getByTestId('agent-member-link').click(),
    ]);
    await expect(shell.getByTestId('agent-member-detail-ready')).toBeVisible();

    const unassigned = await db.query.user.findFirst({
      where: eq(user.email, E2E_USERS.KS_MEMBER_B1.email),
      columns: { id: true },
    });

    if (!unassigned?.id) {
      throw new Error('Expected seeded unassigned member to exist');
    }

    await gotoApp(page, routes.agentMemberDetail(unassigned.id, testInfo), testInfo, {
      marker: 'not-found-page',
    });
    await expect(page.getByTestId('not-found-page').filter({ visible: true })).toBeVisible();
  });

  test('keeps agent member search and profile in the signed-in tenant', async ({
    agentPage: page,
  }, info) => {
    const isMk = isMkGateProject(info.project.name);
    info.skip(!isMk && !isKsGateProject(info.project.name), 'No paired tenant fixture');
    const own = isMk ? 'MK_MEMBER' : 'KS_MEMBER';
    const foreign = isMk ? 'KS_MEMBER' : 'MK_MEMBER';
    const ownId = E2E_USER_IDS[own];
    const foreignId = E2E_USER_IDS[foreign];
    const list = routes.agentMembers(info);
    const name = E2E_USERS[own].name;
    const query = new URLSearchParams({ q: name });
    const listHref = `${list}?${query}`;
    const memberHref = `${routes.agentMemberDetail(ownId, info)}?${query}`;
    const shell = page.getByTestId('role-shell');

    await gotoApp(page, listHref, info, {
      marker: 'agent-members-ready',
    });
    const membersList = shell.getByTestId('agent-members-list');
    const memberLink = membersList
      .getByTestId('agent-member-link')
      .and(page.getByRole('link', { name, exact: true }));
    await expect(memberLink).toBeVisible();
    await expect(memberLink).toHaveAttribute('href', memberHref);
    await memberLink.click();
    await expect(page).toHaveURL(new URL(memberHref, page.url()).href);
    await expect(shell.getByTestId('agent-member-detail-ready')).toBeVisible();
    await expect(shell.getByTestId('agent-member-detail-header')).toContainText(name);

    const backLink = shell.getByTestId('agent-member-detail-back');
    await expect(backLink).toHaveAttribute('href', listHref);
    await backLink.click();
    await expect(page).toHaveURL(new URL(listHref, page.url()).href);
    await expect(shell.getByTestId('agent-members-search-input')).toHaveValue(name);
    await expect(membersList).toBeVisible();
    await expect(memberLink).toBeVisible();

    const mismatched = new URLSearchParams({
      q: E2E_USERS[foreign].name,
      tenantId: E2E_USERS[foreign].tenantId,
      userId: foreignId,
      role: 'admin',
    });
    await gotoApp(page, `${list}?${mismatched}`, info, { marker: 'agent-members-ready' });
    await expect(shell.getByTestId('agent-members-no-results')).toBeVisible();
    await expect(shell.getByTestId('agent-member-row')).toHaveCount(0);

    await gotoApp(page, routes.agentMemberDetail(foreignId, info), info, {
      marker: 'not-found-page',
    });
    await expect(page.getByTestId('not-found-page').filter({ visible: true })).toBeVisible();
    await expect(page.getByTestId('not-found-page').filter({ visible: true })).not.toContainText(
      'Something went wrong!'
    );
    await expect(shell.getByTestId('agent-member-detail-ready')).toHaveCount(0);
    await expect(page.locator('body')).not.toContainText(E2E_USERS[foreign].name);

    await test.step('foreign tenant and role selections cannot open the member profile', async () => {
      const foreignMember = E2E_USERS[foreign];
      const foreignPath = routes.agentMemberDetail(foreignId, info);
      const query = new URLSearchParams({ tenantId: foreignMember.tenantId, role: 'admin' });
      await gotoApp(page, `${foreignPath}?${query}`, info, { marker: 'not-found-page' });
      await expect(page).toHaveURL(
        url =>
          url.pathname === foreignPath &&
          url.searchParams.get('tenantId') === foreignMember.tenantId &&
          url.searchParams.get('role') === 'admin'
      );
      const boundary = page.getByTestId('not-found-page').filter({ visible: true });
      await expect(boundary).toBeVisible();
      await expect(boundary).toHaveAttribute('data-not-found-scope', 'locale-not-found');
      await expect(shell.getByTestId('agent-member-detail-ready')).toHaveCount(0);
      const body = page.locator('body');
      await expect(body).not.toContainText(foreignMember.name);
      await expect(body).not.toContainText(foreignMember.email);
      await expect(body).not.toContainText(foreignId);
    });
  });
});
