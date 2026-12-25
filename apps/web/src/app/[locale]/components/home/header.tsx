'use client';

import { useSavePreferredLocale } from '@/hooks/use-save-preferred-locale';
import { Link, useRouter } from '@/i18n/routing';
import { authClient } from '@/lib/auth-client';
import { getCanonicalRouteForRole } from '@/lib/canonical-routes';
import { localeSwitchHref } from '@/lib/locale-switch-href';
import { Button } from '@interdomestik/ui';
import { ChevronDown } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useRef, useState, useSyncExternalStore } from 'react';
import { PublicBrandMark } from './public-brand-mark';

const publicLocales = ['sq', 'en', 'sr', 'mk', 'de'] as const;

// better-auth's react bridge wires the same getter as both the client and server
// snapshot (`useSyncExternalStore(subscribe, get, get)`), so if another component
// resolves the shared session store before this one hydrates, that getter already
// reports the resolved value during Header's first hydration render too. Gating on
// a real server/client snapshot split keeps that render session-neutral so it can
// never diverge from the login markup the server sent, then lets the immediate
// post-hydration re-render pick up the real session.
const subscribeNoop = () => () => {};
const getHasHydratedSnapshot = () => true;
const getHasHydratedServerSnapshot = () => false;

function useHasHydrated(): boolean {
  return useSyncExternalStore(subscribeNoop, getHasHydratedSnapshot, getHasHydratedServerSnapshot);
}

const CAMPAIGN_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'];

/** The query that a public page reads itself; as in the portals, everything else is dropped. */
const RETAINED_QUERY_KEYS: Readonly<Record<string, readonly string[]>> = {
  '/business-membership': ['default_booking_tenant_id', ...CAMPAIGN_KEYS],
  '/pricing': ['plan', 'entry', ...CAMPAIGN_KEYS],
};

/** The same page in another language. It runs only after the reader opened the list. */
function currentPageWithoutLocale(): string {
  const { pathname, search } = globalThis.location;
  const page = pathname.replace(/^\/[a-z]{2}(?=\/|$)/u, '') || '/';
  return localeSwitchHref(page, search, RETAINED_QUERY_KEYS[page] ?? []);
}

type HeaderProps = Readonly<{
  /** A change of the language keeps the page; the home starts again at the top. */
  keepsPage?: boolean;
}>;

export function Header({ keepsPage = false }: HeaderProps = {}) {
  const locale = useLocale();
  const router = useRouter();
  const t = useTranslations('nav');
  const saveLocale = useSavePreferredLocale();
  const { data: session, isPending } = authClient.useSession();
  const hasHydrated = useHasHydrated();
  const [localeOpen, setLocaleOpen] = useState(false);
  const localeTrigger = useRef<HTMLButtonElement>(null);

  // Session state chooses a destination; the server still enforces access on arrival.
  const settledRole =
    !hasHydrated || isPending
      ? null
      : ((session as { user?: { role?: string } } | null)?.user?.role ?? null);
  const canonicalRoute = getCanonicalRouteForRole(settledRole, locale);
  const localeHref = localeOpen && keepsPage ? currentPageWithoutLocale() : '/';
  const authHref = canonicalRoute ?? `/${locale}/login`;
  const authLabel = canonicalRoute ? t('myAccount') : t('login');

  return (
    <header
      data-testid="public-header"
      data-wp18-theme="public"
      className="sticky top-0 z-50 border-b border-border bg-card pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] pt-[env(safe-area-inset-top)]"
    >
      <div className="mx-auto flex min-h-[4.75rem] w-full max-w-[74rem] flex-wrap items-center justify-between gap-x-2 gap-y-1 px-3 py-1 sm:flex-nowrap sm:gap-y-0 sm:px-6 sm:py-0">
        <Link
          href="/"
          aria-label="Interdomestik"
          className="inline-flex min-h-11 min-w-11 max-w-full items-center gap-1 rounded-lg text-foreground sm:gap-1.5 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring focus-visible:ring-offset-2 forced-colors:focus-visible:outline"
        >
          <PublicBrandMark className="h-[1.625rem] w-[1.625rem] shrink-0 text-primary sm:h-8 sm:w-8" />
          <span className="min-w-0 text-[0.98rem] font-[730] tracking-[-0.045em] min-[380px]:text-[1.08rem] sm:text-[1.35rem]">
            Interdomestik
          </span>
        </Link>

        <div className="relative ml-auto flex max-w-full items-center gap-1 sm:gap-4">
          <div className="shrink-0">
            <button
              ref={localeTrigger}
              type="button"
              data-testid="public-locale-trigger"
              aria-expanded={localeOpen}
              aria-controls="public-locale-options"
              aria-label={t('language')}
              onClick={() => setLocaleOpen(open => !open)}
              onKeyDown={event => {
                if (event.key !== 'Escape' || !localeOpen) return;
                event.preventDefault();
                setLocaleOpen(false);
              }}
              className="inline-flex min-h-11 min-w-11 items-center justify-center gap-0.5 bg-background px-1.5 uppercase text-primary focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring focus-visible:ring-offset-2 forced-colors:focus-visible:outline sm:min-w-14 sm:px-3"
            >
              {locale}
              <ChevronDown aria-hidden="true" className="h-4 w-4" />
            </button>
          </div>
          {localeOpen ? (
            <div
              id="public-locale-options"
              className="absolute right-0 top-full mt-2 grid min-w-28 rounded-xl border border-border bg-card p-1 text-foreground shadow-xl sm:min-w-32"
            >
              {publicLocales.map(option => (
                <Link
                  key={option}
                  href={localeHref}
                  locale={option}
                  data-testid="public-locale-option"
                  onClick={() => setLocaleOpen(false)}
                  onClickCapture={async event => {
                    if (
                      !hasHydrated ||
                      isPending ||
                      !session?.user?.id ||
                      event.defaultPrevented ||
                      event.button !== 0 ||
                      event.metaKey ||
                      event.ctrlKey ||
                      event.shiftKey ||
                      event.altKey
                    )
                      return;
                    // The localized link updates its locale cookie in the bubbling click handler.
                    event.preventDefault();
                    event.stopPropagation();
                    setLocaleOpen(false);
                    if ((await saveLocale(option)) === 'failed') {
                      localeTrigger.current?.focus();
                      return;
                    }
                    router.push(localeHref, { locale: option });
                  }}
                  onKeyDown={event => {
                    if (event.key !== 'Escape') return;
                    event.preventDefault();
                    setLocaleOpen(false);
                    localeTrigger.current?.focus();
                  }}
                  className="flex min-h-11 items-center rounded-lg px-4 font-[650] uppercase hover:bg-primary-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring forced-colors:focus-visible:outline"
                >
                  {option}
                </Link>
              ))}
            </div>
          ) : null}
          {/* Use document navigation at the auth boundary to avoid the stalled client transition. */}
          <Button
            asChild
            className="min-h-11 min-w-11 px-2 focus-visible:ring-[3px] forced-colors:focus-visible:outline min-[380px]:px-3 sm:px-6"
          >
            <a href={authHref} data-testid="public-auth-action">
              <span className="min-w-0">{authLabel}</span>
            </a>
          </Button>
        </div>
      </div>
    </header>
  );
}
