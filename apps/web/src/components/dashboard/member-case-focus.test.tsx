import { NextIntlClientProvider } from 'next-intl';
import messages from '@/messages/en/claims.json';
import type { ComponentProps } from 'react';
import type { CaseSummary } from '@interdomestik/domain-member';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { MemberCaseFocus } from './member-case-focus';
import { headlineClass } from './member-headline';
import {
  copy,
  FAILED_TURN,
  membershipOf,
  NO_REQUEST,
  request,
  summaries,
  turnCopy,
  WITH_REQUEST,
} from './member-portal-runtime-test-support';

vi.unmock('next-intl');
vi.mock('@/i18n/routing', () => ({
  Link: ({ prefetch: _prefetch, ...props }: ComponentProps<'a'> & { prefetch?: boolean }) => (
    <a {...props} />
  ),
  getPathname: ({ href, locale }: { href: string; locale: string }) => `/${locale}${href}`,
}));

const [submitted, draft] = summaries as [CaseSummary, CaseSummary];
const failure = () => Promise.reject(new Error('private failure'));
type Focus = Parameters<typeof MemberCaseFocus>[0];

async function show(cases: Focus['promise'], rest: Partial<Focus> = {}, readCaseHeading = false) {
  const view = await MemberCaseFocus({
    canDraft: false,
    copy,
    locale: 'en',
    membershipPromise: Promise.resolve(membershipOf('active', true)),
    promise: cases,
    turnCopy,
    turnPromise: NO_REQUEST,
    ...rest,
  });
  return render(
    <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
      {await settle(view, readCaseHeading)}
    </NextIntlClientProvider>
  );
}

/** Awaits the async server components inside the tree, which the test renderer cannot. */
async function settle(node: React.ReactNode, readCaseHeading: boolean): Promise<React.ReactNode> {
  if (Array.isArray(node)) return Promise.all(node.map(child => settle(child, readCaseHeading)));
  if (!isElement(node)) return node;
  if (typeof node.type === 'function' && node.type.constructor.name === 'AsyncFunction')
    return settle(
      await (node.type as (props: unknown) => Promise<React.ReactNode>)(node.props),
      readCaseHeading
    );
  if (readCaseHeading && node.props.caseHeading) {
    return {
      ...node,
      props: { ...node.props, caseHeading: await settle(node.props.caseHeading, readCaseHeading) },
    };
  }
  const { children } = node.props;
  return children === undefined
    ? node
    : { ...node, props: { ...node.props, children: await settle(children, readCaseHeading) } };
}
const isElement = (
  node: React.ReactNode
): node is React.ReactElement<{ children?: React.ReactNode; caseHeading?: React.ReactNode }> =>
  typeof node === 'object' && node !== null && 'type' in node && 'props' in node;

