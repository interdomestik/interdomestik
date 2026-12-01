import { mockAgents, mockUsers } from './__tests__/users-table-fixtures';
import { updateUserAgent } from '@/actions/admin-users';
import { act, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { UsersTable } from './users-table';
import { UsersSections } from './users-sections';

const { renders } = vi.hoisted(() => ({
  renders: [] as Array<{ value: string; onValueChange: (value: string) => void }>,
}));

vi.mock('./users-assignment-select', async importOriginal => {
  const mod = await importOriginal<typeof import('./users-assignment-select')>();
  return {
    ...mod,
    UsersAssignmentSelect: (props: React.ComponentProps<typeof mod.UsersAssignmentSelect>) => {
      renders.push(props);
      return <mod.UsersAssignmentSelect {...props} />;
    },
  };
});

describe('UsersTable unavailable assignment choices', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    renders.length = 0;
  });

  it('rejects a late enabled callback before any writer or optimistic assignment change', async () => {
    const users = [{ ...mockUsers[0], agentId: 'agent-1' }];
    const view = render(<UsersTable users={users} agents={mockAgents} />);
    const lateCallback = renders.at(-1)!.onValueChange;
    expect(renders.at(-1)?.value).toBe('agent-1');
    view.rerender(<UsersTable users={users} agents={[]} assignmentChoicesAvailable={false} />);
    expect(screen.getByRole('combobox', { name: 'Assigned agent for John Doe' })).toBeDisabled();
    await act(async () => {
      lateCallback('agent-2');
      renders.at(-1)!.onValueChange('company-owned');
    });
    expect(updateUserAgent).not.toHaveBeenCalled();
    expect(renders.at(-1)?.value).toBe('agent-1');
    expect(screen.getByRole('link', { name: 'View Profile' })).toHaveAttribute(
      'href',
      expect.stringContaining('page=2')
    );
    expect(screen.getByRole('link', { name: '3 new message(s)' })).toHaveAttribute(
      'href',
      expect.stringContaining('claim-1')
    );
    view.rerender(<UsersTable users={users} agents={mockAgents} assignmentChoicesAvailable />);
    expect(
      screen.getByRole('combobox', { name: 'Assigned agent for John Doe' })
    ).not.toBeDisabled();
    expect(renders.at(-1)?.value).toBe('agent-1');
    vi.mocked(updateUserAgent).mockResolvedValueOnce({ success: true });
    await act(async () => {
      await renders.at(-1)!.onValueChange('agent-2');
    });
    expect(updateUserAgent).toHaveBeenCalledExactlyOnceWith('user-1', 'agent-2');
  });

  it('keeps successful empty choices available and guards agent member capability in both sections', () => {
    const view = render(<UsersTable users={[mockUsers[0]]} agents={[]} />);
    expect(
      screen.getByRole('combobox', { name: 'Assigned agent for John Doe' })
    ).not.toBeDisabled();
    view.rerender(
      <UsersSections users={[mockUsers[1]]} agents={[]} assignmentChoicesAvailable={false} />
    );
    for (const trigger of screen.getAllByRole('combobox', {
      name: 'Assigned agent for Jane Agent',
    }))
      expect(trigger).toBeDisabled();
  });
});
