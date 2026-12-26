import Link from 'next/link';
import { render, screen, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { describe, expect, it } from 'vitest';

import { CaseRow, CaseTable } from './case-table';

function show(pill: ComponentProps<typeof CaseRow>['pill'], step: string | null = 'Reply') {
  render(
    <CaseTable
      caption="Cases"
      columns={{
        title: 'Case',
        step: 'Next step',
        phase: 'Phase',
        member: 'Member',
        updated: 'Updated',
        turn: 'Turn',
      }}
      groups={[
        {
          key: 'group',
          label: 'With staff',
          rows: (
            <CaseRow
              title={
                <h3>
                  <Link href="/staff/claims/one" prefetch={false}>
                    Case one
                  </Link>
                </h3>
              }
              step={step}
              detail="C-1 · Motor"
              phase="Verification · 3 days"
              member="Demo Member · Branch A"
              pill={pill}
              updated="26.12.2026"
              updatedLabel="Updated"
              testId="case-row"
            />
          ),
        },
      ]}
    />
  );
  return screen.getByTestId('case-row');
}

describe('CaseRow', () => {
  it('reads the single set of table cells in the order used on phones', () => {
    const row = within(show({ tone: 'turn', word: 'Your turn' }));
    const table = screen.getByRole('table', { name: 'Cases' });
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map(cell => cell.textContent)
    ).toEqual(['Turn', 'Updated', 'Case', 'Next step', 'Phase', 'Member']);
    expect(row.getAllByRole('cell').map(cell => cell.textContent)).toEqual([
      'Your turn',
      'Updated 26.12.2026',
      'Case one',
      'Reply',
      'C-1 · MotorVerification · 3 days',
      'Demo Member · Branch A',
    ]);
    const link = row.getByRole('link', { name: 'Case one' });
    expect(link).toHaveAttribute('href', '/staff/claims/one');
    expect(within(table).getAllByRole('link')).toEqual([link]);
  });

  it.each([
    { tone: 'turn', word: 'Your turn', edge: 'turn' },
    { tone: 'attention', word: 'Late', late: true, edge: 'late' },
  ] as const)('shows the $edge edge alongside its pill word', ({ edge, ...pill }) => {
    const row = show(pill);
    expect(row).toHaveAttribute('data-edge', edge);
    expect(within(row).getByText(pill.word).closest('[data-slot="status"]')).toBeVisible();
  });

  it.each([
    null,
    { tone: 'turn', word: ' ' },
    { tone: 'attention', late: true, word: '' },
  ] as const)('leaves an unmarked row quiet when the next step is absent (%j)', pill => {
    const row = show(pill, null);
    expect(row).not.toHaveAttribute('data-edge');
    expect(row.querySelector('[data-slot="status"]')).toBeNull();
    expect(row.querySelector('[data-office-column="step"]')).toBeEmptyDOMElement();
  });

  it('does not draw a late edge for a different attention word', () => {
    const row = show({ tone: 'attention', word: 'Needs a look' });
    expect(row).not.toHaveAttribute('data-edge');
    expect(within(row).getByText('Needs a look')).toBeVisible();
  });
});
