import { installCoreHooks } from './_core.entry.hooks.test-support';
import { helpAuthority, mocks, renderPage } from './_core.entry.test-support';
import { screen } from '@testing-library/react';

import { describe, expect, it } from 'vitest';

describe('member help support handoff form', () => {
  installCoreHooks();

  it('renders a member-created support handoff form without ownership inputs', async () => {
    await renderPage();

    expect(screen.getByTestId('member-page-ready')).toBeVisible();
    expect(mocks.advisoryBanner).toHaveBeenCalledWith({
      selectedClaim: null,
    });
    expect(mocks.publicResponseBanner).toHaveBeenCalledWith({
      handoffId: null,
      locale: 'en',
      selectedClaim: null,
    });
    expect(screen.getByTestId('member-support-handoff-form')).toBeVisible();
    expect(screen.getByTestId('member-support-handoff-subject')).toHaveAttribute('name', 'subject');
    expect(screen.getByTestId('member-support-handoff-message')).toHaveAttribute('name', 'message');
    expect(screen.getByTestId('member-support-handoff-claim')).toHaveTextContent('CLM-1');
    expect(screen.queryByDisplayValue('tenant-1')).not.toBeInTheDocument();
    expect(screen.queryByDisplayValue('member-1')).not.toBeInTheDocument();
  });

  it('renders the acceptance step without loading claims or banners on refusal', async () => {
    mocks.admit.mockResolvedValueOnce({ ok: false, failure: { code: 'acceptance_required' } });
    await renderPage();
    expect(screen.getByTestId('acceptance-step-ready')).toBeVisible();
    expect(mocks.select).not.toHaveBeenCalled();
    expect(mocks.advisoryBanner).not.toHaveBeenCalled();
    expect(mocks.publicResponseBanner).not.toHaveBeenCalled();
  });

  const receipt = {
    handoffId: 'handoff-1',
    subject: 'Offer',
    message: 'Is the sensor missing?',
    createdAt: '2026-12-24T10:20:00.000Z',
    answered: false,
    closed: false,
  };

  it('confirms a message only from what the server has stored', async () => {
    mocks.receipt.mockResolvedValueOnce(receipt);
    await renderPage({ support: 'created', handoffId: 'handoff-1' });

    const created = screen.getByTestId('member-support-handoff-created');
    expect(created).toHaveTextContent('Is the sensor missing?');
    expect(created).toHaveTextContent('claims.memberCase.turn.office');
    expect(screen.getByTestId('member-support-handoff-created-at')).toHaveAttribute(
      'datetime',
      receipt.createdAt
    );
    expect(mocks.receipt).toHaveBeenCalledExactlyOnceWith(helpAuthority, 'handoff-1');
    expect(screen.queryByTestId('member-support-handoff-form')).not.toBeInTheDocument();
  });

  it.each<Record<string, string>>([
    { support: 'created' },
    { support: 'created', handoffId: 'of-somebody-else' },
  ])('does not believe the address alone: %o', async query => {
    // The page asks for the named message only; without a name there is nothing to ask.
    mocks.receipt.mockImplementation((_authority, id) => Promise.resolve(id ? null : receipt));
    await renderPage(query);
    expect(screen.queryByTestId('member-support-handoff-created')).not.toBeInTheDocument();
    expect(screen.getByTestId('member-support-handoff-form')).toBeVisible();
  });

  it('tells a failed read of the confirmation from a message that did not arrive', async () => {
    const failure = new Error('database unavailable');
    mocks.receipt.mockRejectedValueOnce(failure);
    await renderPage({ support: 'created', handoffId: 'handoff-1' });
    expect(screen.getByTestId('member-support-handoff-unread')).toBeVisible();
    expect(screen.queryByTestId('member-support-handoff-form')).not.toBeInTheDocument();
    expect(mocks.capture).toHaveBeenCalledExactlyOnceWith(failure);
  });

  it('reads no message for the form and tells it only whose page this is', async () => {
    await renderPage();
    expect(mocks.receipt).not.toHaveBeenCalled();
    expect(mocks.form.mock.lastCall?.[0]).toMatchObject({ memberId: 'member-1' });
  });

  it('confirms a closed message as closed, not as the turn of the office', async () => {
    mocks.receipt.mockResolvedValueOnce({ ...receipt, closed: true });
    await renderPage({ support: 'created', handoffId: 'handoff-1' });
    const created = screen.getByTestId('member-support-handoff-created');
    expect(created).toHaveTextContent('claims.memberCase.turn.closed');
    expect(created).not.toHaveTextContent('claims.memberCase.turn.office');
  });

  it('preselects and displays a valid claim from the claimId search param', async () => {
    await renderPage({ claimId: 'claim-1' });

    expect(screen.getByTestId('member-support-handoff-claim-context')).toBeVisible();
    expect(screen.getByTestId('member-support-handoff-claim-title')).toHaveTextContent('CLM-1');
    expect(screen.getByTestId('member-support-handoff-claim')).toHaveValue('claim-1');
  });

  it('places the public response and advisory after claim context without changing selected claim state', async () => {
    await renderPage({ claimId: 'claim-1' });

    const claimContext = screen.getByTestId('member-support-handoff-claim-context');
    const publicResponse = screen.getByTestId('mock-member-support-handoff-public-response');
    const advisory = screen.getByTestId('mock-member-support-handoff-advisory');
    const form = screen.getByTestId('member-support-handoff-form');

    expect(publicResponse).toHaveAttribute('data-selected-claim', 'claim-1');
    expect(advisory).toHaveAttribute('data-selected-claim', 'claim-1');
    expect(screen.getByTestId('member-support-handoff-claim')).toHaveValue('claim-1');
    expect(
      claimContext.compareDocumentPosition(publicResponse) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(
      publicResponse.compareDocumentPosition(advisory) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(advisory.compareDocumentPosition(form) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
