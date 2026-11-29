'use client';

import { useSavePreferredLocale } from '@/hooks/use-save-preferred-locale';
import { Link, useRouter } from '@/i18n/routing';
import { authClient } from '@/lib/auth-client';
import { getCanonicalRouteForRole } from '@/lib/canonical-routes';
import { ChevronDown, ShieldCheck } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useRef, useState, useSyncExternalStore } from 'react';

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

export function Header() {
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
  const authHref = canonicalRoute ?? `/${locale}/login`;
  const authLabel = canonicalRoute ? t('myAccount') : t('login');

  return (
    <header
      data-testid="public-header"
      className="sticky top-0 z-50 border-b border-white/10 bg-[#001A33] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] pt-[env(safe-area-inset-top)] text-white"
    >
      <div className="mx-auto flex min-h-[4.75rem] w-full max-w-[90rem] flex-wrap items-center justify-between gap-x-2 gap-y-1 px-2 py-1 sm:flex-nowrap sm:gap-y-0 sm:px-6 sm:py-0 lg:px-10 xl:px-14">
        <Link
          href="/"
          aria-label="Interdomestik"
          className="group inline-flex min-h-11 min-w-11 shrink-0 items-center gap-1 rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5DE0D7] focus-visible:ring-offset-2 focus-visible:ring-offset-[#001A33] forced-colors:focus-visible:outline sm:gap-3"
        >
          <ShieldCheck
            aria-hidden="true"
            className="h-6 w-6 text-[#5DE0D7] sm:h-8 sm:w-8"
            strokeWidth={1.6}
          />
          <span className="font-display text-xs font-semibold sm:text-2xl sm:tracking-[-0.02em]">
            Interdomestik
          </span>
        </Link>

        <div className="relative ml-auto flex max-w-full items-center gap-1 sm:gap-4">
          <div>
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
              className="inline-flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-sm px-1 text-xs font-semibold uppercase focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5DE0D7] forced-colors:focus-visible:outline sm:min-w-14 sm:px-3 sm:text-sm"
            >
              {locale}
              <ChevronDown aria-hidden="true" className="h-4 w-4" />
            </button>
          </div>
          {localeOpen ? (
            <div
              id="public-locale-options"
              className="absolute right-0 top-full mt-2 grid min-w-28 border border-slate-200 bg-white p-1 text-[#001A33] shadow-xl sm:min-w-32"
            >
              {publicLocales.map(option => (
                <Link
                  key={option}
                  href="/"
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
                    router.push('/', { locale: option });
                  }}
                  onKeyDown={event => {
                    if (event.key !== 'Escape') return;
                    event.preventDefault();
                    setLocaleOpen(false);
                    localeTrigger.current?.focus();
                  }}
                  className="flex min-h-11 items-center px-4 text-sm font-semibold uppercase hover:bg-[#E8F7F5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#006A70] forced-colors:focus-visible:outline"
                >
                  {option}
                </Link>
              ))}
            </div>
          ) : null}
          {/* Use document navigation at the auth boundary to avoid the stalled client transition. */}
          <a
            href={authHref}
            data-testid="public-auth-action"
            className="inline-flex min-h-11 min-w-11 items-center justify-center border border-white/70 px-1 text-xs font-semibold transition-colors hover:bg-white hover:text-[#001A33] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5DE0D7] motion-reduce:transition-none forced-colors:focus-visible:outline sm:px-6 sm:text-sm"
          >
            {authLabel}
          </a>
        </div>
      </div>
    </header>
  );
}
