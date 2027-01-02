import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  chooseReturn,
  confirm,
  copy,
  decided,
  deferred,
  failure,
  installScreenMocks,
  item,
  lists,
  lose,
  mocks,
  open,
  own,
  past,
  pending,
  ready,
  reason,
  recorded,
  renew,
  turnPage,
  settle,
  shared,
  unknown,
} from './MemberImportReview.test-support';

installScreenMocks();

const original = {
  entity: 'entity-1',
  listId: 'list-1',
  choice: 'rejected',
  reason: 'duplicate',
  key: 'key-1',
  intent: 'intent-1',
};

it('keeps empty history pending until the recorded approval is listed', async () => {
  const user = await open();
  const answer = deferred();
  mocks.list.mockReturnValueOnce(answer.promise);
  mocks.decide.mockResolvedValueOnce(recorded('approved'));
  await user.click(screen.getByTestId('import-review-approve'));
  await confirm(user);
  expect(await screen.findByTestId('import-review-result-recorded')).toHaveAttribute(
    'data-tone',
    'success'
  );
  const history = screen.getByRole('region', { name: copy.history.title });
  expect(history).toHaveAttribute('aria-busy', 'true');
  expect(within(history).queryByText(copy.history.empty)).not.toBeInTheDocument();
  expect(within(history).getByText(copy.refreshing)).toBeVisible();
  await settle(answer, lists([], [past()]));
  expect(history).toHaveAttribute('aria-busy', 'false');
  expect(within(history).queryByText(copy.refreshing)).not.toBeInTheDocument();
  const row = within(history).getByTestId('import-review-history-row');
  expect(row).toHaveTextContent(shared.status.approved);
});

it('does not call the history empty when it could not be read after an approval', async () => {
  const user = await open();
  mocks.list.mockRejectedValueOnce(new Error('connection lost'));
  mocks.decide.mockResolvedValueOnce(recorded('approved'));
  await user.click(screen.getByTestId('import-review-approve'));
  await confirm(user);
  const retry = await screen.findByTestId('import-review-uncertain');
  expect(screen.getByTestId('import-review-result-recorded')).toBeVisible();
  const history = screen.getByRole('region', { name: copy.history.title });
  expect(within(history).queryByText(copy.history.empty)).not.toBeInTheDocument();
  expect(within(history).queryByText(copy.refreshing)).not.toBeInTheDocument();
  mocks.list.mockResolvedValueOnce(lists([], [past()]));
  await user.click(within(retry).getByRole('button'));
  expect(await within(history).findByTestId('import-review-history-row')).toHaveTextContent(
    shared.status.approved
  );
});

describe('a refused decision', () => {
  it.each([
    ['IMPORT_PROOF_STALE', 'refusedStale'],
    ['IMPORT_CONFLICT', 'refusedConflict'],
    ['SERVICE_UNAVAILABLE', 'refusedUnavailable'],
  ])('reads the list again after %s and says that nothing was recorded', async (code, note) => {
    const user = await open();
    await chooseReturn(user);
    mocks.decide.mockResolvedValueOnce(failure(code));
    mocks.review.mockResolvedValueOnce(ready()).mockResolvedValueOnce(pending('changed'));
    await confirm(user);
    const card = await screen.findByTestId('import-review-detail');
    expect(card).toHaveTextContent('Nothing was recorded');
    expect(within(card).getByTestId(`import-review-note-${note}`)).toBeVisible();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByTestId('import-review-approve')).not.toBeInTheDocument();
  });

  it('shows a list that was decided first, and does not say by whom', async () => {
    const user = await open();
    await chooseReturn(user);
    mocks.review.mockResolvedValueOnce(decided());
    // The result stays only while the fresh history shows it (B1 of R-02).
    mocks.list.mockResolvedValue(lists([], [past()]));
    await confirm(user);
    const card = await screen.findByTestId('import-review-result-decided');
    expect(card).toHaveTextContent(copy.result.decided);
    expect(card).not.toHaveTextContent(copy.result.recordedAs);
    expect(mocks.decide).not.toHaveBeenCalled();
  });
});

