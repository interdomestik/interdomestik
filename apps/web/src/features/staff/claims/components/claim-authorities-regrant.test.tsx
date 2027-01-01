import { copy, set, show } from './claim-case-register.test-support';
import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ClaimAuthoritiesPanel } from './ClaimAuthoritiesPanel';
import { claimId, documents, recovery, representation } from './claim-case-register.test-fixture';

const revoked = { ...recovery, revokedAt: '2026-02-01T10:00:00.000Z', revokedByUserId: 'staff-a' };
const expiredOnly = { ...representation, expiresAt: '2026-01-03T00:00:00.000Z' };

function recordableKinds() {
  const select = screen.getByLabelText(copy.authorities.kind, { exact: true });
  return within(select)
    .getAllByRole('option')
    .map(option => option.getAttribute('value'));
}

describe('re-grant of a case authority', () => {
  it('offers a kind again after an explicit revocation and keeps the revoked row as history', () => {
    show(
      <ClaimAuthoritiesPanel
        claimId={claimId}
        canWrite
        authorities={[revoked]}
        documents={documents}
      />
    );
    expect(recordableKinds()).toContain('recovery_agreement');
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
    expect(screen.queryByText(copy.authorities.revoke)).toBeNull();
  });

  it('keeps an active or merely expired authority blocking a new grant until it is revoked', () => {
    show(
      <ClaimAuthoritiesPanel
        claimId={claimId}
        canWrite
        authorities={[recovery, expiredOnly]}
        documents={documents}
      />
    );
    expect(recordableKinds()).not.toContain('recovery_agreement');
    expect(recordableKinds()).not.toContain('power_of_attorney');
    set(copy.authorities.kind, 'signed_assignment');
    const picker = screen.getByRole('combobox', { name: copy.authorities.kind });
    expect(picker).toHaveAccessibleDescription(copy.authorities.kinds.signed_assignment);
    expect(
      screen.getByText(copy.authorities.kinds.signed_assignment, { selector: 'p' })
    ).toBeVisible();
    expect(screen.getAllByText(copy.authorities.revoke)).toHaveLength(2);
  });

  it('shows the revoked row and the replacement together', () => {
    const replacement = { ...recovery, id: 'basis-new', version: 'v2' };
    show(
      <ClaimAuthoritiesPanel
        claimId={claimId}
        canWrite
        authorities={[revoked, replacement]}
        documents={documents}
      />
    );
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    expect(recordableKinds()).not.toContain('recovery_agreement');
    expect(screen.getAllByText(copy.authorities.revoke)).toHaveLength(1);
  });
});
