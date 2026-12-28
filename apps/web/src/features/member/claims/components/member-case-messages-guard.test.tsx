import {
  getMessagesForClaim,
  markMessagesAsRead,
  type MessageWithSender,
} from '@/actions/messages';
import { AccountTabGuard } from '@/components/shell/account-tab-guard';
import { ACCOUNT_TAB_MARKER } from '@/lib/account-tab-browser';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemberCaseMessages } from './member-case-messages';
import { ClaimSectionScope } from './member-claim-section';

vi.mock('@/actions/messages', () => ({
  getMessagesForClaim: vi.fn(),
  markMessagesAsRead: vi.fn(),
  sendMessage: vi.fn(),
}));
vi.mock('next-intl', () => ({
  useLocale: () => 'sq',
  useTranslations: () => (key: string) => key,
}));

const get = vi.mocked(getMessagesForClaim);
const read = vi.mocked(markMessagesAsRead);
const fetchViewer = vi.fn<typeof fetch>();
const replace = vi.fn();
const viewer = 'a'.repeat(24);
const fragment = 'member-claim-detail-messaging';
const reply: MessageWithSender = {
  id: 'first',
  claimId: 'case-a',
  senderId: 'staff',
  content: 'Public reply',
  isInternal: false,
  readAt: null,
  createdAt: new Date('2026-09-27T10:00:00Z'),
  sender: { id: 'staff', name: 'Case team', role: 'staff', image: null },
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => (resolve = done));
  return { promise, resolve };
}

function viewerResponse(present = viewer) {
  return new Response(`<div data-viewer="${present}"></div>`, {
    headers: { 'content-type': 'text/html' },
  });
}

function renderGuardedConversation() {
  const sectionRef = createRef<HTMLElement>();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <AccountTabGuard viewer={viewer} landing="/sq">
        <ClaimSectionScope>
          <MemberCaseMessages
            claimId="case-a"
            currentUser={{ id: 'member' }}
            disclosure={{ id: fragment, label: 'Conversation', sectionRef }}
          />
        </ClaimSectionScope>
      </AccountTabGuard>
    </QueryClientProvider>
  );
  const section = screen.getByTestId(fragment);
  section.scrollIntoView = vi.fn();
  return section;
}

/** Runs one step and lets the promises behind it finish. */
const settle = (step: () => unknown) =>
  act(() => {
    step();
    return Promise.resolve();
  });

