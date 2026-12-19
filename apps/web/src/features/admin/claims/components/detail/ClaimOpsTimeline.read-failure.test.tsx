import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { ClaimOpsTimeline } from './ClaimOpsTimeline';

vi.mock('next-intl', () => ({
  useLocale: () => 'sq',
  useTranslations: () => (key: string) => key,
}));
vi.mock('next/navigation', () => ({
  usePathname: () => '/sq/admin/claims/claim-1',
  useSearchParams: () => new URLSearchParams(),
}));

describe('ClaimOpsTimeline: a failed read is not an empty history (1a w56)', () => {
  it('shows the read error and a retry link to this page', () => {
    render(
      <ClaimOpsTimeline
        entries={[]}
        title="Activity Timeline"
        emptyLabel="No activity recorded yet."
        readFailed={{ message: 'Timeline failed', retryLabel: 'Try again' }}
      />
    );

    expect(screen.getByRole('alert')).toHaveTextContent('Timeline failed');
    expect(screen.getByRole('link', { name: 'Try again' })).toHaveAttribute(
      'href',
      '/sq/admin/claims/claim-1'
    );
    expect(screen.queryByText('No activity recorded yet.')).toBeNull();
  });

  it('shows the empty history only for a successful empty read', () => {
    render(<ClaimOpsTimeline entries={[]} title="Activity Timeline" emptyLabel="No activity" />);

    expect(screen.getByText('No activity')).toBeTruthy();
    expect(screen.queryByTestId('claim-timeline-read-failed')).toBeNull();
  });
});
