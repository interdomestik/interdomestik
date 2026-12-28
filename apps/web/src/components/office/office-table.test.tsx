import Link from 'next/link';
import { render, screen, within } from '@testing-library/react';
import { expect, it } from 'vitest';

import { OfficeTable } from './office-table';

it('gives every cell the name of its column and keeps all actions of a row', () => {
  render(
    <OfficeTable
      caption="Members"
      columns={[
        { key: 'user', label: 'User' },
        { key: 'agent', label: 'Assigned agent' },
      ]}
      rows={[
        {
          key: 'one',
          cells: {
            user: (
              <Link href="/admin/users/one" prefetch={false}>
                Demo Member
              </Link>
            ),
            agent: <button type="button">Agent A</button>,
          },
        },
      ]}
      rowTestId="person"
      cellTestIds={{ agent: 'agent' }}
    />
  );
  const table = screen.getByRole('table', { name: 'Members' });
  expect(
    within(table)
      .getAllByRole('columnheader')
      .map(cell => cell.textContent)
  ).toEqual(['User', 'Assigned agent']);
  const row = within(screen.getByTestId('person'));
  expect(row.getAllByRole('cell').map(cell => cell.dataset.label)).toEqual([
    'User',
    'Assigned agent',
  ]);
  expect(row.getByRole('link', { name: 'Demo Member' })).toHaveAttribute(
    'href',
    '/admin/users/one'
  );
  expect(
    within(screen.getByTestId('agent')).getByRole('button', { name: 'Agent A' })
  ).toBeVisible();
});
