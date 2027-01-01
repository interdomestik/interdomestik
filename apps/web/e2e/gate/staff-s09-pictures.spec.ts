import type { Locator } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import mkClaims from '../../src/messages/mk/agent-claims.json';
import sqClaims from '../../src/messages/sq/agent-claims.json';
import { expect, test } from '../fixtures/auth.fixture';
import { getProjectUrlInfo } from '../fixtures/auth.project';
import { routes } from '../routes';
import { gotoApp } from '../utils/navigation';
import { runSequentially } from '../utils/run-sequentially';
import { dismissCookies } from './acq3b-ui.fixture';
import {
  caseCopy,
  correctObservation,
  currentUtc,
  entryPanel,
  openRegister,
  prepareDispatch,
  proofCopy,
  recordBases,
  revokeFixtureRepresentation,
  withProofCase,
} from './claim-recipient-proof.fixture';
import { isLocalOfficeHttpUrl, requireOfficeDatabase } from './office-mk-document.fixture';
import { openStaffCaseRow } from './staff-case-disclosures';
import {
  checkRegisterReflow,
  instrument,
  photograph,
  shown,
  watchMessages,
  type State,
} from './staff-s09-pictures.fixture';

test('staff S09 and branch pictures at desktop and phone widths', async ({
  staffPage,
  branchManagerPage,
}, info) => {
  const project = info.project.name;
  info.skip(!['gate-ks-sq', 'gate-mk-mk'].includes(project), 'Pictures use the KS and MK gates');
  test.setTimeout(180_000);
  const out = process.env.VIS_OUT;
  info.skip(!out, 'Pictures are enabled by VIS_OUT');
  if (!out) throw new Error('VIS_OUT must name the picture output directory');
  const { origin } = getProjectUrlInfo(info, null);
  if (!isLocalOfficeHttpUrl(origin)) throw new Error('Pictures require the local office app');
  requireOfficeDatabase(origin);
  await mkdir(out, { recursive: true });

  const locale = project === 'gate-mk-mk' ? 'mk' : 'sq';
  const copy = proofCopy[locale];
  const { details, staff_actions } = (locale === 'mk' ? mkClaims : sqClaims)['agent-claims'].claims;
  const sample = {
    ...caseCopy[locale],
    file: instrument,
    party: locale === 'sq' ? 'Sigurimi Pisha e Kaltër' : 'Осигурување Син Бор',
    destination:
      locale === 'sq' ? 'Kutia postare 12, Qyteti Shembull' : 'Поштенско сандаче 12, Примерград',
  };
  const staffMessages = watchMessages(staffPage);
  const managerMessages = watchMessages(branchManagerPage);
  const picture = (state: State, ...parts: Locator[]) => {
    const messages = parts[0].page() === staffPage ? staffMessages : managerMessages;
    return runSequentially([1440, 390], width =>
      photograph(parts, state, locale, width, out, messages)
    );
  };

  // withProofCase retires the case in finally. The picture runner destroys its disposable
  // database at the end, which removes the append-only authority and correspondence rows.
  await withProofCase(locale, sample, async claim => {
    await staffPage.setViewportSize({ width: 1440, height: 1000 });
    await gotoApp(staffPage, routes.staffClaimDetail(claim.id, info), info, {
      marker: 'staff-claim-detail-ready',
    });
    await dismissCookies(staffPage);
    await recordBases(staffPage, copy, locale, sample);
    await openStaffCaseRow(staffPage.getByTestId('staff-correspondence-list'));
    const letter = staffPage.getByRole('region', { name: copy.entry.title, includeHidden: true });
    await openStaffCaseRow(letter);
    const dispatch = await prepareDispatch(staffPage, copy, sample);
    const representation = await dispatch
      .getByLabel(copy.authorities.kinds.power_of_attorney)
      .inputValue();
    expect(representation).toBeTruthy();
    const sentAt = await dispatch.getByLabel(copy.entry.occurredUtc).inputValue();
    await dispatch.getByRole('button', { name: copy.entry.record, exact: true }).click();

    const proof = entryPanel(staffPage, sample.party);
    const proofState = proof.getByTestId('recipient-proof-state');
    await expect(proofState).toHaveAttribute('data-state', 'sent');
    await proof.getByRole('button', { name: copy.proof.addObservation }).click();
    const delivery = proof.getByRole('form');
    await delivery.getByLabel(copy.proof.eventAt).fill(currentUtc());
    await delivery.getByLabel(copy.proof.receiptReference).fill(sample.receipt);
    await delivery.getByLabel(copy.proof.attestation).fill(sample.note);
    await checkRegisterReflow(staffPage, [delivery.getByLabel(copy.proof.eventAt)]);
    await picture('proof-form', delivery);
    await delivery.getByRole('button', { name: copy.proof.saveObservation }).click();
    await expect(proofState).toHaveAttribute('data-state', 'delivered');
    await correctObservation(proof, copy, sample);
    await expect(proof.getByText(copy.proof.corrected, { exact: true })).toBeVisible();
    const reference = staffPage.getByTestId('staff-register-reference');
    await expect(reference).toContainText(details.workspace.reference_label);
    const caseNumber = await staffPage.getByTestId('staff-claim-workspace-reference').innerText();
    await expect(reference).toContainText(caseNumber);
    await picture('proof', proof);

    await revokeFixtureRepresentation(claim, representation);
    await openRegister(staffPage, claim, info);
    const row = shown(staffPage, 'staff-correspondence-entry').filter({ hasText: sample.party });
    await row.getByLabel(copy.list.followUpUtc).fill(sentAt);
    await row.getByRole('button', { name: copy.list.saveFollowUp, exact: true }).click();
    await expect(row.getByTestId('staff-correspondence-overdue')).toBeVisible();
    await openStaffCaseRow(letter);
    const direction = letter.getByRole('form').getByLabel(copy.entry.directionLabel);
    await direction.selectOption('inbound');
    await expect(direction).toHaveValue('inbound');
    await checkRegisterReflow(staffPage, [
      letter.getByLabel(copy.entry.occurredUtc),
      letter.getByLabel(copy.entry.replyTo),
    ]);
    await picture('letter', letter.filter({ visible: true }));
    await direction.selectOption('outbound');
    const hintId = await direction.getAttribute('aria-describedby');
    const hint = letter
      .locator('[id]')
      .and(letter.getByText(details.picture.missing, { exact: true }).locator('xpath=..'));
    await expect(hint).toHaveAttribute('id', hintId ?? '');
    await expect(hint).toHaveText(new RegExp(copy.authorities.kinds.power_of_attorney));
    await expect(hint).not.toContainText(copy.authorities.kinds.recovery_agreement);
    const authorityLink = hint.getByRole('link', { name: copy.authorities.title });
    await expect(authorityLink).toHaveAttribute('href', '#staff-claim-authorities');
    await picture('outbound', letter.filter({ visible: true }));
    await authorityLink.press('Enter');

    const authorities = staffPage.getByRole('region', {
      name: copy.authorities.title,
      includeHidden: true,
    });
    await expect(authorities).toBeVisible();
    await openStaffCaseRow(authorities);
    const authority = authorities.getByRole('form', { name: copy.authorities.record });
    const kind = authority.getByLabel(copy.authorities.kind);
    await kind.selectOption('signed_assignment');
    await expect(kind).toHaveValue('signed_assignment');
    await checkRegisterReflow(staffPage, [
      authority.getByLabel(copy.authorities.grantedUtc),
      authority.getByLabel(copy.authorities.expiresUtc),
    ]);
    await picture('authority', authority);

    const staffHeader = shown(staffPage, 'staff-claim-workspace-header');
    await expect(staffHeader.getByTestId('staff-claim-workspace-back')).toBeVisible();
    await expect(staffHeader.getByTestId('staff-claim-late-link')).toHaveAttribute(
      'href',
      `/${locale}/staff/claims?view=late`
    );
    const phase = shown(staffPage, 'case-phase-large');
    const nextAction = shown(staffPage, 'staff-case-next-action');
    const turn = shown(staffPage, 'staff-case-turn');
    const assignee = turn.getByText(staff_actions.assignment.current_assignee);
    await expect(nextAction.getByRole('heading', { name: copy.list.overdue })).toBeVisible();
    const overdueLink = nextAction.getByRole('link', { name: copy.list.title });
    await expect(overdueLink).toHaveAttribute('href', '#staff-claim-procedure');
    await openStaffCaseRow(letter, false);
    await overdueLink.press('Enter');
    await expect(letter).toBeVisible();
    await expect(
      letter.locator('xpath=ancestor::details[@data-case-disclosure][last()]/summary')
    ).toContainText(details.workspace.procedure);
    await picture('case', staffHeader, nextAction, turn, phase);
    await expect(assignee).toBeVisible();
    await staffPage.setViewportSize({ width: 1440, height: 1000 });
    await expect(assignee).toBeHidden();

    await gotoApp(branchManagerPage, routes.staffClaimDetail(claim.id, info), info, {
      marker: 'staff-claim-detail-ready',
    });
    const managerHeader = shown(branchManagerPage, 'staff-claim-workspace-header');
    const notice = shown(branchManagerPage, 'staff-claim-readonly-notice');
    await expect(managerHeader.getByTestId('staff-claim-workspace-back')).toBeVisible();
    await picture('manager', managerHeader, notice);

    if (!claim.branchId) throw new Error('The seeded claim needs the manager’s branch');
    await gotoApp(branchManagerPage, routes.adminBranchDetail(claim.branchId, info), info, {
      marker: 'branch-home-ready',
    });
    const branch = shown(branchManagerPage, 'branch-home-ready');
    await expect(branch.getByTestId('branch-dashboard-title')).toBeVisible();
    await expect(branch.getByTestId('branch-home-agent-health')).toBeVisible();
    await picture('branch', branch);
  });
});
