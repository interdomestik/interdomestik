import { cleanup, render, screen } from '@testing-library/react';
import { Suspense, type ReactElement, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import BusinessMembershipPage from '../(site)/business-membership/_core.entry';
import { OfficeCall, OfficeWhatsapp } from '../(site)/services/_office-actions';
import ServicesPage from '../(site)/services/page';
import { PublicFrame } from './public-frame';

const state = vi.hoisted(() => ({ host: '', locale: 'sq' }));
// The real table of hosts and the real contacts; only the request and the texts are made up.
vi.mock('next/headers', () => ({ headers: async () => new Headers({ host: state.host }) }));
vi.mock('next-intl/server', () => ({
  getMessages: async () => ({ nav: {}, common: {} }),
  getTranslations: async () => (key: string) => key,
}));
vi.mock('next-intl', () => ({
  NextIntlClientProvider: ({ children }: { children: ReactNode }) => children,
  useLocale: () => state.locale,
  useTranslations: () => (key: string) => key,
}));
vi.mock('@/i18n/routing', () => ({ Link: () => null }));
vi.mock('./home/header', () => ({ Header: () => null }));
vi.mock('@/lib/tenant/public-intake-admission', () => ({
  authorizeOpenPublicIntake: async () => null,
}));
vi.mock('@/components/pricing/business-lead-form', () => ({ BusinessLeadForm: () => null }));

type Element = ReactElement<Record<string, unknown>>;

/** What names an office on the screen: every call and message link, without repeats. */
function offices() {
  const found = screen
    .queryAllByRole('link')
    .map(link => link.getAttribute('href') ?? '')
    .filter(href => /^(?:tel:|https:\/\/wa\.me\/)/u.test(href));
  cleanup();
  return [...new Set(found)].sort((a, b) => a.localeCompare(b));
}

async function footerSlot(locale: string) {
  const frame = (await PublicFrame({ children: null, locale })) as Element;
  const slot = (frame.props.children as Element[]).find(child => child.type === Suspense);
  return slot!.props as { fallback: Element; children: Element };
}

const KOSOVO = ['https://wa.me/38349900600', 'tel:+38349900600'];
const MACEDONIA = ['https://wa.me/38970337140', 'tel:+38970337140'];

describe('the footer and the page name the same office', () => {
  beforeEach(() => {
    vi.stubEnv('DATABASE_URL', 'postgres://fixture@localhost:5432/test');
    vi.stubEnv('DATABASE_URL_RLS', 'postgres://fixture@localhost:5432/test');
    vi.stubEnv('DEFAULT_PUBLIC_TENANT_ID', 'tenant_ks');
  });
  afterEach(() => vi.unstubAllEnvs());

  it.each([
    ['mk.127.0.0.1.nip.io:3000', 'sq', MACEDONIA],
    ['mk.127.0.0.1.nip.io:3000', 'mk', MACEDONIA],
    ['ks.127.0.0.1.nip.io:3000', 'sq', KOSOVO],
    ['ks.127.0.0.1.nip.io:3000', 'mk', KOSOVO],
    // An older address of a country that takes no new members still belongs to its office.
    ['mk.interdomestik.com', 'sq', MACEDONIA],
    // The shared door and an unknown host have no country: the language decides.
    ['ida.localhost:3000', 'sq', KOSOVO],
    ['ida.localhost:3000', 'mk', MACEDONIA],
    ['other.example', 'mk', MACEDONIA],
  ])('on %s in %s', async (host, locale, office) => {
    Object.assign(state, { host, locale });
    const params = Promise.resolve({ locale });

    const { children } = await footerSlot(locale);
    render(await (children.type as () => Promise<Element>)());
    expect(offices(), 'footer').toEqual(office);

    render(await BusinessMembershipPage({ params }));
    expect(offices(), 'business membership').toEqual(office);

    render(await OfficeCall({ label: 'call', locale }));
    render(await OfficeWhatsapp({ label: 'WhatsApp', locale }));
    expect(offices(), 'services').toEqual(office);
  });

  it('names no office before the host is known', async () => {
    Object.assign(state, { host: 'mk.127.0.0.1.nip.io', locale: 'sq' });
    render((await footerSlot('sq')).fallback);
    expect(screen.getByRole('contentinfo')).toBeInTheDocument();
    expect(offices(), 'footer').toEqual([]);

    const page = (await ServicesPage({ params: Promise.resolve({ locale: 'sq' }) })) as Element;
    for (const slot of [page.props.callAction, page.props.whatsappAction] as Element[]) {
      expect(slot.type).toBe(Suspense);
      expect(slot.props.fallback).toBeNull();
    }
  });
});
