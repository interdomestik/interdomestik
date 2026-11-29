import { currentClaimStatusCases, expectStatusPill } from '@/test/status-pill-cases';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ClaimStatusBadge } from './ClaimStatusBadge';

describe('ClaimStatusBadge', () => {
  it.each(currentClaimStatusCases)('renders %s with the %s colors and icon', (status, tone) => {
    render(<ClaimStatusBadge status={status} />);
    const pill = screen.getByTestId('claim-status-badge');
    expect(pill).toHaveTextContent(status);
    expectStatusPill(pill, tone);
  });
});
