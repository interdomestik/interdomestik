import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Flag } from 'lucide-react';
import { expect, it } from 'vitest';
import { ClaimSectionScope } from '@/features/member/claims/components/member-claim-section';
import { StaffClaimSection } from './staff-claim-section';

it('opens a linked row, retains its draft and reveals a new failure after closing', async () => {
  function workspace(failed = false) {
    return (
      <ClaimSectionScope>
        <a href="#claim-status">Update status</a>
        <StaffClaimSection icon={Flag} label="Status" childErrorLabel="Error">
          <label id="claim-status">
            Status note
            <textarea />
          </label>
          {failed && <p role="alert">Could not save the status</p>}
        </StaffClaimSection>
      </ClaimSectionScope>
    );
  }
  const { rerender } = render(workspace());
  const draft = screen.getByLabelText('Status note');
  const row = draft.closest('details')!;
  expect(row.open).toBe(false);
  fireEvent.click(screen.getByRole('link'));
  expect(row.open).toBe(true);
  fireEvent.change(draft, { target: { value: 'Unsaved note' } });
  row.open = false;
  rerender(workspace(true));
  await waitFor(() => expect(row.open).toBe(true));
  expect(row.querySelector('summary')).toHaveTextContent('Error');
  expect(draft).toHaveValue('Unsaved note');
});

it('carries a jump from a loading row to the streamed row without a history entry', async () => {
  function workspace(ready: boolean) {
    return (
      <ClaimSectionScope>
        <a href="#staff-claim-procedure" data-claim-row-jump>
          Open correspondence
        </a>
        <StaffClaimSection key={String(ready)} icon={Flag} label="Correspondence">
          <section id="staff-claim-procedure" data-claim-row-placeholder={ready ? undefined : ''}>
            {ready ? 'Register entries' : 'Loading register'}
          </section>
        </StaffClaimSection>
      </ClaimSectionScope>
    );
  }
  const { rerender } = render(workspace(false));
  const historySize = window.history.length;
  const url = window.location.href;
  expect(fireEvent.click(screen.getByRole('link'))).toBe(false);
  expect(screen.getByText('Loading register')).toBeVisible();
  rerender(workspace(true));
  await waitFor(() => expect(screen.getByText('Register entries')).toBeVisible());
  expect(window.history).toHaveLength(historySize);
  expect(window.location.href).toBe(url);
});
