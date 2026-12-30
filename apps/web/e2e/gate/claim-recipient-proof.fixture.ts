import { randomUUID } from 'node:crypto';
import {
  and,
  claimAuthorities,
  claimCorrespondence,
  claimDocuments,
  claims,
  db,
  eq,
} from '@interdomestik/database';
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
// every open queue; dated back it is not the member's newest case, which other specs look up
// (resolveSeededClaimContext). Later specs see both as they would without this case.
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
      .set({ ...claimLifecycleFieldsForStatus('resolved'), createdAt: new Date('2020-01-01') })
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

export async function prepareCorrection(panel: Locator, copy: Copy, sample: Sample) {
  await panel.getByRole('button', { name: copy.proof.correct }).click();
  const form = panel.getByRole('form');
  // The browser offers whole minutes only: the field starts with the stored instant and stays as it is.
  await expect(form.getByLabel(copy.proof.eventAt)).toHaveValue(/^\d{4}-\d\d-\d\dT\d\d:\d\d/);
  await form.getByLabel(copy.proof.reason).fill(sample.correction);
  return form;
}

export async function correctObservation(panel: Locator, copy: Copy, sample: Sample) {
  const form = await prepareCorrection(panel, copy, sample);
  await form.getByRole('button', { name: copy.proof.saveObservation }).click();
  await expect(panel.getByText(sample.correction)).toBeVisible();
  await expect(panel.getByText(sample.receipt)).toBeVisible();
  await expect(panel.getByTestId('recipient-proof-state')).toHaveAttribute('data-state', 'sent');
}

export async function revokeFixtureRepresentation(claim: DoorClaim, authorityId: string) {
  const [revoked] = await db
    .update(claimAuthorities)
    .set({ revokedByUserId: claimAuthorities.recordedByStaffId })
    .where(
      and(
        eq(claimAuthorities.claimId, claim.id),
        eq(claimAuthorities.tenantId, claim.tenantId),
        eq(claimAuthorities.id, authorityId),
        eq(claimAuthorities.kind, 'power_of_attorney')
      )
    )
    .returning({ revokedAt: claimAuthorities.revokedAt });
  expect(revoked?.revokedAt).toBeInstanceOf(Date);
}

export async function addPictureCorrespondenceHistory(claim: DoorClaim, locale: 'mk' | 'sq') {
  const staff = await requireDoorActor(locale === 'mk' ? 'MK_STAFF' : 'KS_STAFF');
  // Supply a full page of earlier replies so the saved dispatch can leave the current page.
  await db.insert(claimCorrespondence).values(
    Array.from({ length: 20 }, (_, index) => ({
      tenantId: claim.tenantId,
      claimId: claim.id,
      correlationId: randomUUID(),
      direction: 'inbound',
      partyKind: 'insurer',
      partyOrganisation:
        locale === 'mk' ? 'Елена Маркова, Липа Осигурување' : 'Elira Berisha, Sigurimi Lisi',
      channel: 'email',
      occurredAt: new Date(Date.UTC(2026, 0, index + 1, 9, 30)),
      body:
        locale === 'mk'
          ? 'Потврден е приемот на документите.'
          : 'U konfirmua pranimi i dokumenteve.',
      recordedByStaffId: staff.id,
    }))
  );
}