describe('the one thing that leads the member home', () => {
  it('puts an open request before everything else and waits for no other read', async () => {
    await show(new Promise<never>(() => {}), { turnPromise: WITH_REQUEST });
    expect(screen.getByTestId('member-turn')).toHaveTextContent(request.requestedInformation);
  });

  it('adds the phase to the leading request when its case summary is ready', async () => {
    await show(Promise.resolve([submitted]), { turnPromise: WITH_REQUEST }, true);
    expect(screen.getByTestId('member-home-phase').textContent).toBe('Submitted');
    expect(screen.getByText(turnCopy.title)).toBeVisible();
    expect(screen.queryByTestId('case-phase-small')).not.toBeInTheDocument();
    expect(screen.getByTestId('member-turn')).toHaveTextContent(request.requestedInformation);
  });

  it('uses the approved check label for a request in verification', async () => {
    await show(
      Promise.resolve([{ ...submitted, status: 'verification' }]),
      {
        turnPromise: WITH_REQUEST,
      },
      true
    );
    expect(screen.getByTestId('member-home-phase').textContent).toBe(copy.home.check_phase);
  });

  it('shows the only open case with its status and next step', async () => {
    await show(
      Promise.resolve([submitted, { ...draft, status: 'rejected', nextStep: 'complete' }])
    );
    expect(screen.getByRole('heading', { level: 2, name: 'CLM-001' })).toBeVisible();
    expect(screen.queryByText(turnCopy.title)).not.toBeInTheDocument();
    expect(screen.getByTestId('member-home-phase').textContent).toBe('Submitted');
    expect(screen.queryByTestId('case-phase-small')).not.toBeInTheDocument();
    expect(screen.getByText('CLM-001')).toBeVisible();
    expect(screen.getByText(copy.home.quiet)).toBeVisible();
    expect(screen.getByTestId('member-open-cases-art')).toHaveAttribute('aria-hidden', 'true');
    expect(screen.queryByTestId('member-chassis-art')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'View the case' })).toHaveAttribute(
      'href',
      '/member/claims/claim-1'
    );
    expect(screen.getByTestId('member-turn-empty')).not.toBeVisible();
  });

  it('prefers the case that waits for the member', async () => {
    await show(Promise.resolve([submitted, draft]));
    expect(screen.getByRole('heading', { level: 2, name: 'Property damage case' })).toBeVisible();
    expect(screen.getByText('Member action')).toBeVisible();
    expect(screen.getByText(messages.claims.status.draft)).toBeVisible();
    expect(screen.queryByTestId('case-phase-small')).not.toBeInTheDocument();
    expect(screen.getByRole('link')).toHaveAttribute('href', '/member/claims/claim-2');
  });

  it('counts several open cases instead of choosing one', async () => {
    const closed: CaseSummary = { ...draft, id: 'c', status: 'resolved', nextStep: 'complete' };
    await show(Promise.resolve([submitted, { ...submitted, id: 'b' }, closed]));
    expect(screen.getByRole('heading', { level: 2, name: 'Open cases: 2' })).toBeVisible();
    expect(screen.getByTestId('member-open-cases-art')).toHaveAttribute('aria-hidden', 'true');
    expect(screen.getByRole('link', { name: 'View your cases' })).toHaveAttribute(
      'href',
      '/member/claims'
    );
  });

  it('gives an unaddressable case no link', async () => {
    await show(Promise.resolve([{ ...submitted, id: 'new' }]));
    expect(screen.getByRole('heading', { level: 2, name: 'CLM-001' })).toBeVisible();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it.each([
    ['active', true, false, 'Action active', 'claims/new', copy.home.calm_lead],
    ['canceled', false, true, 'Action canceled', 'claims/new?mode=drafts', copy.home.draft_hint],
    ['canceled', false, false, 'View membership', 'membership', copy.home.draft_hint],
  ] as const)(
    'greets with nothing open and says how to start: %s, access %s, drafts %s',
    async (bucket, access, canDraft, label, path, lead) => {
      const refused: CaseSummary = { ...submitted, status: 'rejected', nextStep: 'complete' };
      for (const cases of [[], [refused]]) {
        const view = await show(Promise.resolve(cases), {
          canDraft,
          membershipPromise: Promise.resolve(membershipOf(bucket, access)),
        });
        expect(screen.queryByText(copy.home.greeting)).not.toBeInTheDocument();
        expect(screen.getByRole('heading', { level: 2, name: copy.home.none })).toBeVisible();
        expect(screen.getByText(lead)).toBeVisible();
        expect(screen.getByRole('link', { name: label })).toHaveAttribute(
          'href',
          `/en/member/${path}`
        );
        view.unmount();
      }
    }
  );

  it('promises no start while the membership is unknown', async () => {
    await show(Promise.resolve([]), { membershipPromise: failure() });
    expect(screen.getByRole('heading', { level: 2, name: copy.home.none })).toBeVisible();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(screen.queryByText('private failure')).not.toBeInTheDocument();
  });

  it.each([
    ['cases', failure, NO_REQUEST, copy.regions.case.error],
    ['no answer', () => Promise.resolve(null), NO_REQUEST, copy.regions.case.error],
    ['requests', () => Promise.resolve([]), FAILED_TURN, turnCopy.error],
  ] as const)(
    'never calls a failed read of %s an empty home',
    async (_name, cases, turnPromise, text) => {
      await show(cases(), { turnPromise });
      expect(screen.getByRole('alert')).toHaveTextContent(text);
      expect(screen.getByRole('alert')).toHaveTextContent(copy.home.kept);
      expect(screen.getByRole('link', { name: 'Try again' })).toHaveAttribute('href', '/en/member');
      expect(screen.queryByText(copy.home.none)).not.toBeInTheDocument();
      expect(screen.queryByText('private failure')).not.toBeInTheDocument();
    }
  );

  it('steps the type down for long words and long texts', () => {
    const [short, word, long, text] = [
      'Preventivi i servisit',
      'Versicherungsbestätigung',
      'x '.repeat(20),
      'x '.repeat(60),
    ].map(headlineClass);
    expect(new Set([short, word, text])).toHaveLength(3);
    expect(long).toBe(word);
    // Many short lines are a text too, which ends early on the page.
    for (const line of ['a\n', 'a\r', 'a\r\n']) expect(headlineClass(line.repeat(32))).toBe(text);
  });
});