describe('member case receipts under the account tab guard', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubGlobal('fetch', fetchViewer);
    vi.stubGlobal('location', { hash: `#${fragment}`, replace });
    get.mockResolvedValue({ success: true, messages: [reply] });
    read.mockResolvedValue({ success: true });
  });

  afterEach(() => {
    cleanup();
    window.localStorage.removeItem(ACCOUNT_TAB_MARKER);
    delete document.documentElement.dataset.accountTabLeaving;
    vi.unstubAllGlobals();
  });

  it.each(['first check', 'Retry'])('waits for the guard to release on %s', async release => {
    const check = deferred<Response>();
    fetchViewer.mockReturnValueOnce(check.promise);
    const section = renderGuardedConversation();
    expect(section.closest('details')).toHaveAttribute('open');
    expect(await screen.findByText(reply.content)).not.toBeVisible();
    expect(section.closest('[hidden][inert]')).not.toBeNull();
    expect(window.localStorage.getItem(ACCOUNT_TAB_MARKER)).toBeNull();
    expect(read).not.toHaveBeenCalled();

    if (release === 'Retry') {
      const retryCheck = deferred<Response>();
      fetchViewer.mockReturnValueOnce(retryCheck.promise);
      await settle(() => check.resolve(new Response(null, { status: 503 })));
      const retry = screen.getByRole('button', { name: 'tryAgain' });
      expect(retry).toBeVisible();
      expect(section).not.toBeVisible();
      expect(read).not.toHaveBeenCalled();
      fireEvent.click(retry);
      expect(read).not.toHaveBeenCalled();
      await settle(() => retryCheck.resolve(viewerResponse()));
    } else {
      await settle(() => check.resolve(viewerResponse()));
    }

    expect(section).toBeVisible();
    expect(read.mock.calls).toEqual([[['first']]]);
    expect(get).toHaveBeenCalledOnce();
  });

  it('never acknowledges a reply when the guard confirms a different account', async () => {
    const check = deferred<Response>();
    fetchViewer.mockReturnValueOnce(check.promise);
    const section = renderGuardedConversation();
    expect(await screen.findByText(reply.content)).not.toBeVisible();
    await settle(() => check.resolve(viewerResponse('b'.repeat(24))));
    expect(replace).toHaveBeenCalledExactlyOnceWith('/sq/dashboard');
    expect(section).not.toBeInTheDocument();
    expect(read).not.toHaveBeenCalled();
  });

  it('rechecks a queued receipt when the guard conceals the page during restoration', async () => {
    vi.stubGlobal('location', { hash: '', replace });
    window.localStorage.setItem(ACCOUNT_TAB_MARKER, viewer);
    const first = deferred<Awaited<ReturnType<typeof markMessagesAsRead>>>();
    read.mockReturnValueOnce(first.promise);
    const section = renderGuardedConversation();
    fireEvent.click(screen.getByText('Conversation'));
    await waitFor(() => expect(read.mock.calls).toEqual([[['first']]]));

    get.mockResolvedValue({
      success: true,
      messages: [reply, { ...reply, id: 'second', content: 'Later reply' }],
    });
    fireEvent.click(screen.getByRole('button', { name: 'member.refresh' }));
    expect(await screen.findByText('Later reply')).toBeVisible();
    expect(read).toHaveBeenCalledOnce();

    const restoration = deferred<Response>();
    fetchViewer.mockReturnValueOnce(restoration.promise);
    fireEvent(window, new PageTransitionEvent('pageshow', { persisted: true }));
    expect(section.closest('[hidden][inert]')).not.toBeNull();
    await settle(() => first.resolve({ success: true }));
    expect(read.mock.calls).toEqual([[['first']]]);

    await settle(() => restoration.resolve(viewerResponse()));
    expect(section).toBeVisible();
    expect(read.mock.calls).toEqual([[['first']], [['second']]]);
  });

  it('sends one receipt when several checks wait for the one in flight', async () => {
    vi.stubGlobal('location', { hash: '', replace });
    window.localStorage.setItem(ACCOUNT_TAB_MARKER, viewer);
    const first = deferred<Awaited<ReturnType<typeof markMessagesAsRead>>>();
    const second = deferred<Awaited<ReturnType<typeof markMessagesAsRead>>>();
    read.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    renderGuardedConversation();
    fireEvent.click(screen.getByText('Conversation'));
    await waitFor(() => expect(read.mock.calls).toEqual([[['first']]]));

    get.mockResolvedValue({
      success: true,
      messages: [reply, { ...reply, id: 'second', content: 'Later reply' }],
    });
    fireEvent.click(screen.getByRole('button', { name: 'member.refresh' }));
    expect(await screen.findByText('Later reply')).toBeVisible();
    fireEvent(document, new Event('visibilitychange'));
    fireEvent(document, new Event('visibilitychange'));
    expect(read).toHaveBeenCalledOnce();

    await settle(() => first.resolve({ success: true }));
    await settle(() => second.resolve({ success: true }));
    expect(read.mock.calls).toEqual([[['first']], [['second']]]);
  });

  it('waits for every hidden or inert ancestor of a standalone panel', async () => {
    render(
      <div data-testid="hidden-parent" hidden>
        <div data-testid="inert-parent" inert>
          <MemberCaseMessages claimId="case-a" currentUser={{ id: 'member' }} />
        </div>
      </div>
    );
    expect(await screen.findByText(reply.content)).not.toBeVisible();
    expect(read).not.toHaveBeenCalled();
    await settle(() => screen.getByTestId('hidden-parent').removeAttribute('hidden'));
    expect(read).not.toHaveBeenCalled();
    await settle(() => screen.getByTestId('inert-parent').removeAttribute('inert'));
    expect(read.mock.calls).toEqual([[['first']]]);
  });
});
