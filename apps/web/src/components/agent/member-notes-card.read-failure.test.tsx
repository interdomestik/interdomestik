import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// The support module registers the module doubles (vi.mock), so it is imported before the card.
import { actions, note } from './member-notes-card.test-support';
import { MemberNotesCard } from './member-notes-card';

vi.mock('next/navigation', () => ({
  usePathname: () => '/sq/admin/users/m1',
  useSearchParams: () => new URLSearchParams('tab=notes'),
}));

beforeEach(() => {
  vi.resetAllMocks();
});

const readFailedBox = () => screen.queryByTestId('member-notes-read-failed');

describe('MemberNotesCard: a failed read is not "no notes" (1a w56)', () => {
  it.each(['INTERNAL_SERVER_ERROR', 'RATE_LIMITED'])(
    'shows the read error and a retry link to this page after a %s read',
    async code => {
      actions.getMemberNotes.mockResolvedValue({ success: false, code, error: 'x' });
      render(<MemberNotesCard memberId="m1" memberName="Member One" />);

      expect(await screen.findByRole('alert')).toHaveTextContent('readFailed');
      expect(screen.getByRole('link', { name: 'tryAgain' })).toHaveAttribute(
        'href',
        '/sq/admin/users/m1?tab=notes'
      );
      expect(screen.queryByText('noNotes')).toBeNull();
    }
  );

  it.each([
    ['FORBIDDEN', 'Access denied'],
    ['NOT_FOUND', undefined],
    ['UNAUTHORIZED', 'Unauthorized'],
    ['MISSING_TENANT', 'Missing tenant context'],
  ])('keeps a %s refusal the generic empty list, with no read error', async (code, error) => {
    actions.getMemberNotes.mockResolvedValue({ success: false, code, error });
    render(<MemberNotesCard memberId="m1" memberName="Member One" />);

    expect(await screen.findByText('noNotes')).toBeTruthy();
    expect(readFailedBox()).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('shows "no notes" for a successful empty read', async () => {
    actions.getMemberNotes.mockResolvedValue({ success: true, data: [] });
    render(<MemberNotesCard memberId="m1" memberName="Member One" />);

    expect(await screen.findByText('noNotes')).toBeTruthy();
    expect(readFailedBox()).toBeNull();
  });

  it('shows the server-side read failure without reading again', () => {
    render(
      <MemberNotesCard memberId="m1" memberName="Member One" initialNotes={[]} initialReadFailed />
    );

    expect(readFailedBox()).toBeTruthy();
    expect(screen.queryByText('noNotes')).toBeNull();
    expect(actions.getMemberNotes).not.toHaveBeenCalled();
  });

  it('turns a later failed refresh into the read error instead of an empty list', async () => {
    actions.getMemberNotes
      .mockResolvedValueOnce({ success: true, data: [note('n1', 'm1')] })
      .mockResolvedValueOnce({ success: false, code: 'INTERNAL_SERVER_ERROR', error: 'x' });
    actions.toggleNotePin.mockResolvedValue({ success: true, data: {} });
    render(<MemberNotesCard memberId="m1" memberName="Member One" />);
    await screen.findByTestId('note-n1');

    fireEvent.click(screen.getByText('pin n1'));
    await waitFor(() => expect(readFailedBox()).toBeTruthy());
    expect(screen.queryByTestId('note-n1')).toBeNull();
    expect(screen.queryByText('noNotes')).toBeNull();
  });

  it.each([
    ['an old failure', true, false, 'noNotes'],
    ['an old empty list', false, true, 'readFailed'],
  ])(
    'follows a newer server read of the same member instead of %s',
    (_label, before, after, shown) => {
      const view = render(
        <MemberNotesCard
          memberId="m1"
          memberName="Member One"
          initialNotes={[]}
          initialReadFailed={before}
        />
      );
      // A page refresh (e.g. after logging an activity) hands the mounted card a new read.
      view.rerender(
        <MemberNotesCard
          memberId="m1"
          memberName="Member One"
          initialNotes={[]}
          initialReadFailed={after}
        />
      );

      expect(screen.getByText(shown)).toBeTruthy();
      expect(screen.queryByText(shown === 'noNotes' ? 'readFailed' : 'noNotes')).toBeNull();
      expect(actions.getMemberNotes).not.toHaveBeenCalled();
    }
  );

  it('shows the rows of a newer successful server read', () => {
    const view = render(
      <MemberNotesCard memberId="m1" memberName="Member One" initialNotes={[]} initialReadFailed />
    );
    view.rerender(
      <MemberNotesCard memberId="m1" memberName="Member One" initialNotes={[note('n3', 'm1')]} />
    );

    expect(screen.getByTestId('note-n3')).toBeTruthy();
    expect(readFailedBox()).toBeNull();
  });
});
