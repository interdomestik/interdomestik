import de from '@/messages/de/sponsors.json';
import en from '@/messages/en/sponsors.json';
import mk from '@/messages/mk/sponsors.json';
import sq from '@/messages/sq/sponsors.json';
import sr from '@/messages/sr/sponsors.json';
import { cleanup, render, screen, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next-intl', importActual => importActual());

import { reduce } from '../review/review-reducer';
import { initialState } from '../review/review-state';
import { ReviewQueue } from './ReviewQueue';

const list = (listId: string, rowCount: number, submittedAt: string) => ({
  listId,
  entity: 'entity-1',
  entityName: 'Entity',
  label: { kind: 'broker' } as const,
  version: '1',
  rowCount,
  submittedAt,
  verifiedAt: submittedAt,
  decidedAt: null,
  current: 'pending',
  own: null,
});
// Two lists of one broker target: only the rows and the time tell them apart.
const pending = [
  list('list-1', 12, '2026-12-20T09:00:00.000Z'),
  list('list-2', 340, '2026-12-21T14:30:00.000Z'),
];
const state = reduce(initialState, {
  type: 'listed',
  id: 1,
  answer: {
    status: 'listed',
    viewer: 'A',
    lists: { assigned: true, pending, morePending: false, history: [], moreHistory: false },
  },
});

describe('the name of each review button, as in prototype R5.3', () => {
  it.each(Object.entries({ sq, mk, sr, en, de }))('tells two lists apart in %s', (locale, all) => {
    const { flow } = state;
    if (flow.at !== 'queue') throw new Error('no queue');
    render(
      <NextIntlClientProvider locale={locale} timeZone="Europe/Skopje" messages={all}>
        <ReviewQueue state={state} flow={flow} dispatch={() => undefined} />
      </NextIntlClientProvider>
    );
    const action = all.sponsors.memberImportReview.queue.open;
    const target = all.sponsors.memberImportStaff.target.broker;
    const { rows: rowsLabel, submitted: submittedLabel } = all.sponsors.memberImportStaff.history;
    const buttons = screen
      .getAllByTestId('import-review-queue-item')
      .map(row => within(row).getByRole('button'));
    // The whole row is the button and nothing overrides its text: what is read is what is seen.
    const names = buttons.map(button => button.textContent);
    buttons.forEach(button => expect(button).not.toHaveAttribute('aria-label'));
    expect(names).toHaveLength(2);
    expect(new Set(names).size).toBe(2);
    names.forEach((name, index) => {
      // The action starts the name; then the target, the rows and the time of submission.
      const [first, second, submitted] = (name ?? '').split(' · ');
      expect(first).toBe(action);
      expect(second).toBe(`${target}${rowsLabel}: ${pending[index].rowCount}`);
      expect(submitted).toContain(`${submittedLabel}: `);
      expect(submitted).toMatch(/2026/);
      expect(submitted).toMatch(index === 0 ? /20/ : /21/);
    });
    cleanup();
  });
});
