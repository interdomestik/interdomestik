import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { SupportHandoffClaimLink } from './support-handoff-claim-link';

const claim = (status: string | null) => ({
  id: 'claim-1',
  claimNumber: 'CLM-XK-2026-000001',
  title: 'Claim title',
  status,
});

describe('SupportHandoffClaimLink', () => {
  it('links a submitted claim to its staff detail page', () => {
    render(
      <SupportHandoffClaimLink
        claim={claim('submitted')}
        locale="mk"
        fallbackLabel="Claim"
        noClaimLabel="None"
      />
    );
    const link = screen.getByTestId('staff-support-handoff-claim-link');
    expect(link).toHaveAttribute('href', '/mk/staff/claims/claim-1');
    expect(link).toHaveTextContent('CLM-XK-2026-000001');
  });

  it('keeps a member draft as a label without a link staff could not open', () => {
    render(
      <SupportHandoffClaimLink
        claim={claim('draft')}
        locale="mk"
        fallbackLabel="Claim"
        noClaimLabel="None"
      />
    );
    expect(screen.queryByTestId('staff-support-handoff-claim-link')).toBeNull();
    expect(screen.getByTestId('staff-support-handoff-claim-draft')).toHaveTextContent(
      'CLM-XK-2026-000001'
    );
  });

  it('says there is no claim when the handoff has none', () => {
    render(
      <SupportHandoffClaimLink claim={null} locale="mk" fallbackLabel="Claim" noClaimLabel="None" />
    );
    expect(screen.getByText('None')).toBeInTheDocument();
  });
});
