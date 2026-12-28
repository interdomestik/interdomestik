import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AccountTabGuard } from '@/components/shell/account-tab-guard';
import { ACCOUNT_TAB_MARKER } from '@/lib/account-tab-browser';
import common from '@/messages/sq/common.json';
import evidence from '@/messages/sq/evidence.json';
import claims from '@/messages/sq/claims.json';
import {
  button,
  copy,
  element,
  fileField,
  mocks,
  open,
  page,
  toCheck,
} from './member-upload.test-support';

vi.unmock('next-intl');

describe('member upload, step 1', () => {
  it('sends nothing before the check and asks for the missing file', async () => {
    page();
    const user = userEvent.setup();
    await user.click(button(copy.check));
    expect(screen.getByRole('alert')).toHaveTextContent(copy.fileMissing);
    expect(fileField()).toHaveFocus();

    await toCheck();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(copy.check);
    expect(mocks.generate).not.toHaveBeenCalled();
  });

  it('shows the stored date of the request, and no date without one', () => {
    const { container, unmount } = page(open);
    expect(screen.getByTestId('member-upload-until')).toHaveTextContent('29.12.2096 12:00');
    expect(screen.getByTestId('member-upload-next-step')).toHaveTextContent(
      'Preventivi i servisit'
    );
    expect(container.querySelector('time')).not.toBeNull();
    unmount();
    expect(page().container.querySelector('time')).toBeNull();
    expect(screen.getByTestId('member-upload-until')).toHaveTextContent(copy.noDeadline);
  });

  it('says when the request of the link is closed or could not be read', () => {
    const { unmount } = page({ kind: 'closed' });
    expect(screen.getByTestId('member-upload-request-gone')).toHaveTextContent(copy.requestGone);
    unmount();
    page({ kind: 'unread', requestId: 'request-1' });
    expect(screen.getByTestId('member-upload-until')).toHaveTextContent(
      claims.claims.memberCase.request.unread
    );
  });

  it('refuses an unsupported file before anything is sent', () => {
    page();
    fireEvent.change(fileField(), {
      target: { files: [new File(['x'], 'program.exe', { type: 'application/x-msdownload' })] },
    });
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(screen.getByTestId('member-upload-chosen')).toBeEmptyDOMElement();
  });
});

