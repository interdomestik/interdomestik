import {
  getMessagesForClaim,
  markMessagesAsRead,
  type MessageWithSender,
} from '@/actions/messages';
import { act, fireEvent, render, screen } from '@testing-library/react';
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

describe('member case messages presentation', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(markMessagesAsRead).mockResolvedValue({ success: true });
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
});
