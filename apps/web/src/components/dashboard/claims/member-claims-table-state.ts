import { PENDING_FEEDBACK_TIMEOUT_MS } from '@/hooks/use-responsive-search';
import { usePathname, useRouter } from '@/i18n/routing';
import { fetchClaims, MemberClaimsViewerMismatch } from '@/lib/api/claims';
import { formatNumber } from '@/lib/utils/number';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import type { MouseEvent } from 'react';
import { useEffect, useMemo, useRef, useState, useTransition } from 'react';
import { useMemberClaimsReturn } from './use-member-claims-return';
import { useMemberClaimsFilterPending } from './claims-filters';

const PER_PAGE = 10;
const MEMBER_CLAIMS_QUERY_KEY = ['claims', 'member'] as const;

function isPrimaryNavigationClick(event: MouseEvent<HTMLAnchorElement>) {
  return event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
}

type PageNavigation = { from: string; to: string; committed: boolean; fromEmptyPage: boolean };

function useMemberClaimsPageNavigation(
  currentParams: string,
  isPlaceholderData: boolean,
  isEmptyLaterPage: boolean
) {
  const router = useRouter();
  const pathname = usePathname();
  const [pendingPage, setPendingPage] = useState<PageNavigation | null>(null);
  const [isTransitionPending, startTransition] = useTransition();
  const isFilterNavigationPending = useMemberClaimsFilterPending();

  const awaitingPageCommit = pendingPage?.committed === false && pendingPage.from === currentParams;
  const awaitingPageData = pendingPage?.to === currentParams && isPlaceholderData;
  const keepsEmptyPage = awaitingPageData && pendingPage.fromEmptyPage;
  const isPagePending = awaitingPageCommit || isTransitionPending || awaitingPageData;
  const isPending = isPagePending || isFilterNavigationPending || isPlaceholderData;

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
    });
    startTransition(() => router.push(pageHref(params), { scroll: false }));
  }

  function getPageLinkProps(targetPage: number) {
    return {
      'aria-disabled': isPending || undefined,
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

  return { getPageLinkProps, isPagePending, isPending, keepsEmptyPage };
}

function useMemberClaimsRetry(requestKey: string, refetch: () => Promise<unknown>) {
  const [retryKey, setRetryKey] = useState<string | null>(null);
  const retryInFlight = useRef(false);
  const isRetrying = retryKey === requestKey;

  async function retry() {
    if (retryInFlight.current) return;
    retryInFlight.current = true;
    setRetryKey(requestKey);
    try {
      await refetch();
    } finally {
      retryInFlight.current = false;
      setRetryKey(null);
    }
  }

  return { isRetrying, retry };
}

function useMemberClaimsQuery(
  viewer: string,
  locale: string,
  page: number,
  statusFilter: string | undefined,
  searchQuery: string | undefined
) {
  const queryKey = useMemo(
    () => [...MEMBER_CLAIMS_QUERY_KEY, viewer, { statusFilter, searchQuery, page }],
    [viewer, statusFilter, searchQuery, page]
  );

  const [viewerRejected, setViewerRejected] = useState(false);

  const {
    data: answer,
    failureCount,
    isError,
    isPlaceholderData,
    refetch,
  } = useQuery({
    queryKey,
    staleTime: 0,
    enabled: !viewerRejected,
    queryFn: async ({ signal, client }) => {
      try {
        return await fetchClaims({
          scope: 'member',
          memberView: true,
          viewer,
          status: statusFilter,
          search: searchQuery,
          page,
          perPage: PER_PAGE,
          signal,
        });
      } catch (error) {
        if (error instanceof MemberClaimsViewerMismatch && !signal.aborted) {
          setViewerRejected(true);
          client.removeQueries({ queryKey: MEMBER_CLAIMS_QUERY_KEY });
          globalThis.location.replace(`/${locale}/member`);
        }
        throw error;
      }
    },
    placeholderData: keepPreviousData,
  });
  const concealed = useMemberClaimsReturn(viewer, queryKey, refetch, !viewerRejected);
  return {
    answer,
    isError,
    isAutoRetrying: failureCount > 0 && !isError,
    isPlaceholderData,
    refetch,
    queryKey,
    concealed,
    viewerRejected,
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
  t: ReturnType<typeof useTranslations<'claims'>>
) {
  const { statusFilter, searchQuery, page, currentParams } = useMemberClaimsAddress();
  const {
    answer,
    isError,
    isAutoRetrying,
    isPlaceholderData,
    refetch,
    queryKey,
    concealed,
    viewerRejected,
  } = useMemberClaimsQuery(viewer, locale, page, statusFilter, searchQuery);
  const requestKey = JSON.stringify(queryKey);
  const { isRetrying, retry } = useMemberClaimsRetry(requestKey, refetch);
  const showsError = !concealed && (isError || isRetrying);
  const controls = !concealed && !showsError && !isAutoRetrying ? answer : undefined;
  const data = isPlaceholderData ? undefined : controls;
  const effectivePage = data?.page ?? page;
  const isEmptyLaterPage = effectivePage > 1 && data?.claims.length === 0;
  const navigation = useMemberClaimsPageNavigation(
    currentParams,
    isPlaceholderData,
    isEmptyLaterPage
  );
  const pageLabel = formatNumber(effectivePage, locale) ?? '';
  // Keep disabled paging controls in place during a URL transition for keyboard focus.
  const totalPages = Math.max(1, controls?.totalPages ?? 1);
  const totalPagesLabel = formatNumber(totalPages, locale) ?? '';
  const keepsEmptyPage = navigation.keepsEmptyPage && !concealed;
  const pageEmptyMessage = memberClaimsEmptyMessage(t, keepsEmptyPage, isEmptyLaterPage);
  let resultStatus =
    data && !navigation.isPending
      ? (pageEmptyMessage ??
        t('memberList.resultStatus', {
          page: pageLabel,
          pages: totalPagesLabel,
          count: data.claims.length,
        }))
      : '';
  if (keepsEmptyPage) resultStatus = t('memberList.pageEmpty');

  return {
    ...navigation,
    keepsEmptyPage,
    data,
    controlPage: controls?.page ?? effectivePage,
    hasPagination: Boolean(controls?.claims.length) && totalPages > 1,
    effectivePage,
    hasFilters: Boolean(searchQuery || statusFilter),
    showsNextRequest:
      !searchQuery && (!statusFilter || statusFilter === 'all' || statusFilter === 'your-turn'),
    isPlaceholderData,
    isRetrying,
    pageEmptyMessage,
    pageLabel,
    resultStatus,
    retry,
    showsError,
    totalPages,
    totalPagesLabel,
    viewerRejected,
  };
}