describe('an unconfirmed decision', () => {
  it('is never called "nothing recorded", and starts with its outcome', async () => {
    await lose();
    const card = screen.getByTestId('import-review-unknown');
    expect(card).toHaveTextContent(copy.open.unknown.text);
    expect(card).not.toHaveTextContent('Nothing was recorded');
    expect(within(card).getByRole('heading')).toHaveFocus();
    expect(screen.queryByTestId('import-review-renew')).not.toBeInTheDocument();
    expect(screen.queryByTestId('import-review-open')).not.toBeInTheDocument();
  });

  it('is not beside an empty history, which would say that nothing was decided', async () => {
    await lose();
    expect(screen.getByTestId('import-review-unknown')).toBeVisible();
    expect(screen.queryByTestId('import-review-history-empty')).not.toBeInTheDocument();
  });

  it('renews the original request and confirms exactly that again', async () => {
    const user = await lose();
    await renew(user);
    expect(mocks.outcome).toHaveBeenCalledWith(original);
    expect(mocks.review).toHaveBeenLastCalledWith({ mode: 'renew', ...original });
    const card = await screen.findByTestId('import-review-reconfirm');
    expect(card).toHaveTextContent(copy.reconfirm.text);
    expect(card).toHaveTextContent(reason);
    expect(mocks.decide).toHaveBeenCalledOnce();
    // The result stays only while the fresh history shows it (B1 of R-02).
    mocks.list.mockResolvedValue(lists([], [past('rejected', own)]));
    await user.dblClick(screen.getByTestId('import-review-confirm-again'));
    expect(mocks.decide).toHaveBeenCalledTimes(2);
    expect(mocks.decide).toHaveBeenLastCalledWith({
      ...original,
      proof: 'proof-2',
      confirmed: true,
    });
    expect(await screen.findByTestId('import-review-result-recorded')).toBeInTheDocument();
  });

  it('ends with the terminal state of the renewal, and shows the own receipt from the lists', async () => {
    const user = await open();
    await chooseReturn(user);
    // What the server answers at a list that is already decided.
    mocks.decide.mockResolvedValueOnce(failure('IMPORT_OUTCOME_UNKNOWN'));
    mocks.outcome.mockResolvedValue(unknown);
    await confirm(user);
    await screen.findByTestId('import-review-unknown');
    const answer = deferred();
    mocks.list.mockReturnValueOnce(answer.promise);
    await renew(user, decided(past('rejected')));
    const card = await screen.findByTestId('import-review-result-decided');
    expect(card).toHaveTextContent(copy.result.decided);
    expect(card).not.toHaveTextContent(copy.result.recordedAs);
    expect(document.body).not.toHaveTextContent(reason);
    await settle(answer, lists([], [past('rejected', own)]));
    expect(card).toHaveTextContent(reason);
    expect(mocks.decide).toHaveBeenCalledOnce();
  });

  it('is settled by the receipt that the outcome check finds', async () => {
    const user = await lose();
    mocks.outcome.mockResolvedValueOnce(recorded('rejected'));
    mocks.list.mockResolvedValue(lists([], [past('rejected', own)]));
    await user.click(screen.getByTestId('import-review-check-outcome'));
    expect(await screen.findByTestId('import-review-result-recorded')).toBeInTheDocument();
  });

  it('is left only after a second, explained step', async () => {
    const user = await lose();
    await user.click(screen.getByTestId('import-review-leave-open'));
    expect(screen.getByText(copy.open.leaveText)).toBeVisible();
    expect(screen.queryByTestId('import-review-queue')).not.toBeInTheDocument();
    await user.click(screen.getByTestId('import-review-leave'));
    expect(await screen.findByTestId('import-review-queue')).toBeInTheDocument();
    await waitFor(() => expect(mocks.list).toHaveBeenCalledTimes(2));
    // Leaving sends nothing: neither the decision again nor another request about it.
    expect(mocks.decide).toHaveBeenCalledOnce();
    expect(mocks.outcome).not.toHaveBeenCalled();
    expect(mocks.review).toHaveBeenCalledTimes(2);
  });
});

describe('a changed session', () => {
  it('drops the open decision and its late answer, and refreshes the shell', async () => {
    const user = await open();
    await chooseReturn(user);
    const late = deferred();
    mocks.decide.mockReturnValueOnce(late.promise);
    await confirm(user);
    await waitFor(() => expect(mocks.decide).toHaveBeenCalledOnce());
    mocks.list.mockResolvedValue(lists([], [], { viewer: 'viewer-2' }));
    await turnPage();
    await settle(late, recorded());
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(await screen.findByTestId('import-review-note-sessionChanged')).toBeVisible();
    expect(screen.getByRole('heading', { name: copy.queue.title })).toHaveFocus();
    expect(document.body).not.toHaveTextContent(reason);
    expect(mocks.refreshShell).toHaveBeenCalledOnce();
  });
});

describe('a lost scope', () => {
  async function record() {
    const user = await open();
    await chooseReturn(user);
    mocks.list.mockResolvedValue(lists([], [past('rejected', own)]));
    await confirm(user);
    const card = await screen.findByTestId('import-review-result-recorded');
    await waitFor(() => expect(card).toHaveTextContent(reason));
  }

  it.each([
    ['a replaced assignment', () => lists([], [past('rejected')])],
    ['an ended delegation', () => lists([], [], { assigned: false })],
    ['a refusal', () => failure('NOT_FOUND')],
  ])('leaves no reason and no receipt after %s', async (_name, answer) => {
    await record();
    await turnPage(answer());
    expect(screen.queryByTestId('import-review-result-recorded')).not.toBeInTheDocument();
    expect(document.body).not.toHaveTextContent(reason);
    expect(document.body).not.toHaveTextContent(copy.result.recordedAs);
  });

  it('clears a result at a return, also when it is on another page', async () => {
    await record();
    await turnPage(lists([item('list-2')], [], { moreHistory: true }));
    expect(screen.queryByTestId('import-review-result-recorded')).not.toBeInTheDocument();
    expect(document.body).not.toHaveTextContent(reason);
    expect(screen.getByTestId('import-review-queue')).toBeVisible();
    // A return sends no decision and no outcome check by itself.
    expect(mocks.outcome).not.toHaveBeenCalled();
    expect(mocks.decide).toHaveBeenCalledOnce();
  });
});
