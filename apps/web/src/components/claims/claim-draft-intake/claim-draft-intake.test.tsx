import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import en from '../../../messages/en/claims.json';
import mk from '../../../messages/mk/claims.json';
import sq from '../../../messages/sq/claims.json';
import sr from '../../../messages/sr/claims.json';
import { SecureSaveBand } from '@/app/[locale]/components/home/free-start-intake-shell/secure-save-band';
import type { DraftSaveState } from '@/app/[locale]/components/home/free-start-intake-shell/types';
import { ClaimDraftIntake } from './index';

// prettier-ignore
const a = vi.hoisted(() => ({ account: vi.fn(), create: vi.fn(), delete: vi.fn(), list: vi.fn(), resume: vi.fn(), update: vi.fn() }));
vi.mock('@/actions/free-start-drafts', () => ({
  getFreeStartDraftAccount: a.account.mockResolvedValue({
    ok: true,
    emailVerified: true,
    expectedContext: { ownerUserId: 'owner-a', tenantId: 'tenant_ks' },
  }),
  createFreeStartDraft: a.create,
  deleteFreeStartDraft: a.delete,
  listFreeStartDrafts: a.list,
  resumeFreeStartDraft: a.resume,
  updateFreeStartDraft: a.update,
}));
const claim = vi.hoisted(() => ({
  lookup: vi.fn().mockResolvedValue({ claim: null }),
  submit: vi.fn(),
}));
// prettier-ignore
vi.mock('@/actions/claims/create-from-saved-draft', () => ({ createClaimFromSavedDraft: claim.submit, lookupSavedDraftClaim: claim.lookup }));

// prettier-ignore
const saveStates: DraftSaveState[] = ['idle', 'saving', 'saved', 'dirty', 'loading', 'conflict', 'limit', 'invalid', 'unsupported', 'accountContext', 'error', 'deleted'];
// prettier-ignore
const claimCopy = {
  heading: 'Prepare your claim draft', supporting: 'Save the facts you have now and return later.',
  truth: 'Draft only — this does not create or submit a claim.', categoryHeading: 'Choose what happened',
  categoryBody: 'Vehicle and property preparation are available.', categoryContinue: 'Continue to details',
  unsupported: 'Not available in this draft', previewHeading: 'Review your preparation facts',
  previewBody: 'Save explicitly when these facts are ready.', backToDetails: 'Back to details',
  submitDisabled: 'Submit claim — requirements not met', submitExplanation: 'Submitting a claim requires active membership and a complete, saved draft with no unsaved changes. Saving the draft does not submit the claim.', submitFirstSaveExplanation: 'Save this complete draft first. Submitting also requires active membership. Saving the draft does not submit the claim.', submitIncompleteExplanation: 'Complete the required draft facts, then save the draft before submitting. Active membership is still required, and saving does not submit the claim.', submitMembershipExplanation: 'To submit a claim, you need an active membership. You can keep managing this saved draft; saving it does not submit the claim.', submitUnsavedExplanation: 'Save your changes before submitting. Saving changes does not submit the claim.',
  existingCaseSuccess: 'There is already a submitted case for this saved draft.',
};
// prettier-ignore
const secureCopy = {
  continuation: { body: 'Continue body', label: 'Continue saved draft', loading: 'Loading saved draft', failed: 'Could not open saved draft', retry: 'Try again', back: 'Back to saved drafts' },
  eyebrow: 'Draft', heading: 'Secure save', body: 'Body', privacy: 'Privacy', save: 'Save',
  saveChanges: 'Save changes', startAnother: 'Start another',
  status: Object.fromEntries(saveStates.map(state => [state, state])),
  manage: { delete: 'Delete', emptyBody: 'None', emptyHeading: 'None', heading: 'Manage', inProgress: 'In progress',
    loadMore: 'More', loading: 'Loading', open: 'Manage', ready: 'Ready', resume: 'Resume' },
  delete: { body: 'Body', cancel: 'Cancel', confirm: 'Delete', heading: 'Delete?' },
  otp: { body: 'Body', changeEmail: 'Change', codeLabel: 'Code', emailLabel: 'Email', heading: 'Verify',
    send: 'Send', sending: 'Sending', sent: 'Sent', verify: 'Verify', verifying: 'Verifying', errors: {} },
};
// prettier-ignore
const savedDraft = { category: 'vehicle', clientRequestId: 'req-1', counterparty: 'Insurer', createdAt: '2026-07-01T00:00:00.000Z', desiredOutcome: 'repair', id: '63ffc31e-8c64-4758-995a-c57f40de7568', incidentDate: '2026-07-01', issueType: 'collision', resumeStep: 'preview', summary: 'Saved facts.', updatedAt: '2026-07-02T00:00:00.000Z', version: 1 };
// prettier-ignore
const claimStart = { confirmed: true as const, handoffContext: { source: 'diaspora-green-card' as const, country: 'IT' as const, incidentLocation: 'abroad' as const }, incidentCountryCode: 'IT' as const };
vi.mock('next-intl', () => ({
  NextIntlClientProvider: ({ children }: { children: React.ReactNode }) => children,
  useLocale: () => 'en',
  useTranslations: (namespace: string) => {
    // prettier-ignore
    const t = ((key: string) => key) as
      ((key: string) => string) & { raw: (key: string) => unknown };
    t.raw = key =>
      namespace === 'claims' && key === 'draftIntakeCopy'
        ? JSON.stringify(claimCopy)
        : JSON.stringify(
            key === 'secureSave'
              ? secureCopy
              : {
                  accountContext: 'accountContext',
                  invalid: 'invalid',
                  unsupported: 'unsupported',
                }
          );
    return t;
  },
}));

