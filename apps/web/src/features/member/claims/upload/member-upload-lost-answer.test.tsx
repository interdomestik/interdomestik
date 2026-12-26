import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Activity } from 'react';
import { describe, expect, it } from 'vitest';
import de from '@/messages/de/claims.json';
import en from '@/messages/en/claims.json';
import mk from '@/messages/mk/claims.json';
import claims from '@/messages/sq/claims.json';
import sr from '@/messages/sr/claims.json';
import { button, copy, element, mocks, page, toCheck } from './member-upload.test-support';

const memberCase = claims.claims.memberCase;
const lost = new TypeError('Failed to fetch');

describe('member upload while the outcome is open', () => {
  it('says that it is being checked, never "not sent", from the lost answer on', async () => {
    let session: (ended: boolean) => void = () => undefined;
    mocks.confirm.mockRejectedValueOnce(lost);
    mocks.ended.mockReturnValueOnce(new Promise(resolve => (session = resolve)));
    page();
    const user = await toCheck();
    await user.click(button(copy.send));
    await waitFor(() => expect(mocks.ended).toHaveBeenCalledOnce());
    expect(button(memberCase.help.checking)).toBeInTheDocument();
    expect(screen.queryByText(copy.unsent)).not.toBeInTheDocument();
    expect(screen.queryByText(copy.unsentHint)).not.toBeInTheDocument();
    await act(async () => {
      session(false);
      await Promise.resolve();
    });
    expect(await screen.findByTestId('member-upload-unknown')).toBeVisible();
    expect(screen.queryByText(copy.unsent)).not.toBeInTheDocument();
  });

  it('claims nothing while the document is on its way', async () => {
    mocks.confirm.mockReturnValue(new Promise(() => undefined));
    page();
    const user = await toCheck();
    expect(screen.getByText(copy.unsent)).toBeInTheDocument();
    await user.click(button(copy.send));
    await waitFor(() => expect(mocks.confirm).toHaveBeenCalledOnce());
    expect(screen.queryByText(copy.unsent)).not.toBeInTheDocument();
  });

  it('begins a new upload once the server has found nothing of the expired one', async () => {
    mocks.confirm
      .mockRejectedValueOnce(lost)
      .mockResolvedValueOnce({ success: false, error: 'evidence_upload_expired', status: 409 });
    page();
    const user = await toCheck();
    await user.click(button(copy.send));
    await screen.findByTestId('member-upload-unknown');
    await user.click(button(copy.retry));
    expect(await screen.findByTestId('member-upload-notSent')).toHaveTextContent(copy.notSent);
    expect(screen.queryByText(copy.refused)).not.toBeInTheDocument();
    expect(screen.getByTestId('member-upload-facts')).toHaveTextContent('preventivi.pdf');
    await user.click(button(copy.retry));
    await waitFor(() => expect(mocks.replace).toHaveBeenCalledOnce());
    expect(mocks.generate).toHaveBeenCalledTimes(2);
  });
});

describe('words for an open outcome', () => {
  it.each([
    ['sq', claims, /lidhja/i],
    ['mk', mk, /врската/i],
    ['en', en, /connection/i],
    ['de', de, /verbindung/i],
    ['sr', sr, /veza/i],
  ])('claim no broken connection in %s', (_locale, catalogue, connection) => {
    expect(catalogue.claims.memberCase.upload.unknown).not.toMatch(connection);
    expect(catalogue.claims.memberCase.help.unknown).not.toMatch(connection);
  });
});

