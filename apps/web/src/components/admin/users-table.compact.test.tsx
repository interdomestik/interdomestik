import { formatPilotDate } from '@/lib/utils/date';
import { render, screen, within } from '@testing-library/react';
import { expect, it } from 'vitest';
import { mockAgents, mockUsers } from './__tests__/users-table-fixtures';
import { UsersTable } from './users-table';

it('keeps the name, role and assigned agent in the compact directory row', () => {
  render(
    <UsersTable users={[{ ...mockUsers[0], agentId: mockAgents[0].id }]} agents={mockAgents} />
  );
  const row = screen.getByRole('row', { name: /John Doe/ });
  const href = within(row)
    .getByRole('link', { name: /John Doe/ })
    .getAttribute('href');
  expect(new URL(href ?? '', 'https://test.local').pathname).toBe(
    `/admin/users/${mockUsers[0].id}`
  );
  expect(within(row).getByRole('combobox')).toHaveTextContent(mockAgents[0].name);
  expect(within(row).getByText('Member').closest('td')).not.toHaveAttribute('data-office-desktop');
  expect(within(row).getByText('john@example.com').parentElement).toHaveClass('hidden');
});

it('keeps directory email, member and account numbers, and join dates in the desktop table', () => {
  render(<UsersTable users={mockUsers} agents={mockAgents} />);
  for (const [user, identity] of [
    [mockUsers[0], 'MEM-2026-000001'],
    [mockUsers[1], 'user-2'],
  ] as const) {
    const row = screen.getByRole('row', { name: new RegExp(user.name) });
    const facts = within(row);
    expect(facts.getByText(user.email).parentElement).toHaveClass('hidden', 'min-[900px]:block');
    expect(facts.getByText(identity).closest('td')).toHaveAttribute('data-office-desktop');
    const joined = formatPilotDate(user.createdAt, 'sq', '');
    expect(facts.getByText(joined).closest('td')).toHaveAttribute('data-office-desktop');
  }
});

it('renders user names', () => {
  render(<UsersTable users={mockUsers} agents={mockAgents} />);

  expect(screen.getByText('John Doe')).toBeInTheDocument();
  expect(screen.getByText('Jane Agent')).toBeInTheDocument();
});

it('renders user emails', () => {
  render(<UsersTable users={mockUsers} agents={mockAgents} />);

  expect(screen.getByText('john@example.com')).toBeInTheDocument();
  expect(screen.getByText('jane@example.com')).toBeInTheDocument();
});

it('renders user roles', () => {
  render(<UsersTable users={mockUsers} agents={mockAgents} />);

  expect(screen.getByText('Member')).toBeInTheDocument();
  expect(screen.getByText('Agent')).toBeInTheDocument();
});

it('renders view profile buttons', () => {
  render(<UsersTable users={mockUsers} agents={mockAgents} />);

  expect(screen.getAllByRole('link', { name: /View Profile/ })).toHaveLength(2);
});
