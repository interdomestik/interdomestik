import { claimStatusCases, expectStatusPill } from '@/test/status-pill-cases';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { StatusBadge } from './status-badge';

describe('StatusBadge', () => {
  it.each([...claimStatusCases, ['unknown', 'neutral']] as const)(
    'renders %s with the %s colors and icon',
    (status, tone) => {
      render(<StatusBadge status={status} label="Case status" testId="case-status" />);
      const pill = screen.getByTestId('case-status');
      expect(pill).toHaveTextContent('Case status');
      expectStatusPill(pill, tone);
    }
  );
});
