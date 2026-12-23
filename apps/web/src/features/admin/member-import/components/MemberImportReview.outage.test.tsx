import { cleanup, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  copy,
  installScreenMocks,
  lists,
  lose,
  mocks,
  own,
  past,
  reason,
  recorded,
  renew,
  start,
} from './MemberImportReview.test-support';

// A failed read of the route removes the whole screen. What it owed has to be there on the next one.
installScreenMocks();

const original = {
  entity: 'entity-1',
  listId: 'list-1',
  choice: 'rejected',
  reason: 'duplicate',
  key: 'key-1',
  intent: 'intent-1',
};
async function replaced() {
  cleanup();
  return start();
}

describe('an unconfirmed decision after the screen was lost', () => {
  it('that was recorded is found by a check, with no second decision', async () => {
    await lose();
    const user = await replaced();
    const card = await screen.findByTestId('import-review-unknown');
    expect(card).not.toHaveTextContent(reason);
    expect(screen.queryByTestId('import-review-queue')).not.toBeInTheDocument();
    mocks.outcome.mockResolvedValueOnce(recorded('rejected'));
    mocks.list.mockResolvedValue(lists([], [past('rejected', own)]));
    await user.click(screen.getByTestId('import-review-check-outcome'));
    expect(await screen.findByTestId('import-review-result-recorded')).toBeInTheDocument();
    expect(mocks.outcome).toHaveBeenCalledWith(original);
    expect(mocks.decide).toHaveBeenCalledOnce();
  });

  it('that was not recorded needs a check, a fresh proof and a new confirmation', async () => {
    await lose();
    const user = await replaced();
    await screen.findByTestId('import-review-unknown');
    expect(screen.queryByTestId('import-review-renew')).not.toBeInTheDocument();
    await renew(user);
    await screen.findByTestId('import-review-reconfirm');
    expect(mocks.review).toHaveBeenLastCalledWith({ mode: 'renew', ...original });
    expect(mocks.decide).toHaveBeenCalledOnce();
    await user.click(screen.getByTestId('import-review-confirm-again'));
    expect(mocks.decide).toHaveBeenLastCalledWith({
      ...original,
      proof: 'proof-2',
      confirmed: true,
    });
  });

  it('is forgotten for another session', async () => {
    await lose();
    mocks.list.mockResolvedValue(lists([], [], { viewer: 'viewer-2' }));
    await replaced();
    expect(await screen.findByTestId('import-review-note-sessionChanged')).toBeVisible();
    expect(screen.getByRole('status')).toHaveTextContent(copy.note.sessionChanged);
    expect(screen.queryByTestId('import-review-check-outcome')).not.toBeInTheDocument();
    expect(mocks.outcome).not.toHaveBeenCalled();
  });
});
