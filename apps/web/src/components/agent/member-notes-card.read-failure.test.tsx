import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// The support module registers the module doubles (vi.mock), so it is imported before the card.
import { actions, note } from './member-notes-card.test-support';
import { MemberNotesCard } from './member-notes-card';

vi.mock('next/navigation', () => ({
  usePathname: () => '/sq/admin/users/m1',
  useRouter: () => ({ refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams('tab=notes'),
}));

beforeEach(() => {
  vi.resetAllMocks();
});

const failure = (code: string) => ({ success: false, code, error: 'x' });
const alertBox = () => screen.queryByTestId('member-notes-read-failed');
const card = (initialNotes?: ReturnType<typeof note>[]) => (
  <MemberNotesCard memberId="m1" memberName="Member One" initialNotes={initialNotes} />
);

describe('MemberNotesCard: a failed read is not "no notes" (1a w56)', () => {
  it.each(['INTERNAL_SERVER_ERROR', 'RATE_LIMITED'])(
    'shows the read error and a retry link to this page after a %s read',
    async code => {
      actions.getMemberNotes.mockResolvedValue(failure(code));
      render(card());

      expect(await screen.findByRole('alert')).toHaveTextContent('readFailed');
      expect(screen.getByRole('link', { name: 'tryAgain' })).toHaveAttribute(
        'href',
        '/sq/admin/users/m1?tab=notes'
      );
      expect(screen.queryByText('noNotes')).toBeNull();
    }
  );

  it.each(['FORBIDDEN', 'NOT_FOUND', 'UNAUTHORIZED', 'MISSING_TENANT'])(
    'keeps a %s refusal the generic empty list, with no read error',
    async code => {
      actions.getMemberNotes.mockResolvedValue(failure(code));
      render(card());

      expect(await screen.findByText('noNotes')).toBeTruthy();
      expect(alertBox()).toBeNull();
      expect(screen.queryAllByRole('alert')).toHaveLength(0);
    }
  );

  it('shows "no notes" for a successful empty read', async () => {
    actions.getMemberNotes.mockResolvedValue({ success: true, data: [] });
    render(card());

    expect(await screen.findByText('noNotes')).toBeTruthy();
    expect(alertBox()).toBeNull();
  });
});

describe('MemberNotesCard when the client read rejects (1a w56)', () => {
  it('shows the read error and retry, not Loading, after a server failure then a rejected read', async () => {
    actions.getMemberNotes.mockRejectedValue(new Error('network'));
    render(card());

    expect(await screen.findByRole('alert')).toHaveTextContent('readFailed');
    expect(screen.getByRole('link', { name: 'tryAgain' })).toBeTruthy();
    expect(screen.queryByText('loading')).toBeNull();
  });
});

describe('MemberNotesCard after a server refresh (activity logged)', () => {
  it('reads again and clears an old failure when the refreshed server read succeeds', async () => {
    actions.getMemberNotes
      .mockResolvedValueOnce(failure('INTERNAL_SERVER_ERROR'))
      .mockResolvedValueOnce({ success: true, data: [] });
    const view = render(card());
    await screen.findByRole('alert');

    view.rerender(card([]));

    expect(await screen.findByText('noNotes')).toBeTruthy();
    expect(alertBox()).toBeNull();
    expect(actions.getMemberNotes).toHaveBeenCalledTimes(2);
  });

  it('reads again and shows the failure when the refreshed server read failed', async () => {
    actions.getMemberNotes.mockResolvedValueOnce(failure('INTERNAL_SERVER_ERROR'));
    const view = render(card([note('n1', 'm1')]));
    expect(screen.getByTestId('note-n1')).toBeTruthy();

    // The failed server read hands no list (office-member-history), so the card reads itself.
    view.rerender(card());

    expect(await screen.findByRole('alert')).toHaveTextContent('readFailed');
    expect(screen.queryByTestId('note-n1')).toBeNull();
    expect(screen.queryByText('noNotes')).toBeNull();
  });

  it('never brings back a note deleted after a slower refresh read it', async () => {
    actions.deleteMemberNote.mockResolvedValue({ success: true });
    const view = render(card([note('n1', 'm1'), note('n2', 'm1')]));
    fireEvent.click(screen.getByText('delete n1'));
    await waitFor(() => expect(screen.queryByTestId('note-n1')).toBeNull());

    view.rerender(card([note('n1', 'm1'), note('n2', 'm1')]));

    expect(screen.queryByTestId('note-n1')).toBeNull();
    expect(screen.getByTestId('note-n2')).toBeTruthy();
    expect(actions.getMemberNotes).not.toHaveBeenCalled();
  });

  it('keeps the open editor on a note that is still listed when a refresh arrives', () => {
    const view = render(card([note('n1', 'm1')]));
    fireEvent.click(screen.getByText('edit n1'));
    expect(screen.getByTestId('editor')).toBeTruthy();

    view.rerender(card([]));

    expect(screen.getByTestId('note-n1')).toBeTruthy();
    expect(screen.getByTestId('editor')).toBeTruthy();
    expect(actions.getMemberNotes).not.toHaveBeenCalled();
  });
});
