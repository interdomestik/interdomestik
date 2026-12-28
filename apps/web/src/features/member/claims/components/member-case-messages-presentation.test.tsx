import {
  getMessagesForClaim,
  markMessagesAsRead,
  type MessageWithSender,
} from '@/actions/messages';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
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
const message = (patch: Partial<MessageWithSender> = {}): MessageWithSender => ({
  id: 'message',
  claimId: 'case-a',
  senderId: 'staff',
  content: 'Public reply',
  isInternal: false,
  readAt: null,
  createdAt: new Date('2026-09-27T10:00:00Z'),
  sender: { id: 'staff', name: 'Case team', role: 'staff', image: null },
  ...patch,
});

function renderConversation() {
  const disclosure = {
    id: 'messages',
    label: 'Conversation',
    sectionRef: createRef<HTMLElement>(),
  };
  const panel = (userId: string) => (
    <MemberCaseMessages claimId="case-a" currentUser={{ id: userId }} disclosure={disclosure} />
  );
  const view = render(panel('member'));
  const summary = screen.getByText('Conversation').closest('summary')!;
  return {
    summary,
    toggle: () => userEvent.click(summary),
    switchMember: () => view.rerender(panel('other-member')),
  };
}

/** Runs one step and lets the promises behind it finish. */
const settle = (step: () => unknown) =>
  act(() => {
    step();
    return Promise.resolve();
  });

