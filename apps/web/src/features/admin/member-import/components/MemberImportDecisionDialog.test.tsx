import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  chooseReturn,
  confirm,
  copy,
  deferred,
  installScreenMocks,
  lists,
  mocks,
  open,
  own,
  past,
  pending,
  ready,
  reason,
  recorded,
  turnPage,
  settle,
  shared,
} from './MemberImportReview.test-support';

installScreenMocks();

const target = { entity: 'entity-1', listId: 'list-1' };
const dialog = () => screen.queryByRole('dialog');

describe('the decision dialog', () => {
  it('approves once, and says that this activates and sends nothing', async () => {
    const user = await open();
    await user.click(screen.getByTestId('import-review-approve'));
    const box = screen.getByRole('dialog', { name: copy.dialog.approve });
    expect(box).toHaveAccessibleDescription(copy.dialog.approveText);
    expect(box).toHaveTextContent(shared.target.broker);
    // The dialog stands outside the page root, so it carries the theme itself.
    expect(box).toHaveAttribute('data-wp18-theme', 'review');
    expect(within(box).queryByRole('radio')).not.toBeInTheDocument();
    mocks.decide.mockResolvedValue(recorded('approved'));
    mocks.list.mockResolvedValue(lists([], [past('approved', { ...own, recorded: 'approved' })]));
    await confirm(user);
    const card = await screen.findByTestId('import-review-result-recorded');
    expect(mocks.review).toHaveBeenLastCalledWith({
      mode: 'prepare',
      ...target,
      choice: 'approved',
      view: 'view-1',
    });
    expect(mocks.decide).toHaveBeenCalledExactlyOnceWith({
      ...target,
      choice: 'approved',
      key: 'key-1',
      intent: 'intent-1',
      proof: 'proof-1',
      confirmed: true,
    });
    expect(card).toHaveTextContent(copy.result.noActivation);
    expect(within(card).getByRole('heading')).toHaveFocus();
    expect(dialog()).not.toBeInTheDocument();
  });

  it('needs a reason for a return and shows it to its decider only', async () => {
    const user = await open();
    await user.click(screen.getByTestId('import-review-return'));
    expect(screen.getByTestId('import-review-confirm')).toBeDisabled();
    const reasons = screen.getByRole('group', { name: copy.dialog.reason });
    expect(within(reasons).getAllByRole('radio')).toHaveLength(3);
    for (const radio of within(reasons).getAllByRole('radio')) expect(radio).not.toBeChecked();
    await user.click(screen.getByRole('radio', { name: reason }));
    mocks.list.mockResolvedValue(lists([], [past('rejected', own)]));
    await confirm(user);
    const card = await screen.findByTestId('import-review-result-recorded');
    await waitFor(() => expect(card).toHaveTextContent(reason));
    expect(card).toHaveTextContent(shared.rejectedHelp);
    expect(mocks.decide.mock.calls[0][0]).toMatchObject({
      choice: 'rejected',
      reason: 'duplicate',
    });
  });

  it('starts at Cancel and returns the focus to its opener after Escape or Cancel', async () => {
    const user = await open();
    const opener = screen.getByTestId('import-review-return');
    for (const close of [
      () => user.keyboard('{Escape}'),
      () => user.click(screen.getByTestId('import-review-cancel')),
      () => user.click(screen.getByRole('button', { name: copy.dialog.close })),
    ]) {
      await user.click(opener);
      expect(screen.getByTestId('import-review-cancel')).toHaveFocus();
      await close();
      expect(dialog()).not.toBeInTheDocument();
      expect(opener).toHaveFocus();
    }
    expect(mocks.review).toHaveBeenCalledOnce();
  });

  it('sends one request for a double click and cannot be closed while it waits', async () => {
    const user = await open();
    await chooseReturn(user);
    const prepared = deferred();
    const answer = deferred();
    mocks.review.mockReturnValueOnce(prepared.promise);
    mocks.decide.mockReturnValue(answer.promise);
    const button = screen.getByTestId('import-review-confirm');
    fireEvent.click(button);
    fireEvent.click(button);
    await user.keyboard('{Escape}');
    expect(dialog()).toBeInTheDocument();
    expect(screen.getByRole('status', { hidden: true })).toHaveTextContent(copy.dialog.sending);
    await settle(prepared, ready());
    fireEvent.click(screen.getByTestId('import-review-confirm'));
    await user.keyboard('{Escape}');
    expect(dialog()).toBeInTheDocument();
    // The result stays only while the fresh history shows it (B1 of R-02).
    mocks.list.mockResolvedValue(lists([], [past('rejected', own)]));
    await settle(answer, recorded());
    expect(await screen.findByTestId('import-review-result-recorded')).toBeInTheDocument();
    expect(mocks.review).toHaveBeenCalledTimes(2);
    expect(mocks.decide).toHaveBeenCalledOnce();
  });

  it('goes with its choice on a page change, and the evidence is read again', async () => {
    const user = await open();
    await chooseReturn(user);
    const answer = deferred();
    mocks.list.mockReturnValueOnce(answer.promise);
    const page = turnPage();
    await waitFor(() => expect(dialog()).not.toBeInTheDocument());
    expect(dialog()).not.toBeInTheDocument();
    expect(screen.queryByTestId('import-review-detail')).not.toBeInTheDocument();
    mocks.review.mockResolvedValueOnce(pending('ready', { view: 'view-2' }));
    await settle(answer, lists());
    await page;
    const card = await screen.findByTestId('import-review-detail');
    expect(dialog()).not.toBeInTheDocument();
    expect(within(card).getByRole('heading', { level: 1 })).toHaveFocus();
    await user.click(screen.getByTestId('import-review-return'));
    for (const radio of screen.getAllByRole('radio')) expect(radio).not.toBeChecked();
    await user.click(screen.getByRole('radio', { name: reason }));
    await confirm(user);
    expect(mocks.review).toHaveBeenLastCalledWith(
      expect.objectContaining({ mode: 'prepare', view: 'view-2' })
    );
  });

  it('gives way to the retry when the lists cannot be read', async () => {
    const user = await open();
    await chooseReturn(user);
    mocks.list.mockRejectedValueOnce(new Error('offline'));
    await turnPage();
    const retry = await screen.findByRole('button', { name: shared.retry });
    expect(dialog()).not.toBeInTheDocument();
    mocks.list.mockRejectedValueOnce(new Error('offline'));
    await user.click(retry);
    await waitFor(() => expect(screen.getByRole('button', { name: shared.retry })).toHaveFocus());
    mocks.review.mockResolvedValueOnce(pending());
    await user.click(screen.getByRole('button', { name: shared.retry }));
    expect(await screen.findByTestId('import-review-detail')).toBeVisible();
    expect(dialog()).not.toBeInTheDocument();
  });

  it('closes when a peer decides, and moves the lost focus to the result', async () => {
    const user = await open();
    await chooseReturn(user);
    await turnPage(lists([], [past('approved')]));
    expect(dialog()).not.toBeInTheDocument();
    const card = screen.getByTestId('import-review-result-decided');
    expect(within(card).getByRole('heading')).toHaveFocus();
    expect(card).toHaveTextContent(shared.status.approved);
    expect(document.body).not.toHaveTextContent(reason);
    expect(mocks.decide).not.toHaveBeenCalled();
  });
});