describe('member upload, step 2', () => {
  it('shows what is sent and opens the confirmation only after the server confirms', async () => {
    let confirmed: (value: { success: true }) => void = () => undefined;
    mocks.confirm.mockReturnValue(new Promise(resolve => (confirmed = resolve)));
    page(open);
    const user = await toCheck();
    const facts = screen.getByTestId('member-upload-facts');
    for (const text of ['Dëm në parking', copy.kindEvidence, 'preventivi.pdf'])
      expect(facts).toHaveTextContent(text);

    await user.click(button(copy.send));
    await waitFor(() => expect(mocks.confirm).toHaveBeenCalledOnce());
    expect(mocks.replace).not.toHaveBeenCalled();
    expect(screen.queryByText(copy.opening)).not.toBeInTheDocument();
    await act(() => {
      confirmed({ success: true });
      return Promise.resolve();
    });

    expect(mocks.replace).toHaveBeenCalledExactlyOnceWith(
      '/member/claims/claim-1/upload/received/document-1'
    );
    expect(screen.getByRole('status')).toHaveTextContent(copy.opening);
    expect(mocks.confirm).toHaveBeenCalledWith(
      expect.objectContaining({ informationRequestId: 'request-1', category: 'evidence' })
    );
  });

  it('sends once for a double click', async () => {
    page();
    await toCheck();
    const send = button(copy.send);
    act(() => {
      send.click();
      send.click();
    });
    await waitFor(() => expect(mocks.replace).toHaveBeenCalledOnce());
    expect(mocks.generate).toHaveBeenCalledOnce();
    expect(mocks.confirm).toHaveBeenCalledOnce();
  });

  it('keeps file and answers when the connection breaks before the document left', async () => {
    mocks.generate.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    page();
    const user = await toCheck();
    await user.click(button(copy.send));
    expect(await screen.findByTestId('member-upload-notSent')).toHaveTextContent(copy.notSent);
    expect(screen.getByText(copy.unsent)).toBeInTheDocument();
    expect(screen.getByTestId('member-upload-facts')).toHaveTextContent('preventivi.pdf');

    await user.click(button(copy.retry));
    await waitFor(() => expect(mocks.replace).toHaveBeenCalledOnce());
  });

  it('repeats the very same confirmation after a lost answer and never says "not sent"', async () => {
    mocks.confirm.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    page();
    const user = await toCheck();
    await user.click(button(copy.send));
    expect(await screen.findByTestId('member-upload-unknown')).toHaveTextContent(copy.unknown);
    expect(screen.queryByText(copy.unsent)).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: copy.cancel })).not.toBeInTheDocument();

    await user.click(button(copy.retry));
    await waitFor(() => expect(mocks.replace).toHaveBeenCalledOnce());
    expect(mocks.generate).toHaveBeenCalledOnce();
    expect(mocks.storage).toHaveBeenCalledOnce();
    expect(mocks.confirm.mock.calls[1]).toEqual(mocks.confirm.mock.calls[0]);
  });

  it.each([
    ['UNAUTHORIZED', 401, 'unknown'],
    ['Claim not found', 404, 'refused'],
  ])(
    'never says "not sent" after a lost answer, also when %s follows',
    async (error, status, kind) => {
      mocks.confirm
        .mockRejectedValueOnce(new TypeError('Failed to fetch'))
        .mockResolvedValueOnce({ success: false, error, status });
      page();
      const user = await toCheck();
      await user.click(button(copy.send));
      await screen.findByTestId('member-upload-unknown');
      await user.click(button(copy.retry));
      await waitFor(() => expect(mocks.confirm).toHaveBeenCalledTimes(2));
      const notice = await screen.findByTestId(`member-upload-${kind}`);
      expect(notice).not.toHaveTextContent(copy.signedOut);
      expect(screen.queryByText(copy.unsent)).not.toBeInTheDocument();
      if (status === 401) {
        expect(await screen.findByRole('link', { name: copy.signIn })).toBeVisible();
        await user.click(button(copy.retry));
        await waitFor(() => expect(mocks.replace).toHaveBeenCalledOnce());
        expect(mocks.generate).toHaveBeenCalledOnce();
      }
    }
  );

  it('shows a refusal without offering the same attempt again', async () => {
    mocks.generate.mockResolvedValue({ success: false, error: 'Claim not found', status: 404 });
    page();
    const user = await toCheck();
    await user.click(button(copy.send));
    expect(await screen.findByTestId('member-upload-refused')).toHaveTextContent(copy.refused);
    expect(screen.queryByRole('button', { name: copy.retry })).not.toBeInTheDocument();
    expect(mocks.replace).not.toHaveBeenCalled();
  });

  it('keeps the file when the session has ended and offers the sign-in beside it', async () => {
    mocks.generate.mockResolvedValueOnce({ success: false, error: 'UNAUTHORIZED', status: 401 });
    page();
    const user = await toCheck();
    await user.click(button(copy.send));
    await screen.findByTestId('member-upload-signedOut');
    expect(screen.getByRole('link', { name: copy.signIn })).toHaveAttribute('target', '_blank');
    await user.click(button(copy.retry));
    await waitFor(() => expect(mocks.replace).toHaveBeenCalledOnce());
  });

  it('names the end of the session when the door gave no answer for that reason', async () => {
    mocks.generate.mockRejectedValueOnce(new Error('An unexpected response was received'));
    mocks.ended.mockResolvedValueOnce(true);
    page();
    const user = await toCheck();
    await user.click(button(copy.send));
    expect(await screen.findByTestId('member-upload-signedOut')).toHaveTextContent(copy.signedOut);
  });

  it('returns to the choice when the server refuses the content of the file', async () => {
    mocks.confirm.mockResolvedValueOnce({
      success: false,
      error: 'evidence_content_mismatch',
      status: 400,
    });
    page();
    const user = await toCheck();
    await user.click(button(copy.send));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      evidence.evidence.fileUpload.contentMismatch
    );
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(copy.title);
  });

  it('warns before the browser leaves with an unsent file, and not after it was received', async () => {
    const leave = () => {
      const event = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    };
    page();
    expect(leave()).toBe(false);
    const user = await toCheck();
    expect(leave()).toBe(true);
    await user.click(button(copy.send));
    await waitFor(() => expect(mocks.replace).toHaveBeenCalledOnce());
    expect(leave()).toBe(false);
  });
});

describe('account change with a chosen file', () => {
  afterEach(() => {
    cleanup();
    window.localStorage.clear();
    document.documentElement.removeAttribute('data-account-tab-leaving');
    vi.unstubAllGlobals();
  });

  it.each([
    ['same person keeps the file and the unload warning', false],
    ['different account hides the file and leaves without an unload warning', true],
  ])('%s', async (_name, changed) => {
    const viewer = 'a'.repeat(24);
    const current = changed ? 'b'.repeat(24) : viewer;
    const unloadWarned = () => {
      const event = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    };
    const replace = vi.fn(() => expect(unloadWarned()).toBe(false));
    vi.stubGlobal('location', { replace, hash: '' });
    const fetchViewer = vi.fn(() =>
      Promise.resolve(
        new Response(`<div data-viewer="${current}"></div>`, {
          headers: { 'content-type': 'text/html' },
        })
      )
    );
    vi.stubGlobal('fetch', fetchViewer);
    window.localStorage.setItem(ACCOUNT_TAB_MARKER, viewer);
    render(
      <NextIntlClientProvider locale="sq" messages={common}>
        <QueryClientProvider client={new QueryClient()}>
          <AccountTabGuard viewer={viewer} landing="/sq">
            {element(open)}
          </AccountTabGuard>
        </QueryClientProvider>
      </NextIntlClientProvider>
    );
    await toCheck();
    expect(unloadWarned()).toBe(true);
    const file = screen.getByText('preventivi.pdf');
    window.localStorage.setItem(ACCOUNT_TAB_MARKER, current);
    await act(() =>
      Promise.resolve(fireEvent(window, new StorageEvent('storage', { key: ACCOUNT_TAB_MARKER })))
    );
    expect(fetchViewer).toHaveBeenCalledOnce();
    if (changed) {
      expect(replace).toHaveBeenCalledExactlyOnceWith('/sq/dashboard');
      expect(file).not.toBeVisible();
      expect(unloadWarned()).toBe(false);
    } else {
      expect(replace).not.toHaveBeenCalled();
      expect(file).toBeVisible();
      expect(unloadWarned()).toBe(true);
    }
  });
});
