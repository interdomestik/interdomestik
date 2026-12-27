import { randomUUID } from 'node:crypto';
import { and, auditLog, db, E2E_USER_IDS, eq, user, userRoles } from '@interdomestik/database';
import type { Locator } from '@playwright/test';
import { expect, test } from '../fixtures/auth.fixture';
import { getProjectUrlInfo } from '../fixtures/auth.project';
import mkDashboard from '../../src/messages/mk/admin-users.json';
import sqDashboard from '../../src/messages/sq/admin-users.json';
import { routes } from '../routes';
import { gotoApp } from '../utils/navigation';
import { isLocalOfficeHttpUrl, requireOfficeDatabase } from './office-mk-document.fixture';

async function expectInsideViewport(control: Locator) {
  await expect(control).toHaveCount(1);
  await expect(control).toBeVisible();
  const { left, right, width } = await control.evaluate(element => {
    const bounds = element.getBoundingClientRect();
    return { left: bounds.left, right: bounds.right, width: document.documentElement.clientWidth };
  });
  expect(left).toBeGreaterThanOrEqual(-1);
  expect(right).toBeLessThanOrEqual(width + 1);
}

async function readPersonRow(row: Locator, profileLabel: string, phone: boolean) {
  const profile = row.getByRole('link', { name: profileLabel });
  await expectInsideViewport(profile);
  await expectInsideViewport(row.getByRole('combobox'));
  const cells = row.getByRole('cell').filter({ visible: true });
  for (const field of await row.locator('td[data-office-desktop]').all()) {
    if (phone) await expect(field).toBeHidden();
    else await expectInsideViewport(field);
  }
  await expect(cells).toHaveCount(phone ? 3 : 5);
  for (const cell of await cells.all()) {
    await expectInsideViewport(cell);
  }
  const facts = (await cells.allInnerTexts()).map(text => text.replaceAll(/\s+/gu, ' ').trim());
  return { facts, href: await profile.getAttribute('href') };
}

test.beforeEach(async ({}, info) => {
  const { origin } = getProjectUrlInfo(info, null);
  info.skip(
    !['gate-ks-sq', 'gate-mk-mk', 'gate-mk-contract'].includes(info.project.name),
    'Only the seeded pilot tenants have office role fixtures'
  );
  info.skip(!isLocalOfficeHttpUrl(origin), 'Synthetic role writes require a disposable database');
  requireOfficeDatabase(origin);
});

test('tenant-scoped admin can assign a role from the office directory at 320px', async ({
  adminPage: page,
}, info) => {
  const isKs = info.project.name === 'gate-ks-sq';
  const tenantId = isKs ? 'tenant_ks' : 'tenant_mk';
  const locale = isKs ? 'sq' : 'mk';
  const catalog = (isKs ? sqDashboard : mkDashboard).admin;
  const roles = catalog.users_page.roles_panel;
  const id = randomUUID();
  const email = `f14-role-${id}@example.invalid`;
  const scope = and(eq(user.tenantId, tenantId), eq(user.id, id));
  const auditScope = and(
    eq(auditLog.tenantId, tenantId),
    eq(auditLog.entityId, id),
    eq(auditLog.action, 'user.role_granted')
  );
  const now = new Date();

  await db.insert(user).values({
    id,
    tenantId,
    name: 'F14 Role Fixture',
    email,
    emailVerified: false,
    role: 'member',
    tenantClassificationPending: true,
    createdAt: now,
    updatedAt: now,
  });

  try {
    await page.setViewportSize({ width: 320, height: 820 });
    const listPath = `${routes.adminUsers(locale)}?search=${encodeURIComponent(email)}`;
    await gotoApp(page, listPath, info, { marker: 'admin-users-page' });
    const directory = page.getByTestId('admin-users-page').filter({ visible: true });
    const summary = directory.getByTestId('admin-users-classification-summary');
    await expectInsideViewport(summary);
    await expect(summary).toHaveText(
      catalog.users_page.pending_classification_in_results.replace('{count}', '1')
    );
    const row = directory.getByRole('row').filter({ hasText: email, visible: true });
    await expect(row).toHaveCount(1);
    const profileLabel = catalog.users_table.view_profile;
    const phone = await readPersonRow(row, profileLabel, true);
    await expect(row).toHaveCSS('display', 'flex');
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(row).toHaveCSS('display', 'table-row');
    const desktop = await readPersonRow(row, profileLabel, false);
    expect(desktop.href).toBe(phone.href);
    expect(desktop.facts[0]).toContain(email);
    expect(desktop.facts[0]).toContain(phone.facts[0].split(profileLabel)[0].trim());
    expect([desktop.facts[1], desktop.facts[3]]).toEqual(phone.facts.slice(1));
    await page.setViewportSize({ width: 320, height: 820 });
    await row.getByRole('link', { name: profileLabel }).click();
    await expect(page.getByRole('heading', { name: roles.title, exact: true })).toBeVisible();
    const profile = page.getByTestId('user-profile-header').filter({ visible: true });
    await expect(profile.getByText(email, { exact: true })).toBeVisible();
    await expect(profile.getByText(id, { exact: true })).toBeVisible();
    await expect(profile.getByText(desktop.facts[4], { exact: true })).toBeVisible();

    const role = page.getByTestId('role-select-trigger').filter({ visible: true });
    const branch = page.getByTestId('branch-select-trigger').filter({ visible: true });
    const grant = page.getByRole('button', { name: roles.grant_role });
    for (const width of [320, 1440]) {
      await page.setViewportSize({ width, height: 820 });
      await expectInsideViewport(role);
      await expectInsideViewport(branch);
      await expectInsideViewport(grant);
    }
    await page.setViewportSize({ width: 320, height: 820 });
    await expect(role).toHaveAccessibleName(roles.role_label);
    await expect(branch).toHaveAccessibleName(roles.branch_label);
    await role.click();
    await page.getByTestId('role-option-staff').click();
    await expect(grant).toBeEnabled();
    await grant.click();
    await expect(page.getByText(roles.toasts.role_granted, { exact: true })).toBeVisible();
    await expect
      .poll(() => db.query.user.findFirst({ where: scope }))
      .toMatchObject({ role: 'staff', tenantClassificationPending: true });
    const assigned = await db.query.userRoles.findMany({
      where: eq(userRoles.userId, id),
    });
    expect(assigned).toMatchObject([{ tenantId, role: 'staff', branchId: null }]);
    const grants = await db.query.auditLog.findMany({ where: auditScope });
    expect(grants).toMatchObject([
      {
        tenantId,
        actorId: isKs ? E2E_USER_IDS.KS_ADMIN : E2E_USER_IDS.MK_ADMIN,
        actorRole: isKs ? 'tenant_admin' : 'admin',
        action: 'user.role_granted',
        entityType: 'user',
        entityId: id,
        metadata: { role: 'staff', branchId: null },
      },
    ]);
    await expect(
      page
        .getByTestId('user-roles-table')
        .getByText(catalog.users_filters.roles.staff, { exact: true })
    ).toBeVisible();
    const back = page.getByRole('link', { name: catalog.member_profile.actions.back });
    await back.click();
    await expect(directory).toBeVisible();
    expect(new URL(page.url()).searchParams.get('search')).toBe(email);
  } finally {
    await db.transaction(async tx => {
      await tx.delete(auditLog).where(auditScope);
      await tx.delete(user).where(scope);
    });
  }
});
