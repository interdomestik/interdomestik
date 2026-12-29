import { PENDING_FEEDBACK_TIMEOUT_MS } from '@/hooks/use-responsive-search';
import { usePathname, useRouter } from '@/i18n/routing';
import { formatNumber } from '@/lib/utils/number';
import type { useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import type { MouseEvent } from 'react';
import { useEffect, useState, useTransition } from 'react';
import { useMemberClaimsAnswer } from './use-member-claims-answer';
import { MEMBER_CLAIMS_NAVIGATION_START } from './member-claims-moments';
import { MANUAL_NAVIGATION_ATTRIBUTE } from '@/hooks/use-sibling-navigation-cancel';
import { useMemberClaimsFilterPending } from './claims-filters';

function isPrimaryNavigationClick(event: MouseEvent<HTMLAnchorElement>) {
  return event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
}

type Pagination = { page: number; hasPrevious: boolean; hasNext: boolean };
type PageNavigation = {
  from: string;
  to: string;
  committed: boolean;
  fromEmptyPage: boolean;
  pagination: Pagination | undefined;
};

function useMemberClaimsPageNavigation(
  currentParams: string,
  loading: boolean,
  isEmptyLaterPage: boolean,
  pagination: Pagination | undefined
) {
  const router = useRouter();
  const pathname = usePathname();
  const [pendingPage, setPendingPage] = useState<PageNavigation | null>(null);
  const [isTransitionPending, startTransition] = useTransition();
  const isFilterNavigationPending = useMemberClaimsFilterPending();

  const awaitingPageCommit = pendingPage?.committed === false && pendingPage.from === currentParams;
  const awaitingPageData = pendingPage?.to === currentParams && loading;
  const preservesControls = awaitingPageCommit || awaitingPageData;
  const keepsEmptyPage = preservesControls && pendingPage?.fromEmptyPage === true;
  const isPagePending = awaitingPageCommit || isTransitionPending || awaitingPageData;
  const isPending = isPagePending || isFilterNavigationPending || loading;

  useEffect(() => {
    if (awaitingPageCommit) {
      const timeout = globalThis.setTimeout(
        () => setPendingPage(null),
        PENDING_FEEDBACK_TIMEOUT_MS
      );
      return () => globalThis.clearTimeout(timeout);
    }
    if (!pendingPage) {
      return undefined;
    }
    if (!awaitingPageData) {
      setPendingPage(null);
    } else if (!pendingPage.committed) {
      setPendingPage({ ...pendingPage, committed: true });
    }
    return undefined;
  }, [awaitingPageCommit, awaitingPageData, pendingPage]);

  function pageParams(targetPage: number) {
    const query = new URLSearchParams(currentParams);
    if (targetPage > 1) query.set('page', String(targetPage));
    else query.delete('page');
    return query.toString();
  }

  function pageHref(params: string) {
    return params ? `${pathname}?${params}` : pathname;
  }

  function startPageNavigation(event: MouseEvent<HTMLAnchorElement>, targetPage: number) {
    if (isPending) {
      event.preventDefault();
      return;
    }
    if (event.defaultPrevented || !isPrimaryNavigationClick(event)) return;

    const params = pageParams(targetPage);
    event.preventDefault();
    if (params === currentParams) return;
    setPendingPage({
      from: currentParams,
      to: params,
      committed: false,
      fromEmptyPage: isEmptyLaterPage,
      pagination,
    });
    window.dispatchEvent(new Event(MEMBER_CLAIMS_NAVIGATION_START));
    startTransition(() => router.push(pageHref(params), { scroll: false }));
  }

  function getPageLinkProps(targetPage: number) {
    return {
      'aria-disabled': isPending || undefined,
      [MANUAL_NAVIGATION_ATTRIBUTE]: 'true',
      href: pageHref(pageParams(targetPage)),
      onAuxClick(event: MouseEvent<HTMLAnchorElement>) {
        if (isPending) {
          event.preventDefault();
        }
      },
      onClick(event: MouseEvent<HTMLAnchorElement>) {
        startPageNavigation(event, targetPage);
      },
      prefetch: false,
    };
  }

  return {
    getPageLinkProps,
    isPagePending,
    isPending,
    keepsEmptyPage,
    pagination: preservesControls ? pendingPage?.pagination : pagination,
  };
}

function useMemberClaimsAddress() {
  const searchParams = useSearchParams();
  const statusFilter = searchParams.get('status') || undefined;
  const searchQuery = searchParams.get('search') || undefined;
  const requestedPage = Number(searchParams.get('page'));
  const page = Number.isSafeInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1;
  const currentParams = searchParams.toString();
  return { statusFilter, searchQuery, page, currentParams };
}

function memberClaimsEmptyMessage(
  t: ReturnType<typeof useTranslations<'claims'>>,
  keepsEmptyPage: boolean,
  isEmptyLaterPage: boolean
) {
  if (keepsEmptyPage) return t('memberList.updating');
  if (isEmptyLaterPage) return t('memberList.pageEmpty');
  return undefined;
}

export function useMemberClaimsListState(
  viewer: string,
  locale: string,
  renderId: string,
  t: ReturnType<typeof useTranslations<'claims'>>
) {
  const { statusFilter, searchQuery, page, currentParams } = useMemberClaimsAddress();
  const { state, retry } = useMemberClaimsAnswer(viewer, currentParams, renderId, locale);
  const data = state.kind === 'answer' ? state.answer : undefined;
  const showsError = state.kind === 'failed' || state.kind === 'retrying';
  const effectivePage = data?.page ?? page;
  const totalPages = Math.max(1, data?.totalPages ?? 1);
  const isEmptyLaterPage = effectivePage > 1 && data?.claims.length === 0;
  const pagination =
    data?.claims.length && totalPages > 1
      ? { page: effectivePage, hasPrevious: effectivePage > 1, hasNext: effectivePage < totalPages }
      : undefined;
  const navigation = useMemberClaimsPageNavigation(
    currentParams,
    state.kind === 'loading',
    isEmptyLaterPage,
    pagination
  );
  const pageLabel = formatNumber(effectivePage, locale) ?? '';
  const totalPagesLabel = formatNumber(totalPages, locale) ?? '';
  const { keepsEmptyPage } = navigation;
  const pageEmptyMessage = memberClaimsEmptyMessage(t, keepsEmptyPage, isEmptyLaterPage);
  const resultStatus =
    data && !navigation.isPending
      ? (pageEmptyMessage ??
        t('memberList.resultStatus', {
          page: pageLabel,
          pages: totalPagesLabel,
          count: data.claims.length,
        }))
      : '';

  return {
    ...navigation,
    data,
    effectivePage,
    hasFilters: Boolean(searchQuery || statusFilter),
    showsNextRequest:
      !searchQuery && (!statusFilter || statusFilter === 'all' || statusFilter === 'your-turn'),
    isRetrying: state.kind === 'retrying',
    pageEmptyMessage,
    pageLabel,
    resultStatus,
    retry,
    showsError,
    totalPagesLabel,
    viewerRejected: state.kind === 'failed' && state.viewerRejected === true,
  };
}
