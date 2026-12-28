import {
  admin,
  announceMarker,
  fetchViewer,
  guardedScreen,
  holdResponse,
  htmlResponse,
  marker,
  response,
} from '@/components/shell/account-tab-guard.test-support';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import {
  chooseReturn,
  confirm,
  copy,
  deferred,
  installScreenMocks,
  item,
  lists,
  mocks,
  past,
  pending,
  Personal,
  ready,
  recorded,
  resume,
  screenOf,
  settle,
  shared,
} from './MemberImportReview.test-support';

// The refresh really replaces the screen here, so what a remount loses is lost here too.
vi.mock('next-intl', importActual => importActual());
installScreenMocks();

it('recovers the review screen immediately after a focus check returns 503', async () => {
  marker(admin);
  render(guardedScreen(admin, screenOf()));
  await screen.findByTestId('import-review-queue');
  fetchViewer.mockResolvedValueOnce(htmlResponse('', 503));
  await act(() => Promise.resolve(fireEvent.focus(window)));
  const retry = await screen.findByRole('button', { name: shared.retry });
  expect(mocks.list).toHaveBeenCalledOnce();

  fetchViewer.mockResolvedValueOnce(response(admin));
  await userEvent.setup().click(retry);
  expect(await screen.findByTestId('import-review-queue')).toBeVisible();
  expect(fetchViewer).toHaveBeenCalledTimes(2);
  expect(mocks.list).toHaveBeenCalledTimes(2);
});

it('offers account retry inside a pending decision and waits for the server result', async () => {
  marker(admin);
  const decision = deferred();
  mocks.review.mockResolvedValueOnce(pending());
  mocks.decide.mockReturnValueOnce(decision.promise);
  render(guardedScreen(admin, screenOf()));
  const user = userEvent.setup();
  await user.click(await screen.findByTestId('import-review-open'));
  await chooseReturn(user);
  await confirm(user);
  expect(mocks.decide).toHaveBeenCalledOnce();

  const failCheck = holdResponse();
  await announceMarker();
  await failCheck(htmlResponse('', 503));
  const dialog = screen.getByRole('dialog');
  const retry = within(dialog).getByRole('button', { name: shared.retry });
  await settle(decision, recorded());
  expect(screen.queryByTestId('import-review-result-recorded')).not.toBeInTheDocument();

  mocks.list.mockResolvedValue(lists([], [past('rejected')]));
  fetchViewer.mockResolvedValueOnce(response(admin));
  await user.click(retry);
  expect(await screen.findByTestId('import-review-result-recorded')).toBeVisible();
  expect(dialog).not.toBeInTheDocument();
  expect(mocks.decide).toHaveBeenCalledOnce();
  expect(mocks.outcome).not.toHaveBeenCalled();
});

describe('another reviewer under the open screen', () => {
  it.each(['approve', 'return'] as const)(
    'drops a prepared %s that arrives while the account guard is checking',
    async choice => {
      const reviewer = { ...admin, role: 'tenant_admin' };
      marker(reviewer);
      const prepared = deferred();
      mocks.review.mockResolvedValueOnce(pending()).mockReturnValueOnce(prepared.promise);
      render(guardedScreen(reviewer, screenOf()));
      const user = userEvent.setup();
      await user.click(await screen.findByTestId('import-review-open'));
      if (choice === 'return') await chooseReturn(user);
      else await user.click(await screen.findByTestId('import-review-approve'));
      await confirm(user);
      expect(mocks.review).toHaveBeenCalledTimes(2);
      const finishCheck = holdResponse();
      await announceMarker();
      await settle(prepared, ready());
      expect(mocks.decide).not.toHaveBeenCalled();
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      const verified = choice === 'approve' ? reviewer : { ...reviewer, id: 'reviewer-peer' };
      await finishCheck(response(verified));
      expect(mocks.decide).not.toHaveBeenCalled();
    }
  );

  it('is told that the session changed and sees nothing of the open list', async () => {
    const user = userEvent.setup();
    const named = item('list-1', { entityName: 'Entity of reviewer-1' });
    mocks.list.mockResolvedValueOnce(lists([named]));
    mocks.review.mockResolvedValueOnce(pending(undefined, { item: named }));
    render(<Personal first="reviewer-1" next="reviewer-2" />);
    await user.click(await screen.findByTestId('import-review-open'));
    const before = await screen.findByTestId('import-review-detail');
    mocks.list.mockResolvedValue(lists([], [], { viewer: 'viewer-2' }));
    await resume();
    expect(await screen.findByTestId('import-review-note-sessionChanged')).toBeVisible();
    expect(mocks.refreshShell).toHaveBeenCalledOnce();
    expect(before).not.toBeInTheDocument();
    expect(document.body.innerHTML).not.toContain('reviewer-1');
    expect(screen.getByRole('heading', { name: copy.queue.title })).toHaveFocus();
    expect(screen.getByRole('status')).toHaveTextContent(copy.note.sessionChanged);
  });
});
