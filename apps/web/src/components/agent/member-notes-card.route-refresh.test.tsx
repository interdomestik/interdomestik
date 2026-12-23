import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// The support module registers the module doubles (vi.mock), so it is imported before the card.
import { actions, note, toast } from './member-notes-card.test-support';
import { MemberNotesCard } from './member-notes-card';

const refresh = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));

function submitNote(open: string) {
  fireEvent.click(screen.getByText(open));
  fireEvent.change(screen.getByLabelText('content'), { target: { value: 'hello' } });
  fireEvent.click(screen.getByText('submit'));
}

const changes = [
  ['create', actions.createMemberNote, () => submitNote('addNote')],
  ['edit', actions.updateMemberNote, () => submitNote('edit n1')],
  ['delete', actions.deleteMemberNote, () => fireEvent.click(screen.getByText('delete n1'))],
  ['pin', actions.toggleNotePin, () => fireEvent.click(screen.getByText('pin n1'))],
] as const;

describe('MemberNotesCard: the route is read again after a saved change', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    actions.getMemberNotes.mockResolvedValue({ success: true, data: [note('n1', 'm1')] });
    render(<MemberNotesCard memberId="m1" memberName="Member" initialNotes={[note('n1', 'm1')]} />);
  });

  it.each(changes)('refreshes once after a saved %s', async (_name, action, change) => {
    action.mockResolvedValue({ success: true, data: { isPinned: true } });
    change();
    await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
  });

  it.each(changes)('does not refresh after a refused %s', async (_name, action, change) => {
    action.mockResolvedValue({ success: false, error: 'refused' });
    change();
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('refused'));
    await waitFor(() => expect(actions.getMemberNotes).toHaveBeenCalledOnce());
    expect(refresh).not.toHaveBeenCalled();
  });
});
