import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const hoisted = vi.hoisted(() => ({
  createLeadAction: vi.fn(),
  refresh: vi.fn(),
  toastError: vi.fn(),
}));

vi.mock('@/actions/leads/create', () => ({ createLeadAction: hoisted.createLeadAction }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: hoisted.refresh }) }));
vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
vi.mock('sonner', () => ({ toast: { error: hoisted.toastError, success: vi.fn() } }));

import { CreateLeadDialog } from './CreateLeadDialog';

function openAndFill() {
  render(<CreateLeadDialog />);
  fireEvent.click(screen.getByTestId('new-lead-button'));
  fireEvent.change(screen.getByTestId('lead-form-firstname'), { target: { value: 'Arta' } });
  fireEvent.change(screen.getByTestId('lead-form-lastname'), { target: { value: 'Krasniqi' } });
  fireEvent.change(screen.getByTestId('lead-form-email'), {
    target: { value: 'arta@example.com' },
  });
  fireEvent.change(screen.getByTestId('lead-form-phone'), { target: { value: '+38344111222' } });
}

const submit = () => fireEvent.submit(screen.getByTestId('create-lead-form'));

describe('CreateLeadDialog request keys', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    hoisted.createLeadAction.mockResolvedValue({ success: true, data: { leadId: 'lead_1' } });
  });

  // The key belongs to the content: whatever the answer was, equal content goes out under its key
  // and other content under another, also when the first content comes back.
  it.each<readonly [string, () => Promise<unknown>]>([
    ['no answer', () => Promise.reject(new Error('lost'))],
    ...[
      'POSSIBLE_DUPLICATE',
      'INVALID_PAYLOAD',
      'FORBIDDEN',
      'BRANCH_REQUIRED',
      'UNAUTHORIZED',
      'IDEMPOTENCY_KEY_REQUIRED',
      'IDEMPOTENCY_KEY_REUSED',
      'IDEMPOTENCY_IN_PROGRESS',
      'INTERNAL_SERVER_ERROR',
      'SOMETHING_NEW',
    ].map((code): readonly [string, () => Promise<unknown>] => [
      code,
      () => Promise.resolve({ success: false, code }),
    ]),
  ])('keeps one key per content after %s', async (_name, answer) => {
    hoisted.createLeadAction.mockImplementation(answer);
    openAndFill();
    fireEvent.click(screen.getByTestId('lead-form-consent'));
    const phone = screen.getByTestId('lead-form-phone');
    const send = async (value: string, times: number) => {
      await waitFor(() => expect(phone).toBeEnabled());
      fireEvent.change(phone, { target: { value } });
      submit();
      await waitFor(() => expect(hoisted.createLeadAction).toHaveBeenCalledTimes(times));
    };
    await send('+38344111222', 1);
    await send('+38344111222', 2);
    await send('123', 3);
    // The server drops outer spaces, so this is the first contact again.
    await send(' +38344111222 ', 4);

    const [first, again, other, restored] = hoisted.createLeadAction.mock.calls.map(
      call => call[1] as string
    );
    expect(again).toBe(first);
    expect(other).not.toBe(first);
    expect(restored).toBe(first);
    await waitFor(() => expect(phone).toBeEnabled());
  });

  it('names a key the server already used as unconfirmed and saves the edited contact', async () => {
    hoisted.createLeadAction
      .mockRejectedValueOnce(new Error('transport failed'))
      .mockResolvedValueOnce({ success: false, code: 'IDEMPOTENCY_KEY_REUSED' });
    openAndFill();
    fireEvent.click(screen.getByTestId('lead-form-consent'));
    submit();
    await waitFor(() => expect(hoisted.toastError).toHaveBeenCalledTimes(1));
    const email = screen.getByTestId('lead-form-email');
    fireEvent.change(email, { target: { value: 'other@example.test' } });
    submit();
    await waitFor(() => expect(hoisted.toastError).toHaveBeenCalledTimes(2));
    expect(hoisted.toastError).toHaveBeenLastCalledWith('errors.unconfirmed');
    expect(email).toHaveValue('other@example.test');
    submit();
    await waitFor(() => expect(hoisted.refresh).toHaveBeenCalledOnce());
    expect(screen.queryByTestId('create-lead-form')).not.toBeInTheDocument();
  });

  it('gives the next contact its own key after a save and after closing', async () => {
    openAndFill();
    fireEvent.click(screen.getByTestId('lead-form-consent'));
    submit();
    await waitFor(() => expect(screen.queryByTestId('create-lead-form')).not.toBeInTheDocument());
    fireEvent.click(screen.getByTestId('new-lead-button'));
    for (const [field, value] of [
      ['firstname', 'Arta'],
      ['lastname', 'Krasniqi'],
      ['email', 'arta@example.com'],
      ['phone', '+38344111222'],
    ]) {
      fireEvent.change(screen.getByTestId(`lead-form-${field}`), { target: { value } });
    }
    fireEvent.click(screen.getByTestId('lead-form-consent'));
    submit();
    await waitFor(() => expect(hoisted.createLeadAction).toHaveBeenCalledTimes(2));
    const [first, second] = hoisted.createLeadAction.mock.calls;
    expect(second?.[0]).toEqual(first?.[0]);
    expect(second?.[1]).not.toBe(first?.[1]);
  });
});