describe('member case messages presentation', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    read.mockResolvedValue({ success: true });
  });

  it('names the panel with a level-two heading and marks own messages apart', async () => {
    get.mockResolvedValue({
      success: true,
      messages: [
        message({ id: 'own', senderId: 'member', content: 'Mine', readAt: new Date() }),
        message(),
      ],
    });
    render(<MemberCaseMessages claimId="case-a" currentUser={{ id: 'member' }} />);

    expect(screen.getByRole('heading', { level: 2, name: 'title' })).toBeInTheDocument();
    const own = (await screen.findByText('Mine')).closest('li');
    const staff = screen.getByText('Public reply').closest('li');
    expect(own).toHaveClass('bg-[hsl(var(--primary-soft))]');
    const metadata = own?.querySelector('time')?.parentElement;
    expect(metadata).toHaveClass('text-muted-foreground', 'dark:text-muted-100');
    expect(screen.getByText('member.read').parentElement).toBe(metadata);
    expect(staff).not.toHaveClass('bg-[hsl(var(--primary-soft))]');
    expect(staff).toHaveTextContent('Case team');
  });

  it('shows the public reply with its sender and timestamp after refresh', async () => {
    const content = 'Ќе го провериме записникот.\nСледува процена на штетата.';
    get.mockResolvedValueOnce({ success: true, messages: [] }).mockResolvedValueOnce({
      success: true,
      messages: [
        message({ content }),
        message({ id: 'note', isInternal: true, content: 'Internal note' }),
      ],
    });
    render(<MemberCaseMessages claimId="case-a" currentUser={{ id: 'member' }} />);
    await screen.findByText('empty.title');
    fireEvent.click(screen.getByRole('button', { name: 'member.refresh' }));
    const item = (await screen.findByText('Case team')).closest('li');
    expect(item?.querySelector('time')).toHaveAttribute('datetime', '2026-09-27T10:00:00.000Z');
    expect(item).toHaveClass('bg-card');
    expect(item?.querySelector('time')?.parentElement).toHaveClass('dark:text-muted-100');
    expect(item?.querySelector('p')?.textContent).toBe(content);
    expect(screen.queryByText('Internal note')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'member.refresh' })).toBeEnabled();
  });

  it('shows the empty state as a bordered note only after the load settles', async () => {
    let settle!: (value: Awaited<ReturnType<typeof getMessagesForClaim>>) => void;
    get.mockReturnValue(new Promise(resolve => (settle = resolve)));
    render(<MemberCaseMessages claimId="case-a" currentUser={{ id: 'member' }} />);

    expect(await screen.findByText('member.loading')).toBeInTheDocument();
    expect(screen.queryByText('empty.title')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'member.refresh' })).toBeDisabled();

    act(() => settle({ success: true, messages: [] }));
    const title = await screen.findByText('empty.title');
    expect(title).toHaveClass('font-semibold');
    expect(title.parentElement).toHaveClass('border-dashed');
    expect(screen.getByText('empty.description')).toBeInTheDocument();
    expect(screen.getByRole('textbox')).toHaveClass('dark:placeholder:text-muted-100');
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
    expect(screen.queryByText('member.loading')).not.toBeInTheDocument();
  });

  it('gives the outlined refresh action theme-aware text instead of the slate variant', async () => {
    get.mockResolvedValue({ success: true, messages: [] });
    render(<MemberCaseMessages claimId="case-a" currentUser={{ id: 'member' }} />);

    const refresh = await screen.findByRole('button', { name: 'member.refresh' });
    expect(refresh).toHaveClass(
      'text-[hsl(var(--primary))]',
      'hover:bg-[hsl(var(--primary-soft))]'
    );
    expect(refresh).not.toHaveClass('text-slate-900');
    expect(refresh).not.toHaveClass('hover:bg-slate-100');
  });

  it('keeps the notice through two closed polls and marks just the shown unread replies on opening', async () => {
    vi.useFakeTimers();
    try {
      get.mockResolvedValue({
        success: true,
        messages: [
          message(),
          message({ id: 'second', content: 'Second reply' }),
          message({ id: 'internal', isInternal: true, content: 'Internal' }),
          message({ id: 'other-case', claimId: 'case-b', content: 'Other case' }),
          message({ id: 'own', senderId: 'member', content: 'Own message' }),
          message({ id: 'already-read', readAt: new Date(), content: 'Read reply' }),
        ],
      });
      const { summary } = renderConversation();
      await act(() => Promise.resolve());
      expect(summary.closest('details')).not.toHaveAttribute('open');
      for (let poll = 0; poll < 2; poll++) {
        expect(within(summary).getByText('newMessage')).toBeVisible();
        expect(read).not.toHaveBeenCalled();
        await settle(() => vi.advanceTimersByTime(30_000));
      }
      expect(get).toHaveBeenCalledTimes(3);
      expect(within(summary).getByText('newMessage')).toBeVisible();
      expect(read).not.toHaveBeenCalled();

      fireEvent.click(summary);
      await settle(() => vi.advanceTimersByTime(1));
      expect(screen.getByText('Public reply')).toBeVisible();
      expect(screen.getByText('Second reply')).toBeVisible();
      expect(screen.queryByText('Internal')).not.toBeInTheDocument();
      expect(screen.queryByText('Other case')).not.toBeInTheDocument();
      expect(within(summary).queryByText('newMessage')).not.toBeInTheDocument();
      expect(read.mock.calls).toEqual([[['message', 'second']]]);
      expect(get).toHaveBeenCalledTimes(3);
    } finally {
      vi.useRealTimers();
    }
  });

  it('waits for an in-flight mark and acknowledges a new reply without sending the first again', async () => {
    let finish!: (value: Awaited<ReturnType<typeof markMessagesAsRead>>) => void;
    read.mockReturnValueOnce(new Promise(resolve => (finish = resolve)));
    get.mockResolvedValue({ success: true, messages: [message()] });
    const { toggle } = renderConversation();
    await toggle();
    await waitFor(() => expect(read).toHaveBeenCalledWith(['message']));

    get.mockResolvedValue({
      success: true,
      messages: [message(), message({ id: 'later', content: 'New reply' })],
    });
    fireEvent.click(screen.getByRole('button', { name: 'member.refresh' }));
    expect(await screen.findByText('New reply')).toBeVisible();
    expect(read).toHaveBeenCalledTimes(1);
    await settle(() => finish({ success: true }));
    expect(read.mock.calls).toEqual([[['message']], [['later']]]);
    await toggle();
    await toggle();
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('does not acknowledge an open-row reply that arrives while the page is hidden', async () => {
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    try {
      let finish!: (value: Awaited<ReturnType<typeof getMessagesForClaim>>) => void;
      get.mockResolvedValueOnce({ success: true, messages: [] });
      get.mockReturnValueOnce(new Promise(resolve => (finish = resolve)));
      const { toggle } = renderConversation();
      await toggle();
      await screen.findByText('empty.title');
      fireEvent.click(screen.getByRole('button', { name: 'member.refresh' }));
      visibility.mockReturnValue('hidden');
      fireEvent(document, new Event('visibilitychange'));
      await settle(() => finish({ success: true, messages: [message()] }));
      expect(screen.getByText('Public reply')).toBeVisible();
      expect(read).not.toHaveBeenCalled();

      visibility.mockReturnValue('visible');
      fireEvent(document, new Event('visibilitychange'));
      await waitFor(() => expect(read.mock.calls).toEqual([[['message']]]));
    } finally {
      visibility.mockRestore();
    }
  });

  it.each(['reopening', 'refreshing'] as const)(
    'shows a failed mark and retries on %s',
    async retry => {
      get.mockResolvedValue({ success: true, messages: [message()] });
      read.mockResolvedValueOnce({ success: false, error: 'denied' });
      const { toggle } = renderConversation();
      await toggle();
      expect(await screen.findByRole('alert')).toHaveTextContent('member.readError');
      expect(screen.getByText('Public reply')).toBeVisible();
      expect(read).toHaveBeenCalledTimes(1);

      if (retry === 'reopening') {
        await toggle();
        await toggle();
      } else {
        fireEvent.click(screen.getByRole('button', { name: 'retry' }));
      }
      await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
      expect(read.mock.calls).toEqual([[['message']], [['message']]]);
    }
  );

  it('drops a queued receipt when the panel changes person on the same case', async () => {
    let finish!: (value: Awaited<ReturnType<typeof markMessagesAsRead>>) => void;
    read.mockReturnValueOnce(new Promise(resolve => (finish = resolve)));
    get.mockResolvedValue({ success: true, messages: [message()] });
    const { toggle, switchMember } = renderConversation();
    await toggle();
    await waitFor(() => expect(read).toHaveBeenCalledWith(['message']));

    get.mockResolvedValue({
      success: true,
      messages: [message({ id: 'queued', content: 'Queued' })],
    });
    fireEvent.click(screen.getByRole('button', { name: 'member.refresh' }));
    expect(await screen.findByText('Queued')).toBeVisible();
    get.mockResolvedValue({ success: true, messages: [] });
    switchMember();
    await settle(() => finish({ success: true }));
    expect(screen.queryByText('Queued')).not.toBeInTheDocument();
    expect(read.mock.calls).toEqual([[['message']]]);
  });

  it('still marks on load without a disclosure', async () => {
    get.mockResolvedValue({ success: true, messages: [message()] });
    render(<MemberCaseMessages claimId="case-a" currentUser={{ id: 'member' }} />);
    expect(await screen.findByText('Public reply')).toBeVisible();
    expect(read.mock.calls).toEqual([[['message']]]);
  });

  it('gives send a 56px target and refresh a 44px target at every width', async () => {
    get.mockResolvedValue({ success: true, messages: [] });
    render(<MemberCaseMessages claimId="case-a" currentUser={{ id: 'member' }} />);
    expect(await screen.findByTestId('send-message-button')).toHaveClass(
      'min-h-14',
      '[@media(any-pointer:coarse)]:min-h-14'
    );
    expect(screen.getByRole('button', { name: 'member.refresh' })).toHaveClass('min-h-11');
    expect(screen.getByTestId('send-message-button')).not.toHaveClass('sm:h-10');
  });
});
