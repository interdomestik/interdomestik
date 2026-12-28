import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  chooseReturn,
  confirm,
  copy,
  deferred,
  failure,
  installScreenMocks,
  item,
  lists,
  lose,
  mocks,
  open,
  ready,
  reason,
  recorded,
  renew,
  turnPage,
  settle,
  shared,
  unknown,
} from './MemberImportReview.test-support';

// The blockers of R-02 on f6fbebe22 that reach the review, through the real screen. Each was red
// there. B4 is a fault of the staff screen alone.
// (a) What stays after fresh lists is what those lists allow again.
// (b) A decision without a known outcome is owed a check until an outcome, a Leave or another
//     session.
installScreenMocks();

describe('R-02 round 4 on the review screen', () => {
  it('B1: shows no result that the fresh history does not show', async () => {
    const user = await open();
    await chooseReturn(user);
    // The delegation for that entity ended; another one is left, and its history is empty.
    mocks.list.mockResolvedValue(lists([], []));
    await confirm(user);
    const note = await screen.findByTestId('import-review-note-resultCleared');
    expect(note).toHaveTextContent(copy.note.resultCleared);
    expect(screen.queryByTestId('import-review-result-recorded')).not.toBeInTheDocument();
    const card = screen.getByTestId('import-review-queue');
    expect(card).not.toHaveTextContent(copy.result.recordedAs);
    expect(card).not.toHaveTextContent(reason);
  });

  it('B2: ends a renewed request when the first decision answers late', async () => {
    const user = await open();
    await chooseReturn(user);
    const first = deferred();
    mocks.decide.mockReturnValueOnce(first.promise);
    mocks.outcome.mockResolvedValue(unknown);
    await confirm(user);
    await turnPage();
    await screen.findByTestId('import-review-unknown');
    await renew(user);
    expect(await screen.findByTestId('import-review-reconfirm')).toHaveTextContent(reason);
    // The fresh lists no longer show the list: no list answer allows the renewed request again.
    mocks.list.mockResolvedValue(lists([], []));
    await settle(first, recorded());
    const card = await screen.findByTestId('import-review-stillUnknown');
    await waitFor(() => expect(card).toHaveTextContent(copy.note.renewalEnded));
    expect(card).not.toHaveTextContent(reason);
    expect(screen.queryByTestId('import-review-confirm-again')).not.toBeInTheDocument();
    expect(mocks.decide).toHaveBeenCalledOnce();
  });

  it('B3: keeps the duty to check while the delegation is gone, and after it is back', async () => {
    const user = await lose();
    await turnPage(lists([], [], { assigned: false }));
    expect(screen.queryByTestId('import-review-no-delegation')).not.toBeInTheDocument();
    expect(screen.getByTestId('import-review-unknown')).toHaveTextContent(copy.note.openDropped);
    await turnPage(lists([item()]));
    // The same person, with access again: still the same decision, and no list to open for another.
    const card = screen.getByTestId('import-review-unknown');
    expect(card).not.toHaveTextContent(copy.note.openDropped);
    expect(screen.queryByTestId('import-review-open')).not.toBeInTheDocument();
    expect(mocks.decide).toHaveBeenCalledOnce();
    await user.click(within(card).getByTestId('import-review-check-outcome'));
    await screen.findByTestId('import-review-stillUnknown');
    expect(mocks.outcome).toHaveBeenCalledOnce();
  });

  it('B3: says that the decision still waits while the lists are refused, and offers a retry', async () => {
    const user = await lose();
    await turnPage(failure('FORBIDDEN'));
    const refused = screen.getByTestId('import-review-refused');
    expect(refused).toHaveTextContent(copy.open.unknown.text);
    expect(screen.queryByTestId('import-review-check-outcome')).not.toBeInTheDocument();
    mocks.list.mockResolvedValue(lists([item()]));
    await user.click(within(refused).getByRole('button', { name: shared.retry }));
    expect(await screen.findByTestId('import-review-unknown')).toBeVisible();
    expect(mocks.decide).toHaveBeenCalledOnce();
  });

  // Round 5, the neighbour of B2 that R-02 found on 1cb07e5a8.
  it('B2: takes no renewal that answers after newer lists', async () => {
    const user = await open();
    await chooseReturn(user);
    const first = deferred();
    const renewal = deferred();
    mocks.decide.mockReturnValueOnce(first.promise);
    mocks.outcome.mockResolvedValue(unknown);
    await confirm(user);
    await turnPage();
    await user.click(await screen.findByTestId('import-review-check-outcome'));
    await screen.findByTestId('import-review-stillUnknown');
    mocks.review.mockReturnValueOnce(renewal.promise);
    await user.click(screen.getByTestId('import-review-renew'));
    // The first decision answers late, and the lists it starts show no delegation at all.
    mocks.list.mockResolvedValue(lists([], [], { assigned: false }));
    await settle(first, recorded());
    await waitFor(() => expect(mocks.list).toHaveBeenCalledTimes(3));
    await settle(renewal, ready({ proof: 'proof-2' }));
    const card = await screen.findByTestId('import-review-stillUnknown');
    expect(card).toHaveTextContent(copy.note.renewalEnded);
    expect(card).not.toHaveTextContent(reason);
    expect(screen.queryByTestId('import-review-reconfirm')).not.toBeInTheDocument();
    expect(screen.queryByTestId('import-review-confirm-again')).not.toBeInTheDocument();
    expect(mocks.decide).toHaveBeenCalledOnce();
  });
});
