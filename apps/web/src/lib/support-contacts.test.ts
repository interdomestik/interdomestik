import { afterEach, describe, expect, it, vi } from 'vitest';
import { getSupportContacts } from './support-contacts';

describe('getSupportContacts', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it.each(['sq', 'mk'])('offers the Kosovo office on its host, also in %s', locale => {
    expect(getSupportContacts({ locale, tenantId: 'tenant_ks' })).toMatchObject({
      viberDisplay: '+383 49 900 600',
      whatsappDisplay: '+383 49 900 600',
      whatsappHref: 'https://wa.me/38349900600',
    });
  });

  it.each([
    { locale: 'sq', tenantId: 'tenant_mk' },
    { locale: 'mk', tenantId: null },
  ])('offers no Viber in North Macedonia for %o', input => {
    const contacts = getSupportContacts(input);
    expect(contacts.viberDisplay).toBeUndefined();
    expect(contacts.whatsappDisplay).toBe('+389 70 337 140');
    expect(contacts.whatsappHref).toBe('https://wa.me/38970337140');
  });

  it('never presents another configured number as the confirmed Viber account', () => {
    vi.stubEnv('NEXT_PUBLIC_SUPPORT_PHONE_KS', '+38970337140');
    vi.stubEnv('NEXT_PUBLIC_SUPPORT_WHATSAPP_KS', '+38970337140');
    expect(getSupportContacts({ locale: 'sq', tenantId: 'tenant_ks' }).viberDisplay).toBe(
      '+383 49 900 600'
    );
  });
});
