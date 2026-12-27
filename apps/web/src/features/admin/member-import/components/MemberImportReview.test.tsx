import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import {
  copy,
  deferred,
  failure,
  installScreenMocks,
  item,
  lists,
  mocks,
  open,
  own,
  past,
  pending,
  reason,
  settle,
  shared,
  show,
  start,
} from './MemberImportReview.test-support';

installScreenMocks();

const status = () => screen.getByRole('status');

describe('the queue', () => {
  it('shows loading, then the waiting lists and an empty history', async () => {
    const answer = deferred();
    mocks.list.mockReturnValue(answer.promise);
    show();
    expect(screen.getByTestId('import-review-loading')).toHaveAttribute('aria-busy', 'true');
    await settle(answer, lists([item(), item('list-2', { label: { kind: 'direct' } })]));
    const cards = screen.getAllByTestId('import-review-queue-item');
    expect(cards).toHaveLength(2);
    expect(screen.getByText(copy.queue.waiting)).toBeVisible();
    expect(cards[0]).toHaveTextContent(shared.target.broker);
    expect(cards[0]).toHaveTextContent('Entity');
    // The target is in the name now, with the rows and the time (ReviewQueue.names.test.tsx).
    expect(within(cards[1]).getByRole('button')).toHaveAccessibleName(
      expect.stringMatching(
        new RegExp(
          `^${copy.queue.open} ·\\s*${shared.target.direct}\\s*${shared.history.rows}: 2 · `,
          'u'
        )
      )
    );
    expect(screen.getByTestId('import-review-history-empty')).toBeVisible();
    expect(mocks.list).toHaveBeenCalledWith({ pendingPage: 1, historyPage: 1 });
  });

  it('says that there is nothing to review, and no more than that', async () => {
    mocks.list.mockResolvedValue(lists([]));
    await start();
    expect(screen.getByTestId('import-review-queue-empty')).toHaveTextContent(copy.queue.empty);
  });

  it('names whom to ask without a delegation, and shows neither queue nor history', async () => {
    mocks.list.mockResolvedValue(lists([], [], { assigned: false }));
    await start();
    expect(screen.getByTestId('import-review-no-delegation')).toHaveTextContent(
      copy.noDelegationHelp
    );
    expect(screen.queryByTestId('import-review-queue')).not.toBeInTheDocument();
    expect(screen.queryByText(copy.history.title)).not.toBeInTheDocument();
  });

  it.each([
    ['an error', () => mocks.list.mockRejectedValueOnce(new Error('network')), 'error'],
    ['a refusal', () => mocks.list.mockResolvedValueOnce(failure('NOT_FOUND')), 'refused'],
    [
      'an answer without a viewer tag',
      () => mocks.list.mockResolvedValueOnce(lists([], [], { viewer: undefined })),
      'error',
    ],
  ])('reports %s and can retry', async (_name, arrange, state) => {
    arrange();
    const user = userEvent.setup();
    show();
    const card = await screen.findByTestId(`import-review-${state}`);
    await user.click(within(card).getByRole('button', { name: shared.retry }));
    expect(await screen.findByTestId('member-import-review')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: copy.queue.title })).toHaveFocus();
  });

  it('pages the queue and the history apart', async () => {
    const history = [past('approved', null, 'old')];
    mocks.list
      .mockResolvedValueOnce(lists([item()], history, { morePending: true, moreHistory: true }))
      .mockResolvedValueOnce(lists([item()], history, { morePending: true }))
      .mockResolvedValueOnce(
        lists([item('last-page', { entityName: 'Last page entity' })], history)
      );
    const user = await start();
    expect(screen.getByText(copy.queue.waitingOnPage)).toBeVisible();
    const next = (name: string) =>
      within(screen.getByRole('navigation', { name })).getByRole('button', {
        name: shared.history.next,
      });
    await user.click(next(copy.history.title));
    await waitFor(() =>
      expect(mocks.list).toHaveBeenLastCalledWith({ pendingPage: 1, historyPage: 2 })
    );
    await waitFor(() => expect(next(copy.queue.title)).toBeEnabled());
    await user.click(next(copy.queue.title));
    await waitFor(() =>
      expect(mocks.list).toHaveBeenLastCalledWith({ pendingPage: 2, historyPage: 2 })
    );
    expect(await screen.findByText(/Last page entity/u)).toBeVisible();
    expect(next(copy.queue.title)).toBeDisabled();
    expect(screen.getByText(copy.queue.waitingOnPage)).toBeVisible();
  });
});