describe('member upload whose time has just ended', () => {
  it('does not blame the connection: the server may have answered', () => {
    expect(copy.unknown).not.toMatch(/lidhja/i);
    expect(mk.claims.memberCase.upload.unknown).not.toMatch(/врската/i);
  });

  it('asks about the same upload until the server says that nothing was stored', async () => {
    mocks.confirm
      .mockResolvedValueOnce({ success: false, error: 'evidence_upload_closing', status: 500 })
      .mockResolvedValueOnce({ success: false, error: 'evidence_upload_closing', status: 500 })
      .mockResolvedValueOnce({ success: false, error: 'evidence_upload_expired', status: 409 });
    page();
    const user = await toCheck();
    await user.click(button(copy.send));
    expect(await screen.findByTestId('member-upload-unknown')).toHaveTextContent(copy.unknown);
    expect(screen.queryByText(copy.unsent)).not.toBeInTheDocument();
    await user.click(button(copy.retry));
    await waitFor(() => expect(mocks.confirm).toHaveBeenCalledTimes(2));
    expect(await screen.findByTestId('member-upload-unknown')).toBeVisible();
    expect(mocks.confirm.mock.calls[1]).toEqual(mocks.confirm.mock.calls[0]);
    await user.click(button(copy.retry));
    expect(await screen.findByTestId('member-upload-notSent')).toHaveTextContent(copy.notSent);
    expect(mocks.generate).toHaveBeenCalledOnce();
    await user.click(button(copy.retry));
    await waitFor(() => expect(mocks.replace).toHaveBeenCalledOnce());
    expect(mocks.generate).toHaveBeenCalledTimes(2);
  });
});

describe('member upload after the confirmation', () => {
  it('begins with the next document when the router shows the page again', async () => {
    const shown = (mode: 'hidden' | 'visible') => <Activity mode={mode}>{element()}</Activity>;
    const { rerender } = render(shown('visible'));
    const user = await toCheck();
    await user.click(button(copy.send));
    await waitFor(() => expect(mocks.replace).toHaveBeenCalledOnce());
    expect(screen.getByText(copy.opening)).toBeInTheDocument();
    rerender(shown('hidden'));
    rerender(shown('visible'));
    expect(await screen.findByTestId('member-upload-choose')).toBeVisible();
    expect(screen.getByTestId('member-upload-chosen')).toBeEmptyDOMElement();
    await toCheck();
    await user.click(button(copy.send));
    await waitFor(() => expect(mocks.generate).toHaveBeenCalledTimes(2));
  });
});

describe('member upload whose page was left', () => {
  it('leads nobody away from another page and opens the confirmation on the return', async () => {
    let confirmed: (value: { success: true }) => void = () => undefined;
    mocks.confirm.mockReturnValue(new Promise(resolve => (confirmed = resolve)));
    const shown = (mode: 'hidden' | 'visible') => <Activity mode={mode}>{element()}</Activity>;
    const { rerender } = render(shown('visible'));
    const user = await toCheck();
    await user.click(button(copy.send));
    await waitFor(() => expect(mocks.confirm).toHaveBeenCalledOnce());
    rerender(shown('hidden'));
    await act(async () => {
      confirmed({ success: true });
      await Promise.resolve();
    });
    expect(mocks.replace).not.toHaveBeenCalled();
    rerender(shown('visible'));
    await waitFor(() => expect(mocks.replace).toHaveBeenCalledOnce());
  });
});

describe('member upload when the requests of the office are not read', () => {
  it.each([undefined, 'request-1'])('says so and reads again (request %s)', async requestId => {
    page({ kind: 'unread', requestId });
    const until = screen.getByTestId('member-upload-until');
    expect(until).toHaveTextContent(memberCase.request.unread);
    expect(until).not.toHaveTextContent(copy.noDeadline);
    await userEvent.click(button(memberCase.received.retry));
    expect(mocks.refresh).toHaveBeenCalledOnce();
  });

  it.each(['none', 'closed'] as const)(
    'names the date the office waits for when the link has no open request (%s)',
    kind => {
      page({ kind, dueAt: '2096-12-29T11:00:00.000Z' });
      const until = screen.getByTestId('member-upload-until');
      expect(until).toHaveTextContent('29.12.2096 12:00');
      expect(until).not.toHaveTextContent(copy.noDeadline);
    }
  );
});
