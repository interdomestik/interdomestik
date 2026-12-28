import deMessages from '@/messages/de/pricing.json';
import enMessages from '@/messages/en/pricing.json';
import mkMessages from '@/messages/mk/pricing.json';
import sqMessages from '@/messages/sq/pricing.json';
import srMessages from '@/messages/sr/pricing.json';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { BusinessLeadForm, BusinessLeadKeyProvider } from './business-lead-form';

const submit = vi.hoisted(() => vi.fn(async (_: unknown, _data: FormData) => null));

vi.mock('@/lib/actions/business-membership-lead', () => ({
  submitBusinessMembershipLead: submit,
}));

const locale = vi.hoisted(() => ({ current: null as string | null }));
const notices = {
  de: deMessages.pricing.businessLead.form.notice.body,
  en: enMessages.pricing.businessLead.form.notice.body,
  mk: mkMessages.pricing.businessLead.form.notice.body,
  sq: sqMessages.pricing.businessLead.form.notice.body,
  sr: srMessages.pricing.businessLead.form.notice.body,
} as const;
const translate = (key: string) =>
  key === 'notice.body' && locale.current ? notices[locale.current as keyof typeof notices] : key;
vi.mock('next-intl', () => ({ useTranslations: () => translate }));

describe('BusinessLeadForm', () => {
  beforeEach(() => {
    locale.current = null;
  });

  it.each(['sq', 'en', 'sr', 'mk', 'de'] as const)(
    'shows the privacy request address with the %s notice',
    currentLocale => {
      locale.current = currentLocale;
      render(
        <BusinessLeadKeyProvider value="contact-proof">
          <BusinessLeadForm locale={currentLocale} tenantOptions={['tenant_ks']} />
        </BusinessLeadKeyProvider>
      );
      expect(screen.getByTestId('business-lead-notice')).toHaveTextContent(notices[currentLocale]);
      expect(screen.getByRole('link', { name: 'privacy@interdomestik.com' })).toHaveAttribute(
        'href',
        'mailto:privacy@interdomestik.com'
      );
    }
  );

  it('includes the request key in HTML before hydration and enables submission', () => {
    for (const seed of ['request-one', 'request-two']) {
      const container = document.createElement('div');
      container.innerHTML = renderToString(
        <BusinessLeadKeyProvider value={seed}>
          <BusinessLeadForm locale="sq" tenantOptions={['tenant_ks', 'tenant_mk', 'pilot-mk']} />
        </BusinessLeadKeyProvider>
      );
      const form = container.querySelector('form')!;
      expect((form.elements.namedItem('_idempotencyKey') as HTMLInputElement).value).toBe(seed);
      expect((form.querySelector('button[type="submit"]') as HTMLButtonElement).disabled).toBe(
        false
      );
      const consent = form.elements.namedItem('consent') as HTMLInputElement;
      expect([consent.type, consent.checked, consent.value]).toEqual(['checkbox', false, 'yes']);
    }
  });

  it('preserves the same request key across submission retries', async () => {
    submit.mockClear();
    const { container } = render(
      <BusinessLeadKeyProvider value="request-retry">
        <BusinessLeadForm locale="sq" tenantOptions={['tenant_ks', 'tenant_mk', 'pilot-mk']} />
      </BusinessLeadKeyProvider>
    );
    const form = container.querySelector('form')!;
    const key = form.elements.namedItem('_idempotencyKey') as HTMLInputElement;

    expect(key.value).toBe('request-retry');
    fireEvent.change(screen.getByRole('combobox', { name: 'label' }), {
      target: { value: 'pilot-mk' },
    });
    submit.mockResolvedValueOnce({
      success: false,
      code: 'INTERNAL_SERVER_ERROR',
      error: 'Try again',
    } as never);
    fireEvent.submit(form);
    await waitFor(() => expect(submit).toHaveBeenCalledOnce());
    expect(await screen.findByText('Try again')).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'label' })).toHaveValue('pilot-mk');
    fireEvent.submit(form);
    await waitFor(() => expect(submit).toHaveBeenCalledTimes(2));
    for (const call of submit.mock.calls) {
      expect(call[1].get('_idempotencyKey')).toBe('request-retry');
      expect(call[1].get('onboardingTenant')).toBe('pilot-mk');
      expect(call[1].get('consent')).toBeNull();
    }
  });

  it('shows the localized consent error, not the server text', async () => {
    submit.mockClear();
    submit.mockResolvedValueOnce({
      success: false,
      error: 'Validation failed',
      code: 'INVALID_PAYLOAD',
      issues: { consent: 'Confirm that we may contact you' },
    } as never);
    const { container } = render(
      <BusinessLeadKeyProvider value="request-consent">
        <BusinessLeadForm locale="sq" tenantOptions={['tenant_ks', 'tenant_mk', 'pilot-mk']} />
      </BusinessLeadKeyProvider>
    );
    fireEvent.submit(container.querySelector('form')!);
    await waitFor(() => expect(submit).toHaveBeenCalledOnce());
    expect(submit.mock.calls[0][1].has('consent')).toBe(false);
    expect(await screen.findByText('notice.consentRequired')).toHaveAttribute(
      'id',
      'business-lead-consent-error'
    );
    expect(screen.queryByText('Confirm that we may contact you')).toBeNull();
  });
  it('disables classification while pending and clears it only after successful submission', async () => {
    let resolve!: (value: null) => void;
    const promise = new Promise<null>(complete => {
      resolve = complete;
    });
    submit.mockReturnValueOnce(promise);
    const { container } = render(
      <BusinessLeadKeyProvider value="success-key">
        <BusinessLeadForm locale="sq" tenantOptions={['tenant_ks', 'tenant_mk', 'pilot-mk']} />
      </BusinessLeadKeyProvider>
    );
    const select = screen.getByRole('combobox', { name: 'label' });
    fireEvent.change(select, { target: { value: 'tenant_mk' } });
    fireEvent.change(container.querySelector('[name="firstName"]')!, { target: { value: 'Test' } });
    fireEvent.submit(container.querySelector('form')!);
    await waitFor(() => expect(select).toBeDisabled());
    await act(() => {
      resolve({ success: true, data: { leadId: 'new-lead' } } as never);
      return promise;
    });
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'label' })).toHaveValue(''));
    expect(container.querySelector('[name="firstName"]')).toHaveValue('');
    expect(container.querySelector('[name="_idempotencyKey"]')).not.toHaveValue('success-key');
  });
});
