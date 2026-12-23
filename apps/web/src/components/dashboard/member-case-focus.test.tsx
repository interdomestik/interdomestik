import type { ComponentProps } from 'react';
import type { CaseSummary } from '@interdomestik/domain-member';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { MemberCaseFocus } from './member-case-focus';
import { headlineClass } from './member-headline';
import { copy, summaries } from './member-portal-runtime-test-support';
import type { MemberTurnResult } from './member-turn-region';

vi.mock('@/i18n/routing', () => ({ Link: (props: ComponentProps<'a'>) => <a {...props} /> }));
vi.mock('next-intl/server', () => ({ getLocale: vi.fn(() => Promise.resolve('en')) }));

const [submitted, draft] = summaries as [CaseSummary, CaseSummary];
const NO_REQUEST: MemberTurnResult = { ok: true, request: null };
const show = async (cases: Promise<CaseSummary[] | null>, turn: MemberTurnResult = NO_REQUEST) =>
  render(await MemberCaseFocus({ copy, promise: cases, turnPromise: Promise.resolve(turn) }));

describe('the task in large type without a document request', () => {
  it('shows the only open case with its status and next step', async () => {
    await show(
      Promise.resolve([submitted, { ...draft, status: 'rejected', nextStep: 'complete' }])
    );
    expect(screen.getByRole('heading', { level: 2, name: 'Team review' })).toBeVisible();
    expect(screen.getByText('Submitted')).toBeVisible();
    expect(screen.getByText('CLM-001')).toBeVisible();
    expect(screen.getByRole('link', { name: 'View the case' })).toHaveAttribute(
      'href',
      '/member/claims/claim-1'
    );
  });

  it('prefers the case that waits for the member', async () => {
    await show(Promise.resolve([submitted, draft]));
    expect(screen.getByRole('heading', { level: 2, name: 'Member action' })).toBeVisible();
    expect(screen.getByRole('link')).toHaveAttribute('href', '/member/claims/claim-2');
  });

  it('counts several open cases instead of choosing one', async () => {
    const closed: CaseSummary = { ...draft, id: 'c', status: 'resolved', nextStep: 'complete' };
    await show(Promise.resolve([submitted, { ...submitted, id: 'b' }, closed]));
    expect(screen.getByRole('heading', { level: 2, name: 'Open cases: 2' })).toBeVisible();
    expect(screen.getByRole('link', { name: 'View your cases' })).toHaveAttribute(
      'href',
      '/member/claims'
    );
  });

  it('calls refused and resolved cases closed and offers no case link', async () => {
    const refused: CaseSummary = { ...submitted, status: 'rejected', nextStep: 'complete' };
    await show(Promise.resolve([refused]));
    expect(screen.getByRole('heading', { level: 2, name: copy.home.none })).toBeVisible();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('gives an unaddressable case no link', async () => {
    await show(Promise.resolve([{ ...submitted, id: 'new' }]));
    expect(screen.getByRole('heading', { level: 2, name: 'Team review' })).toBeVisible();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('stays out of the way of a request, a failed read and an empty list', async () => {
    const request = {
      claimId: 'claim-1',
      requestId: 'r',
      requestedInformation: 'Report',
      explanationForMember: 'Needed',
      dueAt: '2026-12-05T23:30:00.000Z',
    };
    const views = [
      await show(Promise.resolve([submitted]), { ok: true, request }),
      await show(Promise.resolve([submitted]), { ok: false }),
      await show(Promise.resolve([])),
      await show(Promise.resolve(null)),
      await show(Promise.reject(new Error('private failure'))),
    ];
    for (const { container } of views) expect(container).toBeEmptyDOMElement();
  });

  it('steps the type down for long words and long texts', () => {
    const [short, word, long, text] = [
      'Preventivi i servisit',
      'Versicherungsbestätigung',
      'x '.repeat(20),
      'x '.repeat(60),
    ].map(headlineClass);
    expect(new Set([short, word, text])).toHaveLength(3);
    expect(long).toBe(word);
  });
});
