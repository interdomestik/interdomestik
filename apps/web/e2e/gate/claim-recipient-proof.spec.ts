import { randomUUID } from 'node:crypto';
import { claimCorrespondence, claimDocuments, db, eq } from '@interdomestik/database';
import type { Locator, Page, Route, TestInfo } from '@playwright/test';
import mk from '../../src/messages/mk/staff-correspondence.json';
import sq from '../../src/messages/sq/staff-correspondence.json';
import { expect, test } from '../fixtures/auth.fixture';
import { getProjectUrlInfo } from '../fixtures/auth.project';
import {
  createDoorClaim,
  requireDoorActor,
  type DoorClaim,
} from '../fixtures/one-door-data.fixture';
import { routes } from '../routes';
import { gotoApp } from '../utils/navigation';
import { isKsGateProject, isMkGateProject } from './gate-project-identity';
import { isLocalOfficeHttpUrl, requireOfficeDatabase } from './office-mk-document.fixture';
import { openStaffCaseRow } from './staff-case-disclosures';

type Copy = (typeof sq)['staff-correspondence'];
const caseCopy = {
  sq: {
    party: 'Sigurimi Liria',
    destination: 'Rruga e Blirit 12, Prishtinë',
    source: 'Polica 4471, faqja 2',
    file: 'marreveshja.pdf',
    note: 'Zarfi iu dorëzua recepsionit.',
    receipt: 'Fletëdorëzim 88120',
    correction: 'Fletëdorëzimi i përket adresës fqinje.',
  },
  mk: {
    party: 'Вардар Осигурување',
    destination: 'Липова 12, Скопје',
    source: 'Полиса 4471, страница 2',
    file: 'dogovor.pdf',
    note: 'Пликот е предаден на рецепција.',
    receipt: 'Доставница 88120',
    correction: 'Доставницата се однесува на соседната адреса.',
  },
};
type Sample = (typeof caseCopy)['sq'];
const kinds = ['recovery_agreement', 'power_of_attorney', 'consent_or_lawful_basis'] as const;
const currentUtc = () => new Date().toISOString().slice(0, -1);

async function createProofCase(locale: 'mk' | 'sq', sample: Sample) {
  const staff = await requireDoorActor(locale === 'mk' ? 'MK_STAFF' : 'KS_STAFF');
  const claim = await createDoorClaim(locale === 'mk' ? 'MK_MEMBER' : 'KS_MEMBER', {
    staffId: staff.id,
    branchId: staff.branchId,
  });
  const id = randomUUID();
  await db.insert(claimDocuments).values({
    id,
    tenantId: claim.tenantId,
    accessTenantId: claim.tenantId,
    claimId: claim.id,
    name: sample.file,
    bucket: 'claim-evidence',
    filePath: `pii/tenants/${claim.tenantId}/claims/${claim.id}/${id}.pdf`,
    fileType: 'application/pdf',
    fileSize: 400,
    category: 'legal',
    uploadedBy: staff.id,
  });
  return claim;
}

async function recordBases(page: Page, copy: Copy, locale: 'mk' | 'sq', sample: Sample) {
  const panel = page.getByRole('region', { name: copy.authorities.title, includeHidden: true });
  await openStaffCaseRow(panel);
  const form = panel.getByRole('form', { name: copy.authorities.record });
  for (const kind of kinds) {
    const label = copy.authorities.kinds[kind];
    await form.getByLabel(copy.authorities.kind).selectOption(kind);
    await form.getByLabel(copy.authorities.instrument).selectOption({ label: sample.file });
    await form.getByLabel(copy.authorities.version).fill(label);
    await form.getByLabel(copy.authorities.grantedUtc).fill('2020-01-02T10:00');
    if (kind === 'power_of_attorney') {
      await form.getByLabel(copy.authorities.jurisdiction).fill(locale === 'mk' ? 'MK' : 'XK');
      await form.getByRole('checkbox', { name: copy.authorities.attestJurisdiction }).check();
    }
    if (kind === 'consent_or_lawful_basis')
      await form.getByLabel(copy.authorities.purpose).fill(sample.note);
    await form.getByRole('button', { name: copy.authorities.record }).click();
    await expect(
      panel.getByText(copy.authorities.versionValue.replace('{version}', label))
    ).toBeVisible();
  }
}

