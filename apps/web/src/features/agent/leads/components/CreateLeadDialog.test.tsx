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
    expect(screen.queryByTestId('lead-form-company')).toBeNull();
    fireEvent.click(screen.getByTestId('lead-form-kind-company'));
    expect(screen.getByTestId('lead-form-company')).toBeRequired();
    expect(screen.getByTestId('lead-form-notice')).toHaveTextContent('notice.company');
  });

  it('sends the confirmed lead, and a resubmission after a refusal with a new key', async () => {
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
    expect(second?.[1]).toEqual(expect.any(String));
    expect(second?.[1]).not.toBe(first?.[1]);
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

  it('lets a contact edited after a lost answer be saved with its own key', async () => {
    hoisted.createLeadAction
      .mockRejectedValueOnce(new Error('transport failed'))
      .mockResolvedValueOnce({ success: false, code: 'IDEMPOTENCY_KEY_REUSED' });
    openAndFill();
    fireEvent.click(screen.getByTestId('lead-form-consent'));
    submit();
    await waitFor(() => expect(hoisted.toastError).toHaveBeenCalledTimes(1));

    fireEvent.change(screen.getByTestId('lead-form-email'), {
      target: { value: 'other@example.test' },
    });
    submit();
    await waitFor(() => expect(hoisted.toastError).toHaveBeenCalledTimes(2));
    expect(hoisted.toastError).toHaveBeenLastCalledWith('errors.unconfirmed');

    submit();
    await waitFor(() => expect(hoisted.refresh).toHaveBeenCalledOnce());
    const keys = hoisted.createLeadAction.mock.calls.map(call => call[1]);
    expect(keys[1]).toBe(keys[0]);
    expect(keys[2]).not.toBe(keys[1]);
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

    expect(screen.getByTestId('lead-form-email')).toBeDisabled();
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(screen.getByTestId('create-lead-form')).toBeInTheDocument();

    finish({ success: true });
    await waitFor(() => expect(screen.queryByTestId('create-lead-form')).not.toBeInTheDocument());
    expect(hoisted.refresh).toHaveBeenCalledOnce();
  });
});
