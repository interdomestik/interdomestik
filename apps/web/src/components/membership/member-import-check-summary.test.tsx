import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { MemberImportCheckSummary } from './member-import-check-summary';

const title = 'Kontrolli i formatit CSV';
const formatValid = 'Formati v1 është i vlefshëm. Numri i rreshtave është 1.';

describe('MemberImportCheckSummary', () => {
  it('announces format success while leaving import and approval actions unavailable', () => {
    render(<MemberImportCheckSummary state="format-valid" title={title} summary={formatValid} />);

    const heading = screen.getByRole('heading', { name: title, level: 2 });
    expect(heading).toHaveAccessibleDescription(formatValid);
    expect(heading).not.toHaveFocus();
    expect(screen.getByRole('status')).toHaveTextContent(formatValid);
    expect(screen.getByRole('region', { name: title }).textContent).toBe(title + formatValid);
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('announces a file-level problem without adding a row to the error table', () => {
    render(
      <MemberImportCheckSummary
        state="format-invalid"
        title={title}
        summary="Kontrolloni shabllonin e skedarit."
        fileIssues={{
          title: 'Problem me skedarin',
          issues: [
            { key: 'header', text: 'Përdorni titujt e kolonave saktësisht si në shabllon.' },
          ],
        }}
      />
    );

    expect(screen.getByRole('status')).toHaveTextContent('Kontrolloni shabllonin e skedarit.');
    const fileGroup = screen.getByRole('group', { name: 'Problem me skedarin' });
    expect(within(fileGroup).getByRole('heading', { level: 3 })).toHaveTextContent(
      'Problem me skedarin'
    );
    expect(within(fileGroup).getByRole('listitem')).toHaveTextContent('titujt e kolonave');
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('keeps all issues in their physical row and gives long labels a wrapping table', () => {
    const caption = 'Проблеми со форматот по ред';
    const longLabel = 'РегистарскиБројНаРеференцатаЗаДоговоротСоКомпанијатаВоИзворниотДокумент';
    render(
      <div style={{ width: 280 }}>
        <MemberImportCheckSummary
          state="format-invalid"
          title="Проверка на форматот CSV"
          summary="Број на редови со проблеми 2."
          rowIssues={{
            caption,
            lineHeading: 'Ред',
            issueHeading: 'Проблем',
            rows: [
              {
                key: 'row-4',
                lineLabel: '4',
                issues: [
                  { key: 'reference', text: longLabel },
                  { key: 'expired', text: 'Членството е истечено.' },
                ],
              },
              {
                key: 'row-limit',
                lineLabel: '2.002',
                issues: [{ key: 'limit', text: 'Датотеката го надминува ограничувањето.' }],
              },
            ],
          }}
        />
      </div>
    );

    const table = screen.getByRole('table', { name: caption });
    expect(table).toHaveClass('table-fixed', '[overflow-wrap:anywhere]');
    expect(within(table).getByRole('columnheader', { name: 'Ред' })).toHaveAttribute(
      'scope',
      'col'
    );
    const lines = within(table).getAllByRole('row').slice(1);
    expect(lines).toHaveLength(2);
    expect(within(lines[0]).getByRole('rowheader', { name: '4' })).toHaveAttribute('scope', 'row');
    expect(
      within(lines[0])
        .getAllByRole('listitem')
        .map(item => item.textContent)
    ).toEqual([longLabel, 'Членството е истечено.']);
    expect(within(lines[1]).getByRole('rowheader', { name: '2.002' })).toBeInTheDocument();
    expect(within(lines[1]).getByRole('listitem')).toHaveTextContent(
      'Датотеката го надминува ограничувањето.'
    );
  });

  it('focuses a new result on request and leaves focus alone on an ordinary rerender', () => {
    function view(focusRequest?: number, summary = formatValid) {
      return (
        <>
          <button type="button">Zgjidh skedarin</button>
          <MemberImportCheckSummary
            state="format-valid"
            title={title}
            summary={summary}
            focusRequest={focusRequest}
          />
        </>
      );
    }

    const { rerender } = render(view());
    const button = screen.getByRole('button', { name: 'Zgjidh skedarin' });
    const heading = screen.getByRole('heading', { name: title });
    button.focus();
    expect(button).toHaveFocus();

    rerender(view(1));
    expect(heading).toHaveFocus();

    button.focus();
    rerender(view(1, 'Formati v1 është i vlefshëm. Numri i rreshtave është 2.000.'));
    expect(button).toHaveFocus();

    rerender(view(2, 'Formati v1 është i vlefshëm. Numri i rreshtave është 2.000.'));
    expect(heading).toHaveFocus();
    expect(screen.getByRole('status')).toHaveTextContent('2.000');
  });
});
