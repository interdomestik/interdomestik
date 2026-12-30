import { guardedScreen } from '@/components/membership/member-import-screen.test-support';
import { accountTabViewer } from '@/lib/account-tab-viewer.server';
import {
  admin,
  announceMarker,
  fetchViewer,
  holdResponse,
  htmlResponse,
  marker,
  response,
} from '@/components/shell/account-tab-guard.test-support';
import { render, screen } from '@testing-library/react';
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
  turnPage,
  screenOf,
  settle,
} from './MemberImportReview.test-support';

// The refresh really replaces the screen here, so what a remount loses is lost here too.
vi.mock('next-intl', importActual => importActual());
installScreenMocks();

it('retries opening a review after a 503 with the same control', async () => {
  marker(admin);
  render(guardedScreen(admin, screenOf()));
  const open = await screen.findByTestId('import-review-open');
  fetchViewer.mockResolvedValueOnce(htmlResponse('', 503));
  const user = userEvent.setup();
  await user.click(open);
  expect(await screen.findByTestId('import-review-account-notice')).toBeVisible();
  expect(mocks.list).toHaveBeenCalledOnce();
  expect(mocks.review).not.toHaveBeenCalled();

  mocks.review.mockResolvedValueOnce(pending());
  await user.click(open);
  expect(await screen.findByTestId('import-review-detail')).toBeVisible();
  expect(mocks.list).toHaveBeenCalledOnce();
  expect(mocks.review).toHaveBeenCalledOnce();
});

it('delivers a sent decision answer while the main guard recovers from a 503', async () => {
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
  mocks.list.mockResolvedValue(lists([], [past('rejected')]));
  await settle(decision, recorded());
  expect(await screen.findByTestId('import-review-result-recorded')).toBeVisible();
  expect(dialog).not.toBeInTheDocument();
  expect(mocks.decide).toHaveBeenCalledOnce();
  expect(mocks.outcome).not.toHaveBeenCalled();
});

describe('another reviewer under the open screen', () => {
  it.each(['approve', 'return'] as const)(
    'drops a prepared %s when its own account ask has no answer',
    async choice => {
      const reviewer = { ...admin, role: 'tenant_admin' };
      marker(reviewer);
      const prepared = deferred();
      mocks.review.mockResolvedValueOnce(pending()).mockReturnValueOnce(prepared.promise);
      fetchViewer.mockImplementation(() => Promise.resolve(response(reviewer)));
      render(guardedScreen(reviewer, screenOf(accountTabViewer(reviewer))));
      const user = userEvent.setup();
      await user.click(await screen.findByTestId('import-review-open'));
      if (choice === 'return') await chooseReturn(user);
      else await user.click(await screen.findByTestId('import-review-approve'));
      await confirm(user);
      expect(mocks.review).toHaveBeenCalledTimes(2);
      const finishCheck = holdResponse();
      await settle(prepared, ready());
      await finishCheck(htmlResponse('', 503));
      expect(mocks.decide).not.toHaveBeenCalled();
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(screen.getByRole('status')).toHaveTextContent(copy.note.notSent);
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
    await turnPage();
    expect(await screen.findByTestId('import-review-note-sessionChanged')).toBeVisible();
    expect(mocks.refreshShell).toHaveBeenCalledOnce();
    expect(before).not.toBeInTheDocument();
    expect(document.body.innerHTML).not.toContain('reviewer-1');
    expect(screen.getByRole('heading', { name: copy.queue.title })).toHaveFocus();
    expect(screen.getByRole('status')).toHaveTextContent(copy.note.sessionChanged);
  });
});
