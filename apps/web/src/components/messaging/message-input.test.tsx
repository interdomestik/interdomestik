import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MessageInput } from './message-input';

// Mock sendMessage action removed as it's no longer used directly

// Mock next-intl
vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => {
    const translations: Record<string, string> = {
      placeholder: 'Type your message...',
      internalNote: 'Internal note',
      internalNoteLabel: 'Internal note (only visible to staff)',
      shortcut: 'Press Ctrl+Enter to send',
      sent: 'Message sent',
      sendError: 'Failed to send message',
      publicAudience: 'Visible to the member and the case team.',
      'member.send': 'Send message',
    };
    return translations[key] || key;
  },
}));

// Mock sonner toast
vi.mock('sonner', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

describe('MessageInput', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders correctly for regular users', () => {
    const onSendMessage = vi.fn();
    render(<MessageInput onSendMessage={onSendMessage} />);

    expect(screen.getByTestId('message-input')).toBeInTheDocument();
    expect(screen.getByTestId('send-message-button')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Type your message...')).toBeInTheDocument();
    expect(screen.getByText('Press Ctrl+Enter to send')).toBeInTheDocument();
    // Internal note toggle should not be visible for non-agents
    expect(screen.queryByTestId('internal-note-toggle')).not.toBeInTheDocument();
  });

  it('renders internal note toggle for agents', () => {
    const onSendMessage = vi.fn();
    render(<MessageInput isAgent={true} allowInternal={true} onSendMessage={onSendMessage} />);

    expect(screen.getByTestId('internal-note-toggle')).toBeInTheDocument();
    expect(screen.getByText('Internal note (only visible to staff)')).toBeInTheDocument();
  });

  it('disables send button when message is empty', () => {
    const onSendMessage = vi.fn();
    render(<MessageInput onSendMessage={onSendMessage} />);

    const sendButton = screen.getByTestId('send-message-button');
    expect(sendButton).toBeDisabled();
  });

  it('enables send button when message has content', () => {
    const onSendMessage = vi.fn();
    render(<MessageInput onSendMessage={onSendMessage} />);

    const input = screen.getByTestId('message-input');
    fireEvent.change(input, { target: { value: 'Hello' } });

    const sendButton = screen.getByTestId('send-message-button');
    expect(sendButton).not.toBeDisabled();
  });

  it('sends message on form submit', async () => {
    const onSendMessage = vi.fn().mockResolvedValue(true);

    render(<MessageInput onSendMessage={onSendMessage} />);

    const input = screen.getByTestId('message-input');
    fireEvent.change(input, { target: { value: 'Hello world' } });

    const sendButton = screen.getByTestId('send-message-button');
    fireEvent.click(sendButton);

    await waitFor(() => {
      expect(onSendMessage).toHaveBeenCalledWith('Hello world', false, expect.any(String));
    });
  });

  it('sends internal note when toggle is checked', async () => {
    const onSendMessage = vi.fn().mockResolvedValue(true);

    render(<MessageInput isAgent={true} allowInternal={true} onSendMessage={onSendMessage} />);

    const input = screen.getByTestId('message-input');
    fireEvent.change(input, { target: { value: 'Internal note content' } });

    const toggle = screen.getByTestId('internal-note-toggle');
    fireEvent.click(toggle);

    const sendButton = screen.getByTestId('send-message-button');
    fireEvent.click(sendButton);

    await waitFor(() => {
      expect(onSendMessage).toHaveBeenCalledWith('Internal note content', true, expect.any(String));
    });
  });

  it.each([
    ['I dukshëm për anëtarin', 'Shënim i brendshëm · Vetëm për stafin'],
    ['Видливо за членот', 'Внатрешна белешка · Само за персоналот'],
  ])('shows only the active audience, starting with %s', (visible, internal) => {
    render(
      <MessageInput
        allowInternal
        audienceGuidance={{ public: visible, internal }}
        onSendMessage={vi.fn()}
      />
    );
    const input = screen.getByTestId('message-input');
    const toggle = screen.getByTestId('internal-note-toggle');
    expect(screen.queryByText(internal)).not.toBeInTheDocument();
    expect(input).toHaveAccessibleDescription(visible);
    fireEvent.click(toggle);
    expect(screen.getByTestId('staff-claim-internal-note-guidance')).toHaveTextContent(internal);
    expect(input).toHaveAccessibleDescription(internal);
    expect(screen.queryByText(visible)).not.toBeInTheDocument();
    fireEvent.click(toggle);
    expect(input).toHaveAccessibleDescription(visible);
    expect(screen.queryByText(internal)).not.toBeInTheDocument();
  });

  it('keeps a failed note private on retry and returns to a public reply only on success', async () => {
    const send = vi.fn().mockResolvedValue(true).mockResolvedValueOnce(false);
    render(<MessageInput allowInternal onSendMessage={send} />);
    const input = screen.getByTestId('message-input');
    const button = screen.getByTestId('send-message-button');
    const toggle = screen.getByTestId('internal-note-toggle');
    expect(input).toHaveAccessibleDescription('Visible to the member and the case team.');
    expect(button).toHaveTextContent('Send message');
    fireEvent.click(toggle);
    expect(button).not.toHaveAttribute('aria-describedby');
    expect(button).toHaveAccessibleName('Send message · Internal note');
    expect(input).toHaveAccessibleName('Type your message... · Internal note');
    expect(screen.queryByTestId('messaging-public-audience')).not.toBeInTheDocument();
    fireEvent.change(input, { target: { value: 'Office note' } });
    fireEvent.click(button);
    await screen.findByTestId('message-inline-error');
    expect(toggle).toHaveAttribute('aria-checked', 'true');
    expect(input).toHaveValue('Office note');
    fireEvent.click(button);
    await waitFor(() => expect(input).toHaveValue(''));
    expect(send).toHaveBeenCalledTimes(2);
    expect(send).toHaveBeenNthCalledWith(1, 'Office note', true, expect.any(String));
    expect(send.mock.calls[1]).toEqual(send.mock.calls[0]);
    expect(toggle).toHaveAttribute('aria-checked', 'false');
    expect(input).toHaveAccessibleDescription('Visible to the member and the case team.');
    fireEvent.change(input, { target: { value: 'P3 will review the case.' } });
    fireEvent.keyDown(input, { key: 'Enter', ctrlKey: true });
    await waitFor(() => expect(input).toHaveValue(''));
    expect(send).toHaveBeenLastCalledWith('P3 will review the case.', false, expect.any(String));
  });

  it('keeps the dedicated internal composer private even when its audience is unchecked', async () => {
    const send = vi.fn().mockResolvedValue(true);
    const { container } = render(
      <MessageInput audience="internal" allowInternal onSendMessage={send} />
    );
    const input = screen.getByTestId('message-input');
    const toggle = screen.getByTestId('internal-note-toggle');
    fireEvent.change(input, { target: { value: 'Office note' } });
    expect(input).toHaveAccessibleDescription('Internal note');
    expect(screen.queryByTestId('messaging-public-audience')).not.toBeInTheDocument();
    fireEvent.keyDown(input, { key: 'Enter', ctrlKey: true });
    expect(send).not.toHaveBeenCalled();
    expect(container.querySelectorAll('input[type="checkbox"]')).toHaveLength(1);
    const label = screen.getByText('Internal note (only visible to staff)');
    expect(label).toHaveClass('min-h-11', 'min-w-11');
    fireEvent.click(label);
    expect(toggle).toBeChecked();
    fireEvent.keyDown(input, { key: 'Enter', ctrlKey: true });
    await waitFor(() => expect(input).toHaveValue(''));
    expect(send).toHaveBeenCalledExactlyOnceWith('Office note', true, expect.any(String));
  });

  it('clears input after successful send', async () => {
    const onSendMessage = vi.fn().mockResolvedValue(true);

    render(<MessageInput onSendMessage={onSendMessage} />);

    const input = screen.getByTestId('message-input') as HTMLTextAreaElement;
    fireEvent.change(input, { target: { value: 'Hello' } });
    expect(input.value).toBe('Hello');

    const sendButton = screen.getByTestId('send-message-button');
    fireEvent.click(sendButton);

    await waitFor(() => {
      expect(input.value).toBe('');
    });
  });

  it('does not send whitespace-only messages', () => {
    const onSendMessage = vi.fn();
    render(<MessageInput onSendMessage={onSendMessage} />);

    const input = screen.getByTestId('message-input');
    fireEvent.change(input, { target: { value: '   ' } });

    const sendButton = screen.getByTestId('send-message-button');
    expect(sendButton).toBeDisabled();
  });

  it('shows an internal-capable case-team writer the audience of the message being composed', () => {
    render(<MessageInput onSendMessage={vi.fn()} allowInternal isAgent />);

    expect(screen.getByTestId('messaging-public-audience')).toHaveTextContent(
      'Visible to the member and the case team.'
    );
    fireEvent.click(screen.getByTestId('internal-note-toggle'));
    expect(screen.queryByTestId('messaging-public-audience')).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId('internal-note-toggle'));
    expect(screen.getByTestId('messaging-public-audience')).toBeInTheDocument();
  });

  it('names the icon-only send button and gives it a 44px phone target', () => {
    render(<MessageInput onSendMessage={vi.fn()} />);

    const send = screen.getByRole('button', { name: 'Send message' });
    expect(send).toHaveAttribute('data-testid', 'send-message-button');
    expect(send).toHaveClass('h-11', 'w-11', 'sm:h-10', 'sm:w-10');
  });

  it('gives the internal-note checkbox and its label a 44px hit area', () => {
    render(<MessageInput onSendMessage={vi.fn()} allowInternal isAgent />);

    expect(screen.getByTestId('internal-note-row')).toHaveClass('min-h-11', 'items-center');
    expect(screen.getByTestId('internal-note-toggle')).toHaveClass('after:-inset-3.5');
    expect(screen.getByText('Internal note (only visible to staff)')).toHaveClass(
      'min-h-11',
      'flex-1'
    );
    expect(
      screen.getByRole('checkbox', { name: 'Internal note (only visible to staff)' })
    ).toBeInTheDocument();
  });

  it('toggles the internal note exactly once from the label or the checkbox', () => {
    render(<MessageInput onSendMessage={vi.fn()} allowInternal isAgent />);
    const checkbox = screen.getByRole('checkbox', {
      name: 'Internal note (only visible to staff)',
    });

    fireEvent.click(screen.getByText('Internal note (only visible to staff)'));
    expect(checkbox).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(checkbox);
    expect(checkbox).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByTestId('send-message-button')).toBeInTheDocument();
  });

  it('leaves the audience notice to the panel when there is no internal toggle', () => {
    render(<MessageInput onSendMessage={vi.fn()} isAgent />);

    expect(screen.queryByTestId('messaging-public-audience')).not.toBeInTheDocument();
  });
});
