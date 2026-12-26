import Link from 'next/link';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { CaseListState, CaseListWaiting } from './case-list-state';

describe('case list states', () => {
  it('announces waiting and hides the busy placeholders from assistive technology', () => {
    const { container } = render(<CaseListWaiting label="Loading cases" />);
    const status = screen.getByRole('status');
    expect(status).toHaveTextContent('Loading cases');
    expect(status.closest('[aria-busy="true"]')).toBeNull();
    expect(container.querySelector('[aria-busy="true"]')).toHaveAttribute('aria-hidden', 'true');
  });

  it('shows the empty explanation and its optional way to clear filters', () => {
    render(
      <CaseListState
        kind="empty"
        title="No matches"
        description="Try clearing filters."
        action={
          <Link href="/admin/claims" prefetch={false}>
            Clear filters
          </Link>
        }
      />
    );
    expect(screen.getByRole('heading', { name: 'No matches' })).toBeVisible();
    expect(screen.getByText('Try clearing filters.')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Clear filters' })).toHaveAttribute(
      'href',
      '/admin/claims'
    );
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('announces failure and exposes the supplied retry', () => {
    const retry = vi.fn();
    render(
      <CaseListState
        kind="failed"
        title="Could not read cases"
        action={
          <button type="button" onClick={retry}>
            Retry
          </button>
        }
      />
    );
    expect(screen.getByRole('alert')).toHaveTextContent('Could not read cases');
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(retry).toHaveBeenCalledOnce();
  });
});
