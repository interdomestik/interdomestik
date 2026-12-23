import { MemberImportSession } from '@/components/membership/member-import-session';
import messages from '@/messages/en/sponsors.json';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { useEffect, useState } from 'react';
import { describe, expect, it } from 'vitest';
import { MemberImportReview } from './MemberImportReview';
import {
  copy,
  installScreenMocks,
  item,
  lists,
  mocks,
  pending,
  resume,
} from './MemberImportReview.test-support';

// The page keys the screen by the signed-in person, and its refresh gives another person a new one.
installScreenMocks();

function Page() {
  const [person, setPerson] = useState('reviewer-1');
  useEffect(() => {
    mocks.refreshShell.mockImplementation(() => setPerson('reviewer-2'));
  }, []);
  return (
    <NextIntlClientProvider locale="en" timeZone="Europe/Skopje" messages={messages}>
      <MemberImportSession>
        <MemberImportReview key={person} />
      </MemberImportSession>
    </NextIntlClientProvider>
  );
}

describe('another reviewer under the open screen', () => {
  it('is told that the session changed and sees nothing of the open list', async () => {
    const user = userEvent.setup();
    const named = item('list-1', { entityName: 'Entity of reviewer-1' });
    mocks.list.mockResolvedValueOnce(lists([named]));
    mocks.review.mockResolvedValueOnce(pending(undefined, { item: named }));
    render(<Page />);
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
