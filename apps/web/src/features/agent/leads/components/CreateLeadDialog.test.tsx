import deMessages from '@/messages/de/agent.json';
import enMessages from '@/messages/en/agent.json';
import mkMessages from '@/messages/mk/agent.json';
import sqMessages from '@/messages/sq/agent.json';
import srMessages from '@/messages/sr/agent.json';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const hoisted = vi.hoisted(() => ({
  createLeadAction: vi.fn(),
  refresh: vi.fn(),
  toastError: vi.fn(),
  toastSuccess: vi.fn(),
}));

vi.mock('@/actions/leads/create', () => ({ createLeadAction: hoisted.createLeadAction }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: hoisted.refresh }) }));
const locale = vi.hoisted(() => ({ current: null as string | null }));
const notices = {
  de: deMessages.agent.leads_pro.create.notice.body,
  en: enMessages.agent.leads_pro.create.notice.body,
  mk: mkMessages.agent.leads_pro.create.notice.body,
  sq: sqMessages.agent.leads_pro.create.notice.body,
  sr: srMessages.agent.leads_pro.create.notice.body,
} as const;

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) =>
    key === 'notice.body' && locale.current ? notices[locale.current as keyof typeof notices] : key,
}));
vi.mock('sonner', () => ({
  toast: { error: hoisted.toastError, success: hoisted.toastSuccess },
}));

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