async function openRegister(page: Page, claim: DoorClaim, info: TestInfo) {
  await gotoApp(page, routes.staffClaimDetail(claim.id, info), info, {
    marker: 'staff-claim-detail-ready',
  });
  await openStaffCaseRow(page.getByTestId('staff-correspondence-list'));
}

async function prepareDispatch(page: Page, copy: Copy, sample: Sample) {
  const form = page.getByRole('form', { name: copy.entry.title });
  await form.getByLabel(copy.entry.directionLabel).selectOption('outbound');
  await expect(form.getByLabel(copy.proof.destination)).toHaveCount(0);
  await form.getByRole('checkbox', { name: copy.proof.include }).check();
  await form.getByLabel(copy.entry.occurredUtc).fill(currentUtc());
  await form.getByLabel(copy.entry.organisation, { exact: true }).fill(sample.party);
  await form.getByLabel(copy.entry.reference).fill('CK 2026-4471');
  await form.getByLabel(copy.entry.channel).selectOption('post');
  await form.getByLabel(copy.entry.body).fill(sample.note);
  await form.getByLabel(copy.proof.destination).fill(sample.destination);
  await form.getByLabel(copy.proof.addressSource).selectOption('policy_or_contract');
  await form.getByLabel(copy.proof.sourceReference).fill(sample.source);
  for (const kind of kinds.slice(0, 2)) {
    const label = copy.authorities.kinds[kind];
    await form.getByLabel(label).selectOption({ label });
  }
  await form.getByRole('checkbox', { name: sample.file, exact: true }).check();
  const sharing = copy.authorities.kinds.consent_or_lawful_basis;
  await form.getByLabel(sharing).selectOption({ label: sharing });
  await form.getByRole('checkbox', { name: copy.entry.attestSharing }).check();
  return form;
}

async function loseDispatchAnswer(page: Page, form: Locator, copy: Copy) {
  const payloads: string[] = [];
  const endpoint = page.url().split('#')[0];
  const intercept = async (route: Route) => {
    const request = route.request();
    const payload = request.postData();
    if (
      request.method() !== 'POST' ||
      !request.headers()['next-action'] ||
      !payload?.includes('"recipientProof"')
    ) {
      await route.continue();
      return;
    }
    payloads.push(payload);
    if (payloads.length === 1) {
      const committed = await route.fetch();
      expect(committed.status()).toBe(200);
      await route.abort('failed');
    } else {
      await route.continue();
    }
  };
  await page.route(endpoint, intercept);
  try {
    const submit = form.getByRole('button', { name: copy.entry.record });
    await submit.click();
    await expect(form.getByRole('alert')).toHaveText(copy.feedback.failed);
    await submit.click();
    await expect(form.getByText(copy.feedback.saved, { exact: true })).toBeVisible();
    expect(payloads).toHaveLength(2);
    expect(payloads[1]).toBe(payloads[0]);
  } finally {
    await page.unroute(endpoint, intercept);
  }
}

async function recordObservation(panel: Locator, copy: Copy, sample: Sample) {
  await panel.getByRole('button', { name: copy.proof.addObservation }).click();
  const form = panel.getByRole('form');
  await expect(form.getByRole('heading', { name: copy.proof.title })).toBeFocused();
  await form.getByLabel(copy.proof.eventAt).fill(currentUtc());
  await form.getByLabel(copy.proof.receiptReference).fill(sample.receipt);
  await form.getByLabel(copy.proof.attestation).fill(sample.note);
  await form.getByRole('button', { name: copy.proof.saveObservation }).click();
  await expect(panel.getByTestId('recipient-proof-state')).toHaveAttribute(
    'data-state',
    'delivered'
  );
}

async function correctObservation(panel: Locator, copy: Copy, sample: Sample) {
  await panel.getByRole('button', { name: copy.proof.correct }).click();
  const form = panel.getByRole('form');
  await form.getByLabel(copy.proof.eventAt).fill(currentUtc());
  await form.getByLabel(copy.proof.reason).fill(sample.correction);
  await form.getByRole('button', { name: copy.proof.saveObservation }).click();
  await expect(panel.getByText(sample.correction)).toBeVisible();
  await expect(panel.getByText(sample.receipt)).toBeVisible();
  await expect(panel.getByTestId('recipient-proof-state')).toHaveAttribute('data-state', 'sent');
}

