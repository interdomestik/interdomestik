import { claims, db } from '@interdomestik/database';
import { expect, type Locator, type Page, type TestInfo } from '@playwright/test';
import { eq } from 'drizzle-orm';
import { routes } from '../routes';
import { gotoApp } from '../utils/navigation';
import type {
  DeniableSurface,
  ListRow,
  ListSurface,
  OpsFilter,
  OpsRow,
} from './nine-role-claim-lists.cases';
import { collectOpsPages } from './nine-role-ops-pages';

/** Markers each surface renders only after its list read succeeded. */
const READY_MARKERS: Record<ListSurface, string> = {
  staff: 'staff-page-ready',
  admin: 'admin-claims-v2-ready',
  ops: 'ops-center-page',
  // Retired agent claim URLs land on the workspace hub.
  agent: 'agent-pro-shell',
  workspace: 'agent-pro-shell',
  member: 'member-claims-filter-region',
};

const RENDER_ERROR = 'Something went wrong!';

async function caseTitle(caseId: string): Promise<string> {
  const row = await db.query.claims.findFirst({
    where: eq(claims.id, caseId),
    columns: { title: true },
  });
  return row?.title || caseId;
}

async function caseBranchCode(caseId: string): Promise<string> {
  const row = await db.query.claims.findFirst({
    where: eq(claims.id, caseId),
    columns: { id: true },
    with: { branch: { columns: { code: true } } },
  });
  const code = row?.branch?.code;
  if (!code) throw new Error(`Case ${caseId} has no seeded branch code`);
  return code;
}

async function opsQuery(filter: OpsFilter): Promise<URLSearchParams> {
  const query = new URLSearchParams({ view: 'ops' });
  if (filter.branchOf) query.set('branch', await caseBranchCode(filter.branchOf));
  if (filter.assignee) query.set('assignee', `staff:${filter.assignee}`);
  return query;
}

function surfacePath(
  surface: Exclude<ListSurface, 'member'>,
  info: TestInfo,
  search?: string
): string {
  const query = search ? `search=${encodeURIComponent(search)}` : '';
  if (surface === 'staff') return `${routes.staffClaims(info)}?${query}`;
  if (surface === 'admin') return `/admin/claims?${query}`;
  if (surface === 'ops') return '/admin/claims?view=ops';
  if (surface === 'workspace') return routes.agentWorkspaceClaims(info);
  return '/agent/claims';
}

/** Searches each surface by a term it indexes and returns the locator for the case's row. */
async function openRow(
  page: Page,
  info: TestInfo,
  surface: Exclude<ListSurface, 'member'>,
  caseId: string
) {
  const marker = READY_MARKERS[surface];
  const title = await caseTitle(caseId);
  if (surface === 'agent' || surface === 'workspace') {
    await gotoApp(page, surfacePath(surface, info), info, { marker });
    await expect(page).toHaveURL(
      url => url.pathname === routes.agentWorkspace(info) && url.search === ''
    );
    await expect(page.locator('body')).not.toContainText(title);
    await expect(page.locator('body')).not.toContainText(caseId);
    return page.locator(
      '[data-testid="agent-claim-row"], [data-testid="claim-row"], a[href*="/claims"]'
    );
  }
  if (surface === 'staff') {
    await gotoApp(page, surfacePath(surface, info, title), info, { marker });
    return page.getByTestId('staff-claim-title').and(page.getByText(title, { exact: true }));
  }
  await gotoApp(page, surfacePath(surface, info, caseId), info, { marker });
  // A failed admin read keeps the ready marker but renders recovery instead of rows.
  await expect(page.getByTestId('admin-claims-read-recovery')).toHaveCount(0);
  const result = page.getByTestId('admin-claims-read-result').filter({ visible: true });
  await expect(result).not.toHaveText('');
  return page.locator(`a[data-testid="view-claim"][href$="/admin/claims/${caseId}"]`);
}

