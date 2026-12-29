import { randomUUID } from 'node:crypto';
import { claimDocuments, claims, db, eq } from '@interdomestik/database';
import { claimLifecycleFieldsForStatus } from '@interdomestik/database/claim-lifecycle';
import type { Locator, Page, TestInfo } from '@playwright/test';
import mk from '../../src/messages/mk/staff-correspondence.json';
import sq from '../../src/messages/sq/staff-correspondence.json';
import { expect } from '../fixtures/auth.fixture';
import {
  createDoorClaim,
  requireDoorActor,
  type DoorClaim,
} from '../fixtures/one-door-data.fixture';
import { routes } from '../routes';
import { gotoApp } from '../utils/navigation';
import { openStaffCaseRow } from './staff-case-disclosures';

export const proofCopy = { mk: mk['staff-correspondence'], sq: sq['staff-correspondence'] };
export type Copy = (typeof sq)['staff-correspondence'];
export const caseCopy = {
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
export type Sample = (typeof caseCopy)['sq'];
const kinds = ['recovery_agreement', 'power_of_attorney', 'consent_or_lawful_basis'] as const;
// A datetime-local value in the browser's shortest form; longer forms are refused as malformed.
export const currentUtc = () =>
  new Date()
    .toISOString()
    .slice(0, -1)
    .replace(/(:00)?\.000$|0{1,2}$/, '');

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

// The history of a dispatch is append-only, so the case cannot be deleted. Once resolved it leaves
// every open queue, and later specs see the queue as they would without this case.
export async function withProofCase(
  locale: 'mk' | 'sq',
  sample: Sample,
  run: (claim: DoorClaim) => Promise<void>
) {
  const claim = await createProofCase(locale, sample);
  try {
    await run(claim);
  } finally {
    await db
      .update(claims)
      .set(claimLifecycleFieldsForStatus('resolved'))
      .where(eq(claims.id, claim.id));
  }
}

// Scope the panel to the saved entry once the register has refreshed.
export function entryPanel(page: Page, entryText: string) {
  return page
    .getByTestId('staff-correspondence-entry')
    .filter({ hasText: entryText, visible: true })
    .getByTestId('recipient-proof');
}

export function watchMissingMessages(page: Page) {
  const missing: string[] = [];
  page.on('console', message => {
    if (message.text().includes('MISSING_MESSAGE')) missing.push(message.text());
  });
  page.on('pageerror', error => {
    if (error.message.includes('MISSING_MESSAGE')) missing.push(error.message);
  });
  return missing;
}

export async function recordBases(page: Page, copy: Copy, locale: 'mk' | 'sq', sample: Sample) {
  const panel = page.getByRole('region', { name: copy.authorities.title, includeHidden: true });
  await openStaffCaseRow(panel);
  const form = panel.getByRole('form', { name: copy.authorities.record });
  const record = async (kind: (typeof kinds)[number]) => {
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
  };
  // One form, one record after the other.
  await record(kinds[0]);
  await record(kinds[1]);
  await record(kinds[2]);
}

export async function openRegister(page: Page, claim: DoorClaim, info: TestInfo) {
  await gotoApp(page, routes.staffClaimDetail(claim.id, info), info, {
    marker: 'staff-claim-detail-ready',
  });
  await openStaffCaseRow(page.getByTestId('staff-correspondence-list'));
}

export async function prepareDispatch(page: Page, copy: Copy, sample: Sample) {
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
  const recovery = copy.authorities.kinds[kinds[0]];
  await form.getByLabel(recovery).selectOption({ label: recovery });
  const representation = copy.authorities.kinds[kinds[1]];
  await form.getByLabel(representation).selectOption({ label: representation });
  await form.getByRole('checkbox', { name: sample.file, exact: true }).check();
  const sharing = copy.authorities.kinds.consent_or_lawful_basis;
  await form.getByLabel(sharing).selectOption({ label: sharing });
  await form.getByRole('checkbox', { name: copy.entry.attestSharing }).check();
  return form;
}

export async function correctObservation(panel: Locator, copy: Copy, sample: Sample) {
  await panel.getByRole('button', { name: copy.proof.correct }).click();
  const form = panel.getByRole('form');
  await form.getByLabel(copy.proof.eventAt).fill(currentUtc());
  await form.getByLabel(copy.proof.reason).fill(sample.correction);
  await form.getByRole('button', { name: copy.proof.saveObservation }).click();
  await expect(panel.getByText(sample.correction)).toBeVisible();
  await expect(panel.getByText(sample.receipt)).toBeVisible();
  await expect(panel.getByTestId('recipient-proof-state')).toHaveAttribute('data-state', 'sent');
}