describe('the detail', () => {
  it('opens one list with its evidence and the time left, in place of the queue', async () => {
    await open();
    expect(mocks.review).toHaveBeenCalledWith({
      mode: 'load',
      entity: 'entity-1',
      listId: 'list-1',
    });
    const card = screen.getByTestId('import-review-detail');
    expect(within(card).getByRole('heading', { level: 1 })).toHaveFocus();
    expect(screen.queryByTestId('import-review-queue')).not.toBeInTheDocument();
    expect(card).toHaveTextContent('25');
    const table = within(card).getByRole('table', { hidden: true });
    expect(table).toHaveTextContent(copy.evidence.receipt);
    expect(table).toHaveTextContent('11/30/2027');
    expect(table).toHaveTextContent(copy.evidence.other);
  });

  it('shows only fields it knows, whatever else an answer carries', async () => {
    const secret = { submitter: 'Vesa Morina', reference: 'REF-9', file: 'list.csv' };
    mocks.list.mockResolvedValue(
      lists([item('list-1', secret)], [{ ...past('approved', null, 'list-2'), ...secret }])
    );
    const nothing = () => {
      for (const value of Object.values(secret)) expect(document.body).not.toHaveTextContent(value);
    };
    const user = await start();
    // The queue itself, which the detail replaces, and the history below both.
    expect(screen.getByTestId('import-review-queue-item')).toBeVisible();
    expect(screen.getByTestId('import-review-history-row')).toBeVisible();
    nothing();
    mocks.review.mockResolvedValueOnce(
      pending('ready', { item: item('list-1', secret), ...secret })
    );
    await user.click(screen.getByTestId('import-review-open'));
    await screen.findByTestId('import-review-detail');
    nothing();
  });

  it.each([
    ['changed', copy.approval.changed],
    ['unavailable', copy.approval.unavailable],
  ])('explains %s evidence and still offers the return', async (approval, sentence) => {
    await open(pending(approval));
    expect(screen.getByTestId('import-review-detail')).toHaveTextContent(sentence);
    expect(screen.queryByTestId('import-review-approve')).not.toBeInTheDocument();
    expect(screen.getByTestId('import-review-return')).toBeEnabled();
  });

  it('closes a view that expires, says so and reads the list again on request', async () => {
    mocks.review.mockResolvedValueOnce(pending('ready', { expiresAt: Date.now() + 300 }));
    const user = await start();
    await user.click(screen.getByTestId('import-review-open'));
    await screen.findByTestId('import-review-expired');
    expect(status()).toHaveTextContent(copy.expired.title);
    mocks.review.mockResolvedValueOnce(pending());
    await user.click(screen.getByTestId('import-review-reload'));
    expect(await screen.findByTestId('import-review-detail')).toBeVisible();
  });

  it('returns to the queue without a decision', async () => {
    const user = await open();
    await user.click(screen.getByTestId('import-review-back'));
    expect(screen.getByRole('heading', { name: copy.queue.title })).toHaveFocus();
    expect(mocks.decide).not.toHaveBeenCalled();
  });

  it.each([
    ['NOT_FOUND', 'listGone'],
    ['INTERNAL_SERVER_ERROR', 'loadFailed'],
  ])('stays at the queue when opening answers %s', async (code, note) => {
    mocks.review.mockResolvedValueOnce(failure(code));
    const user = await start();
    await user.click(screen.getByTestId('import-review-open'));
    expect(await screen.findByTestId(`import-review-note-${note}`)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId('import-review-queue')).toBeVisible());
  });
});

describe('the history', () => {
  it('shows the reason only beside the receipt of its own decider', async () => {
    mocks.list.mockResolvedValue(
      lists([], [past('rejected', own), past('rejected', null, 'list-2')])
    );
    await start();
    const [mine, peer] = screen.getAllByTestId('import-review-history-row');
    expect(mine).toHaveTextContent(reason);
    expect(peer).toHaveTextContent(shared.status.rejected);
    expect(peer).not.toHaveTextContent(copy.ownReason);
  });

  it('keeps the recorded approval beside its later revocation', async () => {
    const receipt = { recorded: 'approved', reason: null };
    mocks.list.mockResolvedValue(lists([], [past('revoked', receipt)]));
    await start();
    const row = screen.getByTestId('import-review-history-row');
    expect(row).toHaveTextContent(shared.status.revoked);
    expect(row).toHaveTextContent(`${copy.result.recordedAs}: ${shared.status.approved}`);
  });
});