async function expectFitted(page: Page, panel: Locator, width: number) {
  await page.setViewportSize({ width, height: 900 });
  await expect(panel).toBeVisible();
  expect(await panel.evaluate(node => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(
    true
  );
}

async function expectTextZoomFits(page: Page, panel: Locator) {
  await page.setViewportSize({ width: 320, height: 800 });
  const original = await page.evaluate(() => {
    const root = document.documentElement;
    const previous = root.style.fontSize;
    root.style.fontSize = 2 * Number.parseFloat(getComputedStyle(root).fontSize) + 'px';
    return previous;
  });
  try {
    await expectFitted(page, panel, 320);
  } finally {
    await page.evaluate(size => {
      document.documentElement.style.fontSize = size;
    }, original);
  }
}

test('assigned staff record and reconcile the dispatch, delivery and correction', async ({
  staffPage,
  authenticatedPage,
  branchManagerPage,
}, info) => {
  test.skip(
    !isKsGateProject(info.project.name) && !isMkGateProject(info.project.name),
    'Recipient proof is scoped to the KS and MK gate tenants'
  );
  const { origin } = getProjectUrlInfo(info, null);
  test.skip(
    !isLocalOfficeHttpUrl(origin),
    'Only a disposable local gate may write recipient proof fixtures'
  );
  requireOfficeDatabase(origin);
  test.setTimeout(120_000);
  const locale = isMkGateProject(info.project.name) ? 'mk' : 'sq';
  const copy = (locale === 'mk' ? mk : sq)['staff-correspondence'];
  const sample = caseCopy[locale];
  // A unique case per attempt belongs to the isolated gate DB. Its immutable history is
  // disposed of with that database, following the correspondence gate.
  const claim = await createProofCase(locale, sample);
  await openRegister(staffPage, claim, info);
  await staffPage.setViewportSize({ width: 390, height: 900 });
  await recordBases(staffPage, copy, locale, sample);
  const form = await prepareDispatch(staffPage, copy, sample);
  await loseDispatchAnswer(staffPage, form, copy);
  const panel = staffPage.getByTestId('recipient-proof');
  await expect(panel.getByTestId('recipient-proof-state')).toHaveAttribute('data-state', 'sent');
  await expect(panel.getByRole('heading', { level: 4, name: copy.proof.title })).toBeFocused();
  await expect(panel).toContainText(sample.destination);
  await expect(panel).toContainText(sample.source);
  await expect(panel.getByText(sample.file, { exact: true })).toBeVisible();
  await expect(
    panel.getByText(copy.proof.uploadedAt.split('{date}')[0], { exact: false })
  ).toBeVisible();
  await expectTextZoomFits(staffPage, panel);
  await expectFitted(staffPage, panel, 390);
  await recordObservation(panel, copy, sample);
  await expectFitted(staffPage, panel, 1440);
  await correctObservation(panel, copy, sample);

  await openRegister(staffPage, claim, info);
  const row = staffPage.getByTestId('staff-correspondence-entry').filter({ hasText: sample.party });
  await expect(row).toHaveCount(1);
  await row.getByRole('button', { name: copy.proof.title }).click();
  await expect(panel.getByText(sample.correction)).toBeVisible();
  await expect(panel.getByText(sample.receipt)).toBeVisible();
  await expectFitted(staffPage, panel, 1440);
  expect(
    await db.select().from(claimCorrespondence).where(eq(claimCorrespondence.claimId, claim.id))
  ).toHaveLength(1);

  await gotoApp(authenticatedPage, routes.memberClaimDetail(claim.id, info), info, {
    marker: 'member-claim-detail-page',
  });
  await gotoApp(branchManagerPage, routes.staffClaimDetail(claim.id, info), info, {
    marker: 'staff-claim-detail-ready',
  });
  const summary = branchManagerPage.getByRole('region', {
    name: copy.summary.title,
    includeHidden: true,
  });
  await expect(summary.getByText(copy.summary.total.replace('{total}', '1'))).toBeVisible();
  await expect(summary.locator('time')).toHaveCount(1);
  for (const page of [authenticatedPage, branchManagerPage]) {
    await expect(page.getByTestId('recipient-proof')).toHaveCount(0);
    await expect(page.getByText(sample.destination, { exact: true })).toHaveCount(0);
    await expect(page.getByText(sample.receipt, { exact: true })).toHaveCount(0);
  }
});
