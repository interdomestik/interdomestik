import { E2E_CLAIM_STATE_FIXTURES, type E2EClaimStateKey } from '@interdomestik/database';
import { expect, test } from '@playwright/test';
import en from '../../src/messages/en/claims.json';
import mk from '../../src/messages/mk/claims.json';
import sq from '../../src/messages/sq/claims.json';
import { getProjectUrlInfo } from '../fixtures/auth.project';
import { routes } from '../routes';
import { gotoApp } from '../utils/navigation';
import { isKsGateProject } from './gate-project-identity';
import { requireSeededHost, signInAs } from './nine-role-actor';

// Named claim states in KS-D: a member draft, a rejected (closed) case and a recovery submitted to
// the airline (active), all owned by the converted member. The member's list places each state by
// its lifecycle pair and labels it with its own status. Expectations are written here, not read
// from the seed catalogue; who may open each claim is in the nine-role access matrix.
type Placement = 'active' | 'draft' | 'closed';
const PLACED: Record<Placement, E2EClaimStateKey> = {
  active: 'SUBMITTED_TO_AIRLINE',
  draft: 'DRAFT',
  closed: 'REJECTED',
};
const STATUS_LABELS = { en: en.claims.status, mk: mk.claims.status, sq: sq.claims.status };
const CLOSED_LABELS = { en: 'Closed', mk: 'Затворени', sq: 'Të mbyllura' };
const STATES = Object.entries(E2E_CLAIM_STATE_FIXTURES) as [
  E2EClaimStateKey,
  (typeof E2E_CLAIM_STATE_FIXTURES)[E2EClaimStateKey],
][];

test('the owning member finds each named claim state placed and labelled', async ({
  page,
}, info) => {
  requireSeededHost(info, isKsGateProject, 90_000);
  const { origin, locale } = getProjectUrlInfo(info, null);
  const labels = STATUS_LABELS[locale as keyof typeof STATUS_LABELS];
  await signInAs(page, info, 'KS_MEMBER_CONVERTED_LEAD', '10.0.71.1');
  const ids = async (status?: Placement) => {
    const query = status ? `?status=${status}` : '';
    const response = await page.request.get(`${origin}/api/claims${query}`, {
      headers: info.project.use.extraHTTPHeaders,
    });
    expect(response.ok(), `claims ${status ?? 'all'}`).toBeTruthy();
    const body = (await response.json()) as { claims: { id: string }[] };
    return body.claims.map(claim => claim.id).sort();
  };
  expect(await ids()).toEqual(STATES.map(([, fixture]) => fixture.id).sort());
  for (const [placement, key] of Object.entries(PLACED) as [Placement, E2EClaimStateKey][]) {
    expect(await ids(placement), placement).toEqual([E2E_CLAIM_STATE_FIXTURES[key].id]);
  }

  await gotoApp(page, routes.memberClaims(info), info, { marker: 'member-claims-table-region' });
  for (const [key, fixture] of STATES) {
    const row = page
      .getByRole('row')
      .filter({ has: page.getByRole('link', { name: fixture.title, exact: true }) });
    await expect(row, key).toHaveCount(1);
    await expect(row, `${key} label`).toContainText(labels[fixture.status]);
  }

  await page.setViewportSize({ width: 320, height: 800 });
  // A streamed page can still hold its hidden first copy; exactly one may be visible.
  const closed = page.getByTestId('member-case-filter-closed').filter({ visible: true });
  await expect(closed).toHaveCount(1);
  await expect(closed.locator('span')).toHaveText(
    CLOSED_LABELS[locale as keyof typeof CLOSED_LABELS]
  );
  await expect(closed.locator('strong')).toHaveText('1');
  await expect(closed.locator('span')).toHaveCSS('white-space', 'normal');
  await expect
    .poll(() => closed.locator('span').evaluate(label => label.scrollWidth <= label.clientWidth))
    .toBe(true);
  await closed.click();
  await expect(page).toHaveURL(url => url.searchParams.get('status') === 'closed');
  await expect(closed).toHaveAttribute('aria-current', 'page');
  const results = page
    .getByTestId('member-claims-table-region')
    .filter({ visible: true })
    .getByRole('table');
  await expect(
    results.getByRole('link', { name: E2E_CLAIM_STATE_FIXTURES.REJECTED.title })
  ).toBeVisible();
  for (const key of ['DRAFT', 'SUBMITTED_TO_AIRLINE'] as const) {
    await expect(
      results.getByRole('link', { name: E2E_CLAIM_STATE_FIXTURES[key].title })
    ).toHaveCount(0);
  }
});

test('the office closed tab includes the refused case at phone width', async ({ page }, info) => {
  requireSeededHost(info, isKsGateProject, 90_000);
  const { locale } = getProjectUrlInfo(info, null);
  await signInAs(page, info, 'KS_ADMIN', '10.0.71.2');
  await page.setViewportSize({ width: 320, height: 800 });
  const rejected = E2E_CLAIM_STATE_FIXTURES.REJECTED;
  await gotoApp(
    page,
    `${routes.adminClaims(info)}?search=${encodeURIComponent(rejected.title)}`,
    info,
    { marker: 'admin-claims-v2-ready' }
  );
  const closed = page.getByTestId('claims-tab-closed').filter({ visible: true });
  await expect(closed).toHaveCount(1);
  await expect(closed).toHaveText(CLOSED_LABELS[locale as keyof typeof CLOSED_LABELS]);
  await expect(closed).toHaveCSS('white-space', 'normal');
  await expect.poll(() => closed.evaluate(tab => tab.scrollWidth <= tab.clientWidth)).toBe(true);
  await closed.click();
  await expect(page).toHaveURL(url => url.searchParams.get('status') === 'closed');
  await expect(closed).toHaveAttribute('aria-current', 'true');
  await expect(
    page.getByTestId('claim-operational-card').filter({ visible: true, hasText: rejected.title })
  ).toHaveCount(1);
});
