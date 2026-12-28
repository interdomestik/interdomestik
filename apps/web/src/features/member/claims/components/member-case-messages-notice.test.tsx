import {
  getMessagesForClaim,
  markMessagesAsRead,
  type MessageWithSender,
} from '@/actions/messages';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { createRef } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MemberCaseMessages } from './member-case-messages';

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

const settle = (step: () => unknown) =>
  act(() => {
    step();
    return Promise.resolve();
  });

function renderConversation() {
  render(
    <MemberCaseMessages
      claimId="case-a"
      currentUser={{ id: 'member' }}
      disclosure={{ id: 'messages', label: 'Conversation', sectionRef: createRef<HTMLElement>() }}
    />
  );
  const summary = screen.getByText('Conversation').closest('summary')!;
  return {
    toggle: () => settle(() => fireEvent.click(summary)),
    notice: () => within(summary).queryByText('newMessage'),
    status: within(summary),
  };
}

async function startMark() {
  const mark = deferred<Awaited<ReturnType<typeof markMessagesAsRead>>>();
  read.mockReturnValueOnce(mark.promise);
  const row = renderConversation();
  await screen.findByText(reply.content);
  await row.toggle();
  expect(read.mock.calls).toEqual([[['first']]]);
  return {
    ...row,
    finish: (result: Awaited<typeof mark.promise>) => settle(() => mark.resolve(result)),
  };
}

describe('member case new-message notice', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    get.mockResolvedValue({ success: true, messages: [reply] });
  });

  it('1. hides the notice for a closed row with no unread replies', async () => {
    get.mockResolvedValueOnce({ success: true, messages: [{ ...reply, readAt: new Date() }] });
    const row = renderConversation();
    await screen.findByText(reply.content);
    expect(row.notice()).not.toBeInTheDocument();
    expect(read).not.toHaveBeenCalled();
  });

  it('2. shows the notice for a closed row with an unread reply and no mark', async () => {
    const row = renderConversation();
    await screen.findByText(reply.content);
    expect(row.notice()).toBeVisible();
    expect(read).not.toHaveBeenCalled();
  });

  it('3. hides the notice while the row is open and the mark is running', async () => {
    const row = await startMark();
    expect(screen.getByText(reply.content)).toBeVisible();
    expect(row.notice()).not.toBeInTheDocument();
    await row.finish({ success: true });
  });

  it('4. shows the notice if the row closes while the mark is running', async () => {
    const row = await startMark();
    await row.toggle();
    expect(screen.getByText(reply.content)).not.toBeVisible();
    expect(row.notice()).toBeVisible();
    expect(read).toHaveBeenCalledOnce();
    await row.finish({ success: true });
  });

  it('5. clears the notice when a mark succeeds after the row closes (Astra)', async () => {
    const row = await startMark();
    await row.toggle();
    expect(row.notice()).toBeVisible();

    await row.finish({ success: true });
    expect(row.notice()).not.toBeInTheDocument();
    expect(get).toHaveBeenCalledOnce();
    expect(read).toHaveBeenCalledOnce();
  });

  it('6. keeps the notice and offers Retry when a mark fails after the row closes', async () => {
    const row = await startMark();
    await row.toggle();
    await row.finish({ success: false, error: 'denied' });

    expect(row.notice()).toBeVisible();
    expect(row.status.getByText('retry')).toBeVisible();
    expect(read).toHaveBeenCalledOnce();
  });

  it('7. keeps the notice hidden when a mark fails with the row open and visible', async () => {
    const row = await startMark();
    await row.finish({ success: false, error: 'denied' });

    expect(row.notice()).not.toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('member.readError');
    expect(read).toHaveBeenCalledOnce();
  });

  it('8. keeps the notice for a new reply that arrived during the first mark', async () => {
    const row = await startMark();
    get.mockResolvedValueOnce({
      success: true,
      messages: [reply, { ...reply, id: 'second', content: 'Later reply' }],
    });
    fireEvent.click(screen.getByRole('button', { name: 'member.refresh' }));
    await screen.findByText('Later reply');
    await row.toggle();
    await row.finish({ success: true });

    expect(row.notice()).toBeVisible();
    expect(read.mock.calls).toEqual([[['first']]]);
    read.mockResolvedValueOnce({ success: true });
    await row.toggle();
    expect(read.mock.calls).toEqual([[['first']], [['second']]]);
    expect(row.notice()).not.toBeInTheDocument();
  });

  it('9. shows the notice for an open row when the page is concealed', async () => {
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    const refresh = deferred<Awaited<ReturnType<typeof getMessagesForClaim>>>();
    get.mockResolvedValueOnce({ success: true, messages: [] }).mockReturnValueOnce(refresh.promise);
    try {
      const row = renderConversation();
      await row.toggle();
      await screen.findByText('empty.title');
      fireEvent.click(screen.getByRole('button', { name: 'member.refresh' }));
      visibility.mockReturnValue('hidden');
      fireEvent(document, new Event('visibilitychange'));
      await settle(() => refresh.resolve({ success: true, messages: [reply] }));

      expect(row.notice()).toBeInTheDocument();
      expect(read).not.toHaveBeenCalled();
      read.mockResolvedValueOnce({ success: true });
      visibility.mockReturnValue('visible');
      await settle(() => fireEvent(document, new Event('visibilitychange')));
      expect(row.notice()).not.toBeInTheDocument();
      expect(read.mock.calls).toEqual([[['first']]]);
    } finally {
      visibility.mockRestore();
    }
  });

  it('10. ignores a stale refresh for a confirmed reply while the row is closed', async () => {
    const row = await startMark();
    const refresh = deferred<Awaited<ReturnType<typeof getMessagesForClaim>>>();
    get.mockReturnValueOnce(refresh.promise);
    fireEvent.click(screen.getByRole('button', { name: 'member.refresh' }));
    await row.toggle();
    await row.finish({ success: true });
    await settle(() => refresh.resolve({ success: true, messages: [reply] }));

    expect(row.notice()).not.toBeInTheDocument();
    expect(get).toHaveBeenCalledTimes(2);
    expect(read).toHaveBeenCalledOnce();
  });
});
