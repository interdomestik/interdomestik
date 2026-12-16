import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  actionMocks,
  assignmentOptions,
  pendingRecoveryDecision,
  pendingAcceptedRecoveryPrerequisites,
  renderPanel,
  savedAgreement,
} from './claim-action-panel.test-support';
import { ClaimActionPanel } from './claim-action-panel';

describe('ClaimActionPanel assigned controls', () => {
  it.each([
    ['sq', 'Zgjidh përgjegjësin'],
    ['mk', 'Изберете одговорно лице'],
  ])('shows the full %s prompt outside the closed select before assignment', (locale, prompt) => {
    actionMocks.locale = locale;
    renderPanel({ density: 'compact' });
    const select = screen.getByTestId('staff-assignment-select');
    expect(select).toHaveValue('');
    expect(select).toHaveAccessibleDescription(prompt);
    expect(screen.getByText(prompt, { selector: 'p' })).toBeVisible();
    expect(within(select).getByRole('option', { name: '—' })).toBeDisabled();
    expect(screen.getByTestId('staff-assign-claim-button')).toBeDisabled();
    fireEvent.change(select, { target: { value: 'staff-other' } });
    expect(select).not.toHaveAttribute('aria-describedby');
    expect(screen.queryByText(prompt)).not.toBeInTheDocument();
  });

  it('submits a selected staff assignment manually', async () => {
    render(
      <ClaimActionPanel
        acceptedRecoveryPrerequisites={pendingAcceptedRecoveryPrerequisites}
        assigneeId={null}
        assignmentOptions={assignmentOptions}
        claimId="claim-1"
        commercialAgreement={null}
        currentStatus="submitted"
        recoveryDecision={pendingRecoveryDecision}
        staffId="staff-me"
        successFeeCollection={null}
      />
    );

    fireEvent.change(screen.getByTestId('staff-assignment-select'), {
      target: { value: 'staff-other' },
    });
    const selected = assignmentOptions.find(option => option.id === 'staff-other');
    expect(screen.getByTestId('staff-assignment-selection')).toHaveTextContent(selected!.label);
    expect(actionMocks.assignClaim).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Save Assignment' }));

    await waitFor(() => {
      expect(actionMocks.assignClaim).toHaveBeenCalledWith('claim-1', 'staff-other');
    });
  });

  it('renders the no-fee evidence section right after the success-fee section', () => {
    renderPanel({ assigneeId: 'staff-me' });

    const panel = screen.getByTestId('staff-claim-action-panel');
    const feeSummary = within(panel).getByTestId('staff-success-fee-collection-summary');
    const noFeeSection = within(panel).getByTestId('staff-no-fee-evidence-section');
    expect(
      feeSummary.compareDocumentPosition(noFeeSection) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(
      within(noFeeSection).getByRole('button', { name: 'Save No-Fee Evidence' })
    ).toBeDisabled();
    expect(actionMocks.saveNoFeeEvidence).not.toHaveBeenCalled();
  });

  it('locks no-fee recording for staff who are not the assignee', () => {
    renderPanel({ assigneeId: 'staff-other' });

    const noFeeSection = screen.getByTestId('staff-no-fee-evidence-section');
    expect(within(noFeeSection).getByTestId('staff-no-fee-evidence-locked')).toBeInTheDocument();
    expect(
      within(noFeeSection).queryByRole('button', { name: 'Save No-Fee Evidence' })
    ).not.toBeInTheDocument();
  });

  it('disables case-changing and assignment controls for staff who are not the assignee', () => {
    renderPanel({ assigneeId: 'staff-other', commercialAgreement: savedAgreement });

    expect(screen.getByTestId('staff-assignee-only-notice')).toHaveTextContent(
      'Only the staff member assigned to this case can change it.'
    );
    expect(screen.getByTestId('staff-assignee-case-actions')).toBeDisabled();
    expect(screen.getByTestId('staff-status-update-actions')).toBeDisabled();
    for (const name of [
      'Accept Recovery Matter',
      'Save Escalation Agreement',
      'Save Success-Fee Collection',
      'Update Claim',
    ]) {
      expect(screen.getByRole('button', { name })).toBeDisabled();
    }
    expect(screen.getByTestId('staff-success-fee-collection-summary')).toBeInTheDocument();
    expect(screen.getByTestId('staff-assignment-select')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Save Assignment' })).toBeDisabled();
  });

  it.each(['staff-me', null])('keeps assignment controls enabled when the assignee is %s', id => {
    renderPanel({ assigneeId: id });
    expect(screen.getByTestId('staff-assignment-select')).toBeEnabled();
  });

  it('lets staff take over an unassigned case only through a status change', () => {
    renderPanel({ assigneeId: null });

    expect(screen.getByTestId('staff-assignee-only-notice')).toBeInTheDocument();
    expect(screen.getByTestId('staff-assignee-case-actions')).toBeDisabled();
    expect(screen.getByTestId('staff-status-update-actions')).toBeEnabled();
  });

  it('identifies the status note as public before staff type a note', () => {
    renderPanel({ assigneeId: 'staff-me' });
    const note = screen.getByRole('textbox', { name: /Status Note.*Visible to member/ });
    expect(screen.getByTestId('staff-status-note-audience')).toBeVisible();
    expect(note).toHaveAttribute('id', 'claim-status-note');
    expect(note).toHaveValue('');
  });

  it('enables case-changing controls for the assignee', () => {
    renderPanel({ assigneeId: 'staff-me' });

    expect(screen.queryByTestId('staff-assignee-only-notice')).not.toBeInTheDocument();
    expect(screen.getByTestId('staff-assignee-case-actions')).toBeEnabled();
    expect(screen.getByTestId('staff-status-update-actions')).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Accept Recovery Matter' })).toBeEnabled();
  });

  it('keeps manual assignment save disabled when selection matches the current assignee', () => {
    render(
      <ClaimActionPanel
        acceptedRecoveryPrerequisites={pendingAcceptedRecoveryPrerequisites}
        assigneeId="staff-other"
        assignmentOptions={assignmentOptions}
        claimId="claim-1"
        commercialAgreement={null}
        currentStatus="submitted"
        recoveryDecision={pendingRecoveryDecision}
        staffId="staff-me"
        successFeeCollection={null}
      />
    );

    expect(screen.getByTestId('staff-assignment-select')).toHaveValue('staff-other');
    expect(screen.getByRole('button', { name: 'Save Assignment' })).toBeDisabled();
  });

  it('preserves an out-of-scope current assignee until staff pick a new in-scope option', () => {
    render(
      <ClaimActionPanel
        acceptedRecoveryPrerequisites={pendingAcceptedRecoveryPrerequisites}
        assigneeId="staff-out"
        assignmentOptions={assignmentOptions}
        claimId="claim-1"
        commercialAgreement={null}
        currentAssigneeLabel="Outside Staff"
        currentStatus="submitted"
        recoveryDecision={pendingRecoveryDecision}
        staffId="staff-out"
        successFeeCollection={null}
      />
    );

    expect(screen.getByTestId('staff-assignment-select')).toHaveValue('staff-out');
    expect(screen.getByRole('option', { name: 'Outside Staff (out of scope)' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Save Assignment' })).toBeDisabled();

    fireEvent.change(screen.getByTestId('staff-assignment-select'), {
      target: { value: 'staff-other' },
    });

    expect(screen.getByRole('button', { name: 'Save Assignment' })).toBeEnabled();
  });
});
