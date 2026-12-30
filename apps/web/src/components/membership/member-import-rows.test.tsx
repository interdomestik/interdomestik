import { render, screen, within } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { MemberImportRows } from './member-import-rows';

const width = globalThis.innerWidth;
afterEach(() => {
  globalThis.innerWidth = width;
});
const show = () =>
  render(
    <MemberImportRows
      caption="Groups"
      columns={[{ label: 'No.' }, { label: 'Target' }, { label: 'Action' }]}
      rows={[
        {
          key: '1',
          testId: 'line',
          title: 'No. 1',
          cells: ['1', 'Broker', <button key="a">Fix</button>],
        },
      ]}
    />
  );

it('is a named table from 900 px and rows with the same facts and action below it', () => {
  globalThis.innerWidth = 900;
  const { unmount } = show();
  const table = screen.getByRole('table', { name: 'Groups' });
  expect(within(table).getByRole('rowheader')).toHaveTextContent('1');
  expect(within(table).getByRole('button', { name: 'Fix' })).toBeVisible();
  unmount();

  globalThis.innerWidth = 899;
  show();
  expect(screen.queryByRole('table')).not.toBeInTheDocument();
  const line = within(screen.getByRole('list', { name: 'Groups' })).getByTestId('line');
  expect(line).toHaveTextContent('No. 1');
  expect(
    within(line)
      .getAllByRole('term')
      .map(term => term.textContent)
  ).toEqual(['Target:', 'Action:']);
  expect(line).toHaveTextContent('Broker');
  expect(within(line).getByRole('button', { name: 'Fix' })).toBeVisible();
});
