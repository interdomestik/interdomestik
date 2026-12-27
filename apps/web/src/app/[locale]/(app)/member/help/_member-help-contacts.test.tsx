import { getMemberSupportContacts } from '@/lib/support-contacts';
import { render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { MemberHelpContacts } from './_member-help-contacts';

afterEach(() => vi.unstubAllEnvs());

it('offers the confirmed North Macedonia phone and WhatsApp', () => {
  render(
    <MemberHelpContacts
      contacts={getMemberSupportContacts({ tenantId: 'pilot-mk' })}
      t={key => key}
    />
  );

  expect(screen.getByRole('link', { name: /help.call/ })).toHaveAttribute(
    'href',
    'tel:+38970337140'
  );
  expect(screen.getByRole('link', { name: /WhatsApp/ })).toHaveAttribute(
    'href',
    'https://wa.me/38970337140'
  );
  expect(screen.queryByText('Viber')).not.toBeInTheDocument();
});

it('keeps confirmed Viber separate from unconfirmed Kosovo phone and WhatsApp overrides', () => {
  vi.stubEnv('NEXT_PUBLIC_SUPPORT_PHONE_KS', '+38300000000');
  vi.stubEnv('NEXT_PUBLIC_SUPPORT_WHATSAPP_KS', '+38300000000');
  render(
    <MemberHelpContacts
      contacts={getMemberSupportContacts({ tenantId: 'tenant_ks' })}
      t={key => key}
    />
  );

  expect(screen.getByText('Viber')).toBeInTheDocument();
  expect(screen.queryAllByRole('link')).toHaveLength(0);
  expect(screen.queryAllByRole('button')).toHaveLength(0);
});
