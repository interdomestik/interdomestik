import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import {
  copy,
  installScreenMocks,
  item,
  lists,
  mocks,
  pending,
  Personal,
  resume,
} from './MemberImportReview.test-support';

// The refresh really replaces the screen here, so what a remount loses is lost here too.
installScreenMocks();

describe('another reviewer under the open screen', () => {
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
