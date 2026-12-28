import deMessages from '@/messages/de/agent.json';
import enMessages from '@/messages/en/agent.json';
import mkMessages from '@/messages/mk/agent.json';
import sqMessages from '@/messages/sq/agent.json';
import srMessages from '@/messages/sr/agent.json';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const hoisted = vi.hoisted(() => ({
  createLeadAction: vi.fn(),
  refresh: vi.fn(),
  toastError: vi.fn(),
  toastSuccess: vi.fn(),
}));

vi.mock('@/actions/leads/create', () => ({ createLeadAction: hoisted.createLeadAction }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: hoisted.refresh }) }));
vi.mock('@/i18n/routing', () => ({
  Link: ({
    href,
    prefetch: _prefetch,
    ...props
  }: Omit<React.ComponentProps<'a'>, 'href'> & {
    href: { pathname: string; query: Record<string, string> };
    prefetch?: boolean;
  }) => <a href={`${href.pathname}?${new URLSearchParams(href.query)}`} {...props} />,
}));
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

function openAndFill(registration = false) {
  render(<CreateLeadDialog registration={registration} />);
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

  it('uses the same fields and blocks submission without consent when embedded', () => {
    render(<CreateLeadDialog inline />);
    expect(screen.getAllByTestId('create-lead-form')).toHaveLength(1);
    expect(screen.getByTestId('lead-form-email')).toBeRequired();
    expect(screen.getByTestId('lead-form-phone')).toBeRequired();
    expect(screen.getByTestId('lead-form-notice')).toHaveTextContent('notice.body');
    expect(screen.getByTestId('lead-form-submit')).toBeDisabled();
    submit();
    expect(hoisted.createLeadAction).not.toHaveBeenCalled();
  });

  it('starts registration with the required fields and refuses submission without consent', () => {
    openAndFill(true);
    const form = screen.getByTestId('create-lead-form');
    const firstInputs = [...form.querySelectorAll('input')].slice(0, 4);
    expect(firstInputs.map(input => input.name)).toEqual([
      'firstName',
      'lastName',
      'phone',
      'email',
    ]);
    firstInputs.forEach(input => expect(input).toBeRequired());
    expect(screen.getByTestId('lead-form-details')).not.toHaveAttribute('open');
    expect(screen.getByTestId('lead-form-notice')).toHaveTextContent('notice.body');
    expect(screen.getByText('notice.attestation')).toBeInTheDocument();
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
    expect(await screen.findByRole('alert')).toHaveTextContent('errors.generic');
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

    expect(await screen.findByRole('alert')).toHaveTextContent('errors.generic');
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

    expect(await screen.findByRole('alert')).toHaveTextContent('errors.unconfirmed');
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
    expect(await screen.findByRole('alert')).toHaveTextContent('errors.unconfirmed');
    expect(screen.getByTestId('lead-form-submit')).toBeEnabled();
    expect(hoisted.refresh).not.toHaveBeenCalled();

    submit();
    const [first, second] = hoisted.createLeadAction.mock.calls;
    expect(first?.[1]).toEqual(expect.any(String));
    expect(second?.[1]).toBe(first?.[1]);
    await waitFor(() => expect(hoisted.refresh).toHaveBeenCalledOnce());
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
    expect(await screen.findByRole('alert')).toHaveTextContent('errors.duplicate');

    // The server refers one submission once per key: a repeat must not open a second review.
    submit();
    await waitFor(() => expect(hoisted.createLeadAction).toHaveBeenCalledTimes(2));
    const [first, second] = hoisted.createLeadAction.mock.calls;
    expect(second?.[1]).toBe(first?.[1]);
  });

  it('keeps the registration refusal next to Save until the next submission', async () => {
    hoisted.createLeadAction.mockResolvedValueOnce({ success: false, code: 'INVALID_PAYLOAD' });
    openAndFill(true);
    fireEvent.click(screen.getByTestId('lead-form-consent'));
    submit();

    const form = within(screen.getByTestId('create-lead-form'));
    const alert = await form.findByRole('alert');
    expect(alert).toHaveTextContent('errors.generic');
    expect(alert.nextElementSibling).toBe(form.getByTestId('lead-form-submit'));
    expect(hoisted.toastError).not.toHaveBeenCalled();

    fireEvent.change(form.getByTestId('lead-form-phone'), { target: { value: '+38344111223' } });
    expect(form.getByRole('alert')).toBe(alert);
    submit();
    expect(form.queryByRole('alert')).not.toBeInTheDocument();
    await screen.findByRole('dialog', { name: 'saved' });
  });

  it('links to the returned contact and removes the link when registering again', async () => {
    hoisted.createLeadAction.mockResolvedValueOnce({ success: true, data: { leadId: 'saved 1' } });
    openAndFill(true);
    fireEvent.click(screen.getByTestId('lead-form-consent'));
    submit();

    const dialog = within(await screen.findByRole('dialog', { name: 'saved' }));
    expect(dialog.getByRole('link', { name: 'followUps.openLead' })).toHaveAttribute(
      'href',
      '/agent/leads?selected=saved+1'
    );
    fireEvent.click(dialog.getByRole('button', { name: 'again' }));
    expect(dialog.queryByRole('link', { name: 'followUps.openLead' })).not.toBeInTheDocument();
    expect(dialog.getByTestId('lead-form-firstname')).toHaveFocus();
  });

  it('offers another registration after a success without a contact id', async () => {
    hoisted.createLeadAction.mockResolvedValueOnce({ success: true, data: {} });
    openAndFill(true);
    fireEvent.click(screen.getByTestId('lead-form-consent'));
    submit();

    const dialog = within(await screen.findByRole('dialog', { name: 'saved' }));
    expect(dialog.getByRole('button', { name: 'again' })).toBeVisible();
    expect(dialog.queryByRole('link', { name: 'followUps.openLead' })).not.toBeInTheDocument();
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