describe('CreateLeadDialog', () => {
  it.each(['sq', 'en', 'sr', 'mk', 'de'] as const)(
    'shows the privacy request address with the %s notice',
    currentLocale => {
      locale.current = currentLocale;
      openAndFill();
      const notice = screen.getByTestId('lead-form-notice');
      expect(notice).toHaveTextContent(notices[currentLocale]);
      expect(screen.getByRole('link', { name: 'privacy@interdomestik.com' })).toHaveAttribute(
        'href',
        'mailto:privacy@interdomestik.com'
      );
    }
  );

  beforeEach(() => {
    vi.clearAllMocks();
    locale.current = null;
    hoisted.createLeadAction.mockResolvedValue({ success: true, data: { leadId: 'lead_1' } });
  });

  it('keeps submit disabled and sends nothing until the agent confirms the notice', () => {
    openAndFill();
    expect(screen.getByTestId('lead-form-notice')).toHaveTextContent('notice.body');
    expect(screen.getByTestId('lead-form-submit')).toBeDisabled();
    submit();
    expect(hoisted.createLeadAction).not.toHaveBeenCalled();
  });

  it('shows company fields and the company notice only for a company lead', () => {
    openAndFill();
    expect(screen.getByTestId('lead-form-company')).toBeDisabled();
    expect(screen.getByTestId('lead-form-company')).not.toBeVisible();
    fireEvent.click(screen.getByTestId('lead-form-kind-company'));
    expect(screen.getByTestId('lead-form-company')).toBeRequired();
    expect(screen.getByTestId('lead-form-company')).toBeEnabled();
    expect(screen.getByTestId('lead-form-company')).toBeVisible();
    expect(screen.getByTestId('lead-form-notice')).toHaveTextContent('notice.company');
  });

  it('sends the confirmed lead, and the same lead again under the same key', async () => {
    hoisted.createLeadAction.mockResolvedValueOnce({ success: false, code: 'INVALID_PAYLOAD' });
    openAndFill();
    fireEvent.click(screen.getByTestId('lead-form-consent'));
    submit();
    await waitFor(() => expect(hoisted.toastError).toHaveBeenCalledWith('errors.generic'));
    submit();
    await waitFor(() => expect(hoisted.createLeadAction).toHaveBeenCalledTimes(2));

    const [first, second] = hoisted.createLeadAction.mock.calls;
    expect(first?.[0]).toMatchObject({
      leadKind: 'individual',
      email: 'arta@example.com',
      consentConfirmed: true,
      companyName: undefined,
    });
    expect(first?.[1]).toEqual(expect.any(String));
    expect(second?.[1]).toBe(first?.[1]);
    await waitFor(() => expect(hoisted.refresh).toHaveBeenCalled());
  });

  it.each(['FORBIDDEN', 'BRANCH_REQUIRED'])('shows a definite refusal for %s', async code => {
    hoisted.createLeadAction.mockResolvedValueOnce({ success: false, code });
    openAndFill();
    fireEvent.click(screen.getByTestId('lead-form-consent'));
    submit();

    await waitFor(() =>
      expect(hoisted.toastError).toHaveBeenCalledExactlyOnceWith('errors.generic')
    );
    expect(screen.getByTestId('create-lead-form')).toBeInTheDocument();
    expect(hoisted.refresh).not.toHaveBeenCalled();
  });

  it('does not describe an internal server result as a definite refusal', async () => {
    hoisted.createLeadAction.mockResolvedValueOnce({
      success: false,
      code: 'INTERNAL_SERVER_ERROR',
    });
    openAndFill();
    fireEvent.click(screen.getByTestId('lead-form-consent'));
    submit();

    await waitFor(() =>
      expect(hoisted.toastError).toHaveBeenCalledExactlyOnceWith('errors.unconfirmed')
    );
    expect(hoisted.refresh).not.toHaveBeenCalled();

    // The contact may already be saved, so the retry must carry the same request key.
    submit();
    await waitFor(() => expect(hoisted.createLeadAction).toHaveBeenCalledTimes(2));
    const [first, second] = hoisted.createLeadAction.mock.calls;
    expect(second?.[1]).toBe(first?.[1]);
  });

  it('reports an unconfirmed save after a rejected action and retains the request key', async () => {
    let rejectSave!: (error: Error) => void;
    hoisted.createLeadAction.mockReturnValueOnce(
      new Promise((_resolve, reject) => {
        rejectSave = reject;
      })
    );
    openAndFill();
    fireEvent.click(screen.getByTestId('lead-form-consent'));
    submit();
    expect(screen.getByTestId('lead-form-submit')).toBeDisabled();
    submit();
    expect(hoisted.createLeadAction).toHaveBeenCalledTimes(1);

    rejectSave(new Error('transport failed'));
    await waitFor(() =>
      expect(hoisted.toastError).toHaveBeenCalledExactlyOnceWith('errors.unconfirmed')
    );
    expect(screen.getByTestId('lead-form-submit')).toBeEnabled();
    expect(hoisted.refresh).not.toHaveBeenCalled();

    submit();
    const [first, second] = hoisted.createLeadAction.mock.calls;
    expect(first?.[1]).toEqual(expect.any(String));
    expect(second?.[1]).toBe(first?.[1]);
    await waitFor(() => expect(hoisted.refresh).toHaveBeenCalledOnce());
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

  it('keeps the company fields through a change of kind and sends them only for a company', async () => {
    hoisted.createLeadAction.mockResolvedValue({ success: false, code: 'FORBIDDEN' });
    openAndFill();
    fireEvent.click(screen.getByTestId('lead-form-kind-company'));
    fireEvent.change(screen.getByTestId('lead-form-company'), {
      target: { value: 'Demo Sh.p.k.' },
    });
    fireEvent.change(screen.getByTestId('lead-form-team-size'), { target: { value: '11-25' } });
    fireEvent.click(screen.getByTestId('lead-form-kind-individual'));
    fireEvent.click(screen.getByTestId('lead-form-consent'));
    submit();
    await waitFor(() => expect(hoisted.createLeadAction).toHaveBeenCalledOnce());
    expect(hoisted.createLeadAction.mock.calls[0]?.[0]).toMatchObject({
      companyName: undefined,
      teamSize: undefined,
    });
    await waitFor(() => expect(screen.getByTestId('lead-form-email')).toBeEnabled());
    fireEvent.click(screen.getByTestId('lead-form-kind-company'));
    expect(screen.getByTestId('lead-form-company')).toHaveValue('Demo Sh.p.k.');
    expect(screen.getByTestId('lead-form-team-size')).toHaveValue('11-25');
    submit();
    await waitFor(() => expect(hoisted.createLeadAction).toHaveBeenCalledTimes(2));
    expect(hoisted.createLeadAction.mock.calls[1]?.[0]).toMatchObject({
      leadKind: 'company',
      companyName: 'Demo Sh.p.k.',
      teamSize: '11-25',
    });
    await waitFor(() => expect(screen.getByTestId('lead-form-email')).toBeEnabled());
  });

  it('explains a possible duplicate instead of a generic error', async () => {
    hoisted.createLeadAction.mockResolvedValue({ success: false, code: 'POSSIBLE_DUPLICATE' });
    openAndFill();
    fireEvent.click(screen.getByTestId('lead-form-consent'));
    submit();
    await waitFor(() => expect(hoisted.toastError).toHaveBeenCalledWith('errors.duplicate'));

    // The server refers one submission once per key: a repeat must not open a second review.
    submit();
    await waitFor(() => expect(hoisted.createLeadAction).toHaveBeenCalledTimes(2));
    const [first, second] = hoisted.createLeadAction.mock.calls;
    expect(second?.[1]).toBe(first?.[1]);
  });

  it('keeps the form closed to edits and open on screen while the contact is being saved', async () => {
    let finish!: (result: { success: boolean }) => void;
    hoisted.createLeadAction.mockReturnValueOnce(new Promise(resolve => (finish = resolve)));
    openAndFill();
    fireEvent.click(screen.getByTestId('lead-form-consent'));
    submit();

    const form = screen.getByTestId('create-lead-form');
    const fields = form.querySelectorAll('input, select, textarea, button');
    expect(fields.length).toBeGreaterThan(8);
    fields.forEach(field => expect(field).toBeDisabled());
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(screen.getByTestId('create-lead-form')).toBeInTheDocument();

    finish({ success: true });
    await waitFor(() => expect(screen.queryByTestId('create-lead-form')).not.toBeInTheDocument());
    expect(hoisted.refresh).toHaveBeenCalledOnce();
  });
});
