import {
  buildSafeTelHref,
  buildSafeWhatsappHref,
  formatSafeContactPhone,
  resolveSafeContactPhone,
} from './safe-contact-hrefs';

type SupportContactsInput = {
  tenantId?: string | null;
  locale?: string | null;
};

export type SupportContacts = {
  phoneE164: string;
  phoneDisplay: string;
  telHref: `tel:${string}`;
  whatsappE164?: string;
  whatsappHref?: `https://${string}`;
  whatsappDisplay?: string;
  /** Only where the office has a confirmed Viber account. */
  viberDisplay?: string;
};

const CONFIRMED_OFFICES = {
  // Viber was confirmed by the owner on 22 December 2026 for this number only.
  ks: { phone: '+38349900600', whatsapp: '+38349900600', viber: '+38349900600' },
  mk: { phone: '+38970337140', whatsapp: '+38970337140', viber: undefined },
} as const;

/** The office answers for its country, so a known one decides; the language only fills the gap. */
function inferMarket(params: SupportContactsInput): 'ks' | 'mk' {
  const tenant = (params.tenantId || '').toLowerCase();
  if (tenant.includes('mk')) return 'mk';
  if (tenant.includes('ks')) return 'ks';
  return (params.locale || '').toLowerCase() === 'mk' ? 'mk' : 'ks';
}

export function getSupportContacts(params: SupportContactsInput): SupportContacts {
  return buildOfficeContacts(inferMarket(params));
}

function getOfficeNumbers(market: 'ks' | 'mk') {
  const ksPhone = process.env.NEXT_PUBLIC_SUPPORT_PHONE_KS || CONFIRMED_OFFICES.ks.phone;
  const mkPhone = process.env.NEXT_PUBLIC_SUPPORT_PHONE_MK || CONFIRMED_OFFICES.mk.phone;

  const defaultWhatsapp = process.env.NEXT_PUBLIC_SUPPORT_WHATSAPP || ksPhone;
  const ksWhatsapp = process.env.NEXT_PUBLIC_SUPPORT_WHATSAPP_KS || defaultWhatsapp;
  const mkWhatsapp = process.env.NEXT_PUBLIC_SUPPORT_WHATSAPP_MK || mkPhone;

  return market === 'mk'
    ? { phone: mkPhone, whatsapp: mkWhatsapp }
    : { phone: ksPhone, whatsapp: ksWhatsapp };
}

function buildOfficeContacts(
  market: 'ks' | 'mk',
  numbers = getOfficeNumbers(market)
): SupportContacts {
  const phoneE164 = resolveSafeContactPhone(numbers.phone);
  const whatsappE164 = resolveSafeContactPhone(numbers.whatsapp);
  const viber = CONFIRMED_OFFICES[market].viber;

  return {
    phoneE164,
    phoneDisplay: phoneE164,
    telHref: buildSafeTelHref(phoneE164),
    whatsappE164,
    whatsappHref: buildSafeWhatsappHref(`https://wa.me/${whatsappE164.replace('+', '')}`),
    whatsappDisplay: formatSafeContactPhone(whatsappE164),
    viberDisplay: viber ? formatSafeContactPhone(viber) : undefined,
  };
}

/** A member's office is determined only by their assigned country. */
export function getMemberSupportContacts({
  tenantId,
  tenantClassificationPending,
}: {
  tenantId?: string | null;
  tenantClassificationPending?: boolean | null;
}) {
  if (tenantClassificationPending) return null;
  if (tenantId !== 'tenant_ks' && tenantId !== 'tenant_mk' && tenantId !== 'pilot-mk') return null;

  const market = inferMarket({ tenantId });
  const numbers = getOfficeNumbers(market);
  const confirmed = CONFIRMED_OFFICES[market];
  const contacts = buildOfficeContacts(market, numbers);
  const matchesConfirmedNumber = (value: string, expected: string) =>
    value.replace(/[\s()-]/g, '').replace(/^\+/, '') === expected.slice(1);
  const phone = matchesConfirmedNumber(numbers.phone, confirmed.phone)
    ? { telHref: contacts.telHref, phoneDisplay: formatSafeContactPhone(confirmed.phone) }
    : null;
  const hasConfirmedWhatsapp = matchesConfirmedNumber(numbers.whatsapp, confirmed.whatsapp);

  return {
    phone,
    whatsappHref: hasConfirmedWhatsapp ? contacts.whatsappHref : undefined,
    whatsappDisplay: hasConfirmedWhatsapp ? contacts.whatsappDisplay : undefined,
    viberDisplay: contacts.viberDisplay,
  };
}
