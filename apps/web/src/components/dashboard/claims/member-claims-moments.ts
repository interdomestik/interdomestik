import { ACCOUNT_TAB_MARKER, ACCOUNT_TAB_SIGNED_OUT } from '@/lib/account-tab-browser';
import { normalizeRoutePath } from '@/hooks/responsive-search-policy';
import { MANUAL_NAVIGATION_ATTRIBUTE } from '@/hooks/use-sibling-navigation-cancel';

export const MEMBER_CLAIMS_NAVIGATION_START = 'member-claims:navigation-start';
export const ACCOUNT_TAB_CONCEALMENT = 'data-account-tab-concealed';

type ListMoments = Readonly<{
  refresh: () => void;
  restore: () => void;
  popstate: () => void;
  signOut: () => void;
  suspend: () => void;
  navigate: () => void;
}>;

function isCasesLink(event: MouseEvent) {
  if (
    event.defaultPrevented ||
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.altKey ||
    event.shiftKey
  ) {
    return false;
  }
  const link = event.target instanceof Element ? event.target.closest('a[href]') : null;
  if (
    !(link instanceof HTMLAnchorElement) ||
    link.hasAttribute('download') ||
    link.getAttribute('aria-disabled') === 'true' ||
    link.getAttribute(MANUAL_NAVIGATION_ATTRIBUTE) === 'true' ||
    (link.target && link.target !== '_self')
  )
    return false;

  const url = new URL(link.href);
  return (
    url.origin === window.location.origin &&
    !url.hash &&
    normalizeRoutePath(url.pathname) === '/member/claims'
  );
}

export function listenForMemberClaimsMoments({
  refresh,
  restore,
  popstate,
  signOut,
  suspend,
  navigate,
}: ListMoments) {
  const listeners = new AbortController();
  const options = { signal: listeners.signal };

  window.addEventListener('focus', refresh, options);
  window.addEventListener('online', refresh, options);
  window.addEventListener('offline', refresh, options);
  window.addEventListener('popstate', popstate, options);
  window.addEventListener('pagehide', suspend, options);
  window.addEventListener(
    'pageshow',
    event => {
      if (event.persisted) restore();
    },
    options
  );
  window.addEventListener(ACCOUNT_TAB_SIGNED_OUT, signOut, options);
  window.addEventListener(MEMBER_CLAIMS_NAVIGATION_START, navigate, options);
  window.addEventListener(
    'storage',
    ({ key }) => {
      if (key === ACCOUNT_TAB_MARKER || key === 'better-auth.message' || key === null) refresh();
    },
    options
  );
  document.addEventListener(
    'visibilitychange',
    () => {
      if (document.visibilityState === 'visible') refresh();
    },
    options
  );
  // The active Cases link lives outside the list and can keep the same address.
  document.addEventListener(
    'click',
    event => {
      if (isCasesLink(event)) navigate();
    },
    { ...options, capture: true }
  );

  return () => listeners.abort();
}
