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