async function expectMemberSearch(page: Page, info: TestInfo, caseId: string, listed: boolean) {
  const path = `${routes.memberClaims(info)}?search=${encodeURIComponent(caseId)}`;
  const response = await gotoApp(page, path, info, { marker: READY_MARKERS.member });
  expect(response?.status(), `member read ${caseId}`).toBe(200);
  await expect(page).toHaveURL(url => url.pathname + url.search === path);
  await expect(page.getByTestId('not-found-page')).toHaveCount(0);

  const list = page.getByTestId('member-claims-table-region').filter({ visible: true });
  await expect(list.getByTestId('member-claims-read-failed')).toHaveCount(0);
  const settled = listed ? list.getByRole('table') : list.getByTestId('member-claims-empty');
  await expect(settled).toBeVisible();
  const rows = list.getByTestId('member-case-row').filter({ visible: true });
  await expect(rows).toHaveCount(listed ? 1 : 0);
  const caseLink = `a[href$="/member/claims/${caseId}"]`;
  const hit = rows.locator(caseLink).filter({ visible: true });
  await expect(hit).toHaveCount(listed ? 1 : 0);
  await expect(page.locator(caseLink).filter({ visible: true })).toHaveCount(listed ? 1 : 0);
  await expect(page.getByTestId('member-cases-next-request').filter({ visible: true })).toHaveCount(
    0
  );
}

export async function expectListRow(page: Page, info: TestInfo, row: ListRow) {
  const [surface, caseId, listed] = row;
  if (surface === 'member') {
    await expectMemberSearch(page, info, caseId, listed);
    return;
  }
  const label = `${surface} list ${caseId}`;
  // Navigation can keep an earlier render hidden in the DOM; only the visible list counts.
  const hit: Locator = (await openRow(page, info, surface, caseId)).filter({ visible: true });
  await expect(page.getByTestId('not-found-page'), label).toHaveCount(0);
  await expect(hit, label).toHaveCount(listed ? 1 : 0);
}

/** Reads every page of the filtered ops view and returns the listed case ids. */
async function readOpsCaseIds(page: Page, info: TestInfo, filter: OpsFilter): Promise<string[]> {
  const query = await opsQuery(filter);
  return collectOpsPages(async index => {
    query.set('page', String(index));
    await gotoApp(page, `/admin/claims?${query}`, info, { marker: READY_MARKERS.ops });
    await expect(page.getByTestId('not-found-page')).toHaveCount(0);
    const cards = page.locator('a[data-testid="claim-operational-card"]').filter({ visible: true });
    const hrefs = await cards.evaluateAll(links => links.map(link => link.getAttribute('href')));
    const more = page.getByTestId('load-more-button').filter({ visible: true });
    return { ids: hrefs.map(href => href?.split('/').pop() ?? ''), more: (await more.count()) > 0 };
  });
}

export async function expectOpsRow(page: Page, info: TestInfo, row: OpsRow) {
  const [filter, caseId, listed, control] = row;
  const label = `ops ${JSON.stringify(filter)} ${caseId}`;
  const ids = await readOpsCaseIds(page, info, filter);
  // A failed ops read renders an empty view, so the control case proves the read succeeded.
  expect(ids, `${label} control ${control}`).toContain(control);
  expect(
    ids.filter(id => id === caseId),
    label
  ).toHaveLength(listed ? 1 : 0);
}

export async function expectSurfaceDenied(page: Page, info: TestInfo, surface: DeniableSurface) {
  const label = `${surface} list denied`;
  await gotoApp(page, surfacePath(surface, info), info, { marker: 'not-found-page' });
  // The locale error boundary reuses the not-found marker; a render failure is not a denial.
  const notFound = page.locator('[data-testid="not-found-page"]:visible');
  await expect(notFound, label).toBeVisible();
  await expect(notFound, label).not.toContainText(RENDER_ERROR);
  await expect(page.getByTestId(READY_MARKERS[surface]), label).toHaveCount(0);
}
