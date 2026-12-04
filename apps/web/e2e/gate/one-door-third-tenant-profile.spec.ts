import { E2E_RELATIONSHIP_FIXTURES, E2E_USER_IDS, E2E_USERS } from '@interdomestik/database';
import { expect, loginAtDoor, test } from '../fixtures/one-door.fixture';
import { gotoApp } from '../utils/navigation';
import { isKsGateProject } from './gate-project-identity';

test('one door permits the pilot profile to its admin and hides it from the KS admin', async ({
  door,
}, info) => {
  test.skip(!isKsGateProject(info.project.name), 'Third-tenant profile proof runs in gate-ks-sq');
  test.setTimeout(120_000);

  const { page, origin, locale } = door;
  const relationship = E2E_RELATIONSHIP_FIXTURES.CROSS_THIRD_TENANT;
  const pilotMember = E2E_USERS.PILOT_MK_MEMBER;
  const pilotPath = `/${locale}/admin/users/${relationship.memberId}`;

  await loginAtDoor(page, origin, locale, relationship.allowedActor, info);
  await gotoApp(page, pilotPath, info, { baseURL: origin, marker: 'role-shell' });
  await expect(page).toHaveURL(`${origin}${pilotPath}`);
  await expect(page.getByTestId('not-found-page')).toHaveCount(0);
  await expect(
    page.getByRole('heading', { level: 1, name: pilotMember.name, exact: true })
  ).toBeVisible();
  await expect(page.getByText(pilotMember.email, { exact: true })).toBeVisible();

  await page.goto('about:blank');
  await page.context().clearCookies();
  await loginAtDoor(page, origin, locale, relationship.deniedActor, info);
  const ksPath = `/${locale}/admin/users/${E2E_USER_IDS.KS_MEMBER}`;
  await gotoApp(page, ksPath, info, { baseURL: origin, marker: 'role-shell' });
  await expect(page).toHaveURL(`${origin}${ksPath}`);
  await expect(page.getByTestId('not-found-page')).toHaveCount(0);
  await expect(
    page.getByRole('heading', { level: 1, name: E2E_USERS.KS_MEMBER.name, exact: true })
  ).toBeVisible();
  await expect(page.getByText(E2E_USERS.KS_MEMBER.email, { exact: true })).toBeVisible();

  await gotoApp(page, pilotPath, info, { baseURL: origin, marker: 'not-found-page' });
  await expect(page).toHaveURL(`${origin}${pilotPath}`);
  const boundary = page.getByTestId('not-found-page').filter({ visible: true });
  await expect(boundary).toBeVisible();
  await expect(boundary).toHaveAttribute('data-not-found-scope', 'locale-not-found');
  await expect(page.locator('body')).not.toContainText(pilotMember.name);
  await expect(page.locator('body')).not.toContainText(pilotMember.email);
  await expect(page.locator('body')).not.toContainText(relationship.memberId);
});
