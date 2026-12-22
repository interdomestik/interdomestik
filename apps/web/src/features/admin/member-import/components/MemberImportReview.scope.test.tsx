import { screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  chooseReturn,
  confirm,
  copy,
  deferred,
  installScreenMocks,
  item,
  lists,
  lose,
  mocks,
  open,
  past,
  pending,
  ready,
  renew,
  resume,
  settle,
  shared,
  start,
} from './MemberImportReview.test-support';

// The faults of the second R-02. Every case was red on c8f7f4050.
installScreenMocks();

const announced = () => screen.getByRole('status');

describe('B2: a list that is still loading at a resume', () => {
  it('is not opened by its late answer once the delegation is gone', async () => {
    const user = await start();
    const late = deferred();
    mocks.review.mockReturnValueOnce(late.promise);
    await user.click(screen.getByTestId('import-review-open'));
    await resume(lists([]));
    await settle(late, pending());
    expect(screen.queryByTestId('import-review-detail')).not.toBeInTheDocument();
    expect(screen.queryByTestId('import-review-approve')).not.toBeInTheDocument();
    expect(announced()).toHaveTextContent(copy.note.listGone);
  });

  it('is read again when the fresh queue still holds it', async () => {
    const user = await start();
    mocks.review.mockReturnValueOnce(deferred().promise).mockResolvedValueOnce(pending());
    await user.click(screen.getByTestId('import-review-open'));
    await resume(lists());
    expect(await screen.findByTestId('import-review-detail')).toBeVisible();
    expect(mocks.review).toHaveBeenCalledTimes(2);
  });
});

describe('B5: an unresolved decision whose list moved to another page', () => {
  it('has its outcome checked first, and is neither renewed nor sent by itself', async () => {
    mocks.list.mockResolvedValue(lists([item('list-0')], [], { morePending: true }));
    const user = await start();
    mocks.list.mockResolvedValue(lists([item()]));
    await user.click(screen.getByRole('button', { name: shared.history.next }));
    await waitFor(() => expect(mocks.list).toHaveBeenCalledTimes(2));
    mocks.review.mockResolvedValueOnce(pending());
    await waitFor(() => expect(screen.getByTestId('import-review-open')).toBeEnabled());
    await user.click(screen.getByTestId('import-review-open'));
    await screen.findByTestId('import-review-detail');
    await chooseReturn(user);
    mocks.decide.mockRejectedValueOnce(new Error('connection lost'));
    mocks.outcome.mockResolvedValue({
      success: true,
      data: { viewer: 'viewer-1', status: 'unknown' },
    });
    await confirm(user);
    await screen.findByTestId('import-review-unknown');
    const reviews = mocks.review.mock.calls.length;
    // A peer decided an earlier list, so this one is on page one now.
    await resume(lists([item('list-9')]));
    await waitFor(() => expect(mocks.outcome).toHaveBeenCalledOnce());
    expect(await screen.findByTestId('import-review-stillUnknown')).toBeVisible();
    expect(mocks.review).toHaveBeenCalledTimes(reviews);
    expect(screen.queryByTestId('import-review-confirm-again')).not.toBeInTheDocument();
    expect(mocks.decide).toHaveBeenCalledOnce();
  });

  it('has its outcome checked also while its own page still lists it', async () => {
    const user = await lose();
    await renew(user);
    await screen.findByTestId('import-review-reconfirm');
    await resume(lists());
    await waitFor(() => expect(mocks.outcome).toHaveBeenCalledTimes(2));
    expect(await screen.findByTestId('import-review-stillUnknown')).toBeVisible();
    expect(screen.queryByTestId('import-review-confirm-again')).not.toBeInTheDocument();
  });
});

describe('expiry', () => {
  it('closes a dialog whose view expired while its preparation was interrupted', async () => {
    const user = await open(pending('ready', { expiresAt: Date.now() + 1500 }));
    await chooseReturn(user);
    mocks.review.mockReturnValueOnce(deferred().promise);
    await confirm(user);
    await waitFor(() => expect(screen.getByTestId('import-review-expired')).toBeInTheDocument(), {
      timeout: 3000,
    });
    await resume(lists());
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByTestId('import-review-expired')).toBeVisible();
    expect(announced()).toHaveTextContent(copy.expired.title);
  });

  it('announces that a renewed proof expired', async () => {
    const user = await lose();
    await renew(user, ready({ expiresAt: Date.now() + 300 }));
    await screen.findByTestId('import-review-reconfirm');
    expect(await screen.findByTestId('import-review-stillUnknown')).toBeVisible();
    expect(announced()).toHaveTextContent('has expired');
  });
});

it('says beside a returned list in the history that it stays closed', async () => {
  mocks.list.mockResolvedValue(lists([], [past('rejected'), past('approved', null, 'list-2')]));
  await start();
  const [returned, approved] = screen.getAllByTestId('import-review-history-row');
  expect(returned).toHaveTextContent(shared.rejectedHelp);
  expect(approved).not.toHaveTextContent(shared.rejectedHelp);
});