function lifecycle(state: DraftSaveState) {
  const noop = vi.fn();
  // prettier-ignore
  return { active: null, hasUnsavedChanges: false, identityKey: 0, intent: null, items: [],
    loadMore: noop, nextCursor: null, onVerified: noop, openManage: noop, openSave: noop,
    remove: noop, resume: noop, saveChanges: noop, startAnother: noop, state, verified: true };
}

function enter(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

describe('ClaimDraftIntake', () => {
  it('keeps manager-only closed until explicit Manage then Resume', async () => {
    a.list.mockResolvedValueOnce({
      items: [savedDraft],
      nextCursor: null,
      ok: true,
      expectedContext: { ownerUserId: 'owner-a', tenantId: 'tenant_ks' },
    });
    a.resume.mockResolvedValueOnce({
      draft: savedDraft,
      ok: true,
      expectedContext: { ownerUserId: 'owner-a', tenantId: 'tenant_ks' },
    });
    // prettier-ignore
    render(<ClaimDraftIntake freeStartMessages={{}} handoffContext={claimStart.handoffContext} initialCategory="property" locale="en" managerOnly neutralOtpHost={location.host} tenantId="tenant_ks" />);
    expect(screen.queryByTestId(/claim-(wizard-handoff|draft-main-panel)/)).toBeNull();
    expect(screen.queryByTestId('free-start-save-open')).not.toBeInTheDocument();
    expect(Object.values(a).every(action => action.mock.calls.length === 0)).toBe(true);
    fireEvent.click(await screen.findByTestId('free-start-manage-open'));
    fireEvent.click(await screen.findByRole('button', { name: 'Resume' }));
    expect(await screen.findByRole('button', { name: claimCopy.submitDisabled })).toBeDisabled();
    expect(screen.getByText('Saved facts.')).toBeVisible();
    expect(screen.queryByTestId('free-start-start-another')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: claimCopy.backToDetails }));
    enter('details.summary', 'Changed facts.');
    expect(await screen.findByTestId('free-start-save-changes')).toBeVisible();
    vi.clearAllMocks();
  });

  it('is explicit-save only, hides closed categories, and keeps submit inert', async () => {
    render(<ClaimDraftIntake freeStartMessages={{}} locale="en" tenantId="tenant_ks" />);
    expect(screen.getByRole('heading', { name: claimCopy.heading })).toBeVisible();
    expect(screen.getByText(claimCopy.truth)).toBeVisible();
    expect(screen.queryByTestId('claim-draft-category-injury')).not.toBeInTheDocument();
    expect(screen.queryByTestId('claim-draft-category-invalidity')).not.toBeInTheDocument();
    // No box in a box: the answers are panels themselves, the fields of the next step share one.
    const panel = () => screen.getByTestId('claim-draft-main-panel');
    expect(panel()).not.toHaveClass('border');
    fireEvent.click(screen.getByTestId('claim-draft-category-vehicle'));
    fireEvent.click(screen.getByRole('button', { name: 'Continue to details' }));
    expect(panel()).toHaveClass('border');
    enter('details.issueType', 'collision');
    enter('details.incidentDate', '2026-07-20');
    enter('details.counterparty', 'Operator');
    enter('details.desiredOutcome', 'repair');
    enter('details.summary', 'Prepared facts.');
    fireEvent.click(screen.getByRole('button', { name: 'details.continue' }));
    expect(await screen.findByTestId('claim-draft-account-context')).toBeVisible();
    const submit = screen.getByRole('button', { name: claimCopy.submitDisabled });
    expect(submit).toBeDisabled();
    expect(submit).toHaveAccessibleDescription(claimCopy.submitFirstSaveExplanation);
    expect(submit.closest('form')).toBeNull();
    for (const key of ['Enter', ' ']) fireEvent.keyDown(submit, { key });
    expect(Object.values(a).every(action => action.mock.calls.length === 0)).toBe(true);
  });

  it('forwards country only after keyboard confirmation', async () => {
    const user = userEvent.setup();
    a.list.mockResolvedValueOnce({
      items: [savedDraft],
      nextCursor: null,
      ok: true,
      expectedContext: { ownerUserId: 'owner-a', tenantId: 'tenant_ks' },
    });
    a.resume.mockResolvedValueOnce({
      draft: savedDraft,
      ok: true,
      expectedContext: { ownerUserId: 'owner-a', tenantId: 'tenant_ks' },
    });
    claim.submit.mockResolvedValue({ success: true, claimId: 'claim-1', claimNumber: 'CLM-1' });
    render(
      <ClaimDraftIntake
        freeStartMessages={{}}
        handoffContext={claimStart.handoffContext}
        initialCategory="vehicle"
        locale="en"
        neutralOtpHost={location.host}
        tenantId="tenant_ks"
      />
    );
    expect(screen.getByLabelText('details.issueType')).toBeVisible();
    const confirmation = screen.getByTestId('claim-wizard-country-confirmation');
    expect(confirmation).not.toBeChecked();
    await user.click(await screen.findByTestId('free-start-manage-open'));
    await user.click(await screen.findByRole('button', { name: 'Resume' }));
    expect(await screen.findByTestId('claim-draft-submit-disabled')).toBeDisabled();
    confirmation.focus();
    await user.keyboard('[Space]');
    expect(confirmation).toBeChecked();
    const submit = await screen.findByTestId('claim-draft-submit');
    await waitFor(() => expect(submit).toBeEnabled());
    await user.click(submit);
    // prettier-ignore
    await waitFor(() => expect(claim.submit).toHaveBeenCalledWith({ id: savedDraft.id, expectedVersion: 1, claimStart }));
    const success = await screen.findByTestId('claim-created-success');
    expect(success).toHaveAttribute('data-claim-number', 'CLM-1');
    // prettier-ignore
    a.update.mockImplementation(async (input: { expectedVersion: number; summary: string }) => ({ ok: true, draft: { ...savedDraft, summary: input.summary, version: input.expectedVersion + 1 } }));
    await user.click(screen.getByRole('button', { name: claimCopy.backToDetails }));
    for (const summary of ['Edited after Submit.', 'Edited again.']) {
      enter('details.summary', summary);
      await user.click(await screen.findByTestId('free-start-save-changes'));
      await waitFor(() => expect(a.update.mock.lastCall?.[0].summary).toBe(summary));
    }
    // prettier-ignore
    const edited = { category: 'vehicle', counterparty: 'Insurer', desiredOutcome: 'repair', id: savedDraft.id, incidentDate: '2026-07-01', issueType: 'collision', resumeStep: 'details', expectedContext: { ownerUserId: 'owner-a', tenantId: 'tenant_ks' } };
    // prettier-ignore
    expect(a.update.mock.calls).toEqual([[{ ...edited, expectedVersion: 1, summary: 'Edited after Submit.' }], [{ ...edited, expectedVersion: 2, summary: 'Edited again.' }]]);
    expect(claim.submit).toHaveBeenCalledOnce();
    expect(a.create.mock.calls.length + a.delete.mock.calls.length).toBe(0);
    a.update.mockReset();
  });

  it('gives one deliberate Submit priority over a held older manager discovery', async () => {
    vi.clearAllMocks();
    const user = userEvent.setup();
    const expectedContext = { ownerUserId: 'owner-a', tenantId: 'tenant_ks' };
    a.list.mockResolvedValue({ ok: true, items: [savedDraft], nextCursor: null, expectedContext });
    a.resume.mockResolvedValue({ ok: true, draft: savedDraft, expectedContext });
    claim.lookup.mockResolvedValue({ claim: null });
    claim.submit.mockResolvedValue({
      success: true,
      claimId: 'priority-case',
      claimNumber: 'CLM-PRIORITY',
    });
    render(
      <ClaimDraftIntake
        freeStartMessages={{}}
        initialCategory="vehicle"
        locale="en"
        neutralOtpHost={location.host}
        tenantId="tenant_ks"
      />
    );
    await user.click(await screen.findByTestId('free-start-manage-open'));
    await user.click(await screen.findByRole('button', { name: 'Resume' }));
    const submit = await screen.findByTestId('claim-draft-submit');
    await waitFor(() => expect(submit).toBeEnabled());
    let settle!: (value: unknown) => void;
    a.account.mockReturnValueOnce(
      new Promise(resolve => {
        settle = resolve;
      })
    );
    await user.click(within(screen.getByTestId('account-draft-status')).getByRole('button'));
    expect(screen.getByTestId(`free-start-resume-${savedDraft.id}`)).toBeDisabled();
    await user.click(submit);
    await waitFor(() =>
      expect(claim.submit).toHaveBeenCalledExactlyOnceWith({
        id: savedDraft.id,
        expectedVersion: 1,
      })
    );
    expect(await screen.findByTestId('claim-created-success')).toHaveAttribute(
      'data-claim-number',
      'CLM-PRIORITY'
    );
    await act(async () => {
      settle({ ok: true, emailVerified: true, expectedContext });
    });
    expect(a.list).toHaveBeenCalledOnce();
    expect(a.create).not.toHaveBeenCalled();
    expect(a.update).not.toHaveBeenCalled();
    expect(a.delete).not.toHaveBeenCalled();
    const review = screen.getByTestId('claim-draft-dormant-preview');
    expect(
      within(review)
        .getAllByRole('definition')
        .map(node => node.textContent)
    ).toEqual([
      'categories.vehicle.title',
      'issues.vehicle.collision',
      '2026-07-01',
      'Insurer',
      'outcomes.repair',
      'Saved facts.',
    ]);
    vi.clearAllMocks();
  });

  it.each(saveStates)('keeps the reused live save state perceivable: %s', async state => {
    render(
      <SecureSaveBand
        lifecycle={lifecycle(state) as never}
        locale="en"
        neutralOtpHost={globalThis.location.host}
      />
    );
    await waitFor(() =>
      expect(screen.getByTestId('free-start-save-status')).toHaveAttribute('data-state', state)
    );
  });

  it('keeps required truth keys present across EN, SQ, SR, and MK', () => {
    // prettier-ignore
    const copies = [en, sq, mk, sr].map(messages => JSON.parse(messages.claims.draftIntakeCopy) as Record<string, string>);
    for (const copy of copies) expect(Object.values(copy).every(value => value.trim())).toBe(true);
    // prettier-ignore
    expect(copies.map(copy => copy.submitFirstSaveExplanation)).toEqual(['Save this complete draft first. Submitting also requires active membership. Saving the draft does not submit the claim.', 'Ruajeni së pari këtë skicë të plotë. Dorëzimi kërkon gjithashtu anëtarësim aktiv. Ruajtja e skicës nuk e dorëzon kërkesën.', 'Прво зачувајте го овој целосен нацрт. За поднесување е потребно и активно членство. Зачувувањето на нацртот не го поднесува барањето.', 'Prvo sačuvajte ovaj potpuni nacrt. Za podnošenje je potrebno i aktivno članstvo. Čuvanje nacrta ne podnosi zahtev.']);
    // prettier-ignore
    expect([copies[0].heading, ...copies.flatMap(copy => [copy.submitDisabled, copy.submitExplanation, copy.submitIncompleteExplanation, copy.submitMembershipExplanation, copy.submitUnsavedExplanation])]).toEqual(['Prepare your claim draft', 'Submit claim — requirements not met', 'Submitting a claim requires active membership and a complete, saved draft with no unsaved changes. Saving the draft does not submit the claim.', 'Complete the required draft facts, then save the draft before submitting. Active membership is still required, and saving does not submit the claim.', 'To submit a claim, you need an active membership. You can keep managing this saved draft; saving it does not submit the claim.', 'Save your changes before submitting. Saving changes does not submit the claim.', 'Dorëzo kërkesën — kushtet nuk janë plotësuar', 'Për dorëzim duhen anëtarësim aktiv dhe një skicë e plotë e ruajtur, pa ndryshime të paruajtura. Ruajtja e skicës nuk e dorëzon kërkesën.', 'Plotësoni faktet e kërkuara të skicës, pastaj ruajeni skicën para dorëzimit. Anëtarësimi aktiv kërkohet ende dhe ruajtja nuk e dorëzon kërkesën.', 'Për ta dorëzuar kërkesën, ju duhet anëtarësim aktiv. Mund të vazhdoni ta menaxhoni këtë skicë të ruajtur; ruajtja e saj nuk e dorëzon kërkesën.', 'Ruajini ndryshimet para dorëzimit. Ruajtja e ndryshimeve nuk e dorëzon kërkesën.', 'Поднеси барање — условите не се исполнети', 'За поднесување се потребни активно членство и целосен зачуван нацрт без незачувани измени. Зачувувањето на нацртот не го поднесува барањето.', 'Пополнете ги потребните факти во нацртот, потоа зачувајте го нацртот пред поднесување. Сè уште е потребно активно членство, а зачувувањето не го поднесува барањето.', 'За да поднесете барање, ви треба активно членство. Може да продолжите да управувате со овој зачуван нацрт; неговото зачувување не го поднесува барањето.', 'Зачувајте ги измените пред поднесување. Зачувувањето на измените не го поднесува барањето.', 'Podnesi zahtev — uslovi nisu ispunjeni', 'Za podnošenje su potrebni aktivno članstvo i potpun sačuvan nacrt bez nesačuvanih izmena. Čuvanje nacrta ne podnosi zahtev.', 'Popunite obavezne činjenice u nacrtu, zatim sačuvajte nacrt pre podnošenja. Aktivno članstvo je i dalje potrebno, a čuvanje ne podnosi zahtev.', 'Da biste podneli zahtev, potrebno vam je aktivno članstvo. Možete nastaviti da upravljate ovim sačuvanim nacrtom; njegovo čuvanje ne podnosi zahtev.', 'Sačuvajte izmene pre podnošenja. Čuvanje izmena ne podnosi zahtev.']);
    // prettier-ignore
    expect([en.claims.wizard.submit_success, sq.claims.wizard.submit_success, mk.claims.wizard.submit_success, sr.claims.wizard.submit_success]).toEqual(['Case submitted. You can track it from the dashboard. Your saved draft stays separate; if you edit or delete the draft later, that does not change or delete this case.', 'Rasti u dërgua. Mund ta ndiqni nga paneli. Skica juaj e ruajtur mbetet e veçantë; nëse e ndryshoni ose e fshini skicën më vonë, kjo nuk e ndryshon dhe as nuk e fshin këtë rast.', 'Случајот е поднесен. Можете да го следите од контролната табла. Зачуваниот нацрт останува одделен; ако подоцна го измените или избришете нацртот, тоа не го менува ниту го брише овој случај.', 'Slučaj je podnet. Možete ga pratiti sa kontrolne table. Sačuvani nacrt ostaje odvojen; ako nacrt kasnije izmenite ili izbrišete, to ne menja niti briše ovaj slučaj.']);
    // prettier-ignore
    expect(copies.map(copy => copy.existingCaseSuccess)).toEqual(['There is already a submitted case for this saved draft. You can track it from the dashboard. If you edit or delete the saved draft later, that does not change or delete the case.', 'Për këtë skicë të ruajtur ekziston tashmë një rast i dërguar. Mund ta ndiqni nga paneli. Nëse e ndryshoni ose e fshini skicën e ruajtur më vonë, kjo nuk e ndryshon dhe as nuk e fshin rastin.', 'За овој зачуван нацрт веќе постои поднесен случај. Можете да го следите од контролната табла. Ако подоцна го измените или избришете зачуваниот нацрт, тоа не го менува ниту го брише случајот.', 'Za ovaj sačuvani nacrt već postoji podnet slučaj. Možete ga pratiti sa kontrolne table. Ako kasnije izmenite ili izbrišete sačuvani nacrt, to ne menja niti briše slučaj.']);
  });
});
