'use client';

import {
  ACCOUNT_TAB_MARKER,
  disarmAccountTabUnloadWarning,
  isAccountTabLeaving,
  readAccountTabMarker,
  writeAccountTabMarker,
} from '@/lib/account-tab-browser';
import { Button } from '@interdomestik/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useCallback, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { watchFragment } from './account-tab-fragment';
import { AccountTabScope } from './account-tab-scope';
import styles from './account-tab-guard.module.css';

const CHECK_INTERVAL_MS = 30_000;

async function readPresentViewer(signal: AbortSignal): Promise<string | null> {
  const response = await fetch('/account-tab', { cache: 'no-store', redirect: 'manual', signal });
  if (response.type === 'opaqueredirect') return null;
  if (
    response.status !== 200 ||
    !/^text\/html(?:\s*;|$)/i.test(response.headers.get('content-type') ?? '')
  ) {
    throw new Error('Account check failed');
  }
  const template = document.createElement('template');
  template.innerHTML = await response.text();
  const elements = template.content.querySelectorAll<HTMLElement | SVGElement | MathMLElement>(
    '[data-viewer]'
  );
  const viewer = elements[0]?.dataset.viewer;
  if (
    elements.length !== 1 ||
    viewer == null ||
    (viewer !== '' && !/^[a-f0-9]{24}$/.test(viewer))
  ) {
    throw new Error('Invalid account check');
  }
  return viewer;
}

type Props = Readonly<{ viewer: string; landing: string; children: ReactNode }>;
type View =
  | 'pending'
  | 'ready'
  | 'checking'
  | 'check-retry'
  | 'restoring'
  | 'retry'
  | 'restore-retry'
  | 'leaving-hidden'
  | 'left';

function keepsContentVisible(view: View): boolean {
  return view === 'ready' || view === 'checking' || view === 'check-retry';
}

function wasConfirmed(view: View): boolean {
  return (
    keepsContentVisible(view) ||
    view === 'restoring' ||
    view === 'restore-retry' ||
    view === 'leaving-hidden'
  );
}

export function AccountTabGuard(props: Props) {
  return <AccountTabContent key={props.viewer} {...props} />;
}

function AccountTabContent({ viewer, landing, children }: Props) {
  const t = useTranslations('common');
  const queryClient = useQueryClient();
  const [view, setView] = useState<View>('pending');
  const currentView = useRef<View>('pending');
  const retry = useRef<() => void>(null);
  const leaving = useRef(false);
  const content = useRef<HTMLDivElement>(null);
  const fragmentFinished = useRef(false);
  const revealFragment = useRef<() => void>(null);
  const confirmedMarker = useRef<string | null>(null);
  const canSend = useCallback(
    () =>
      retry.current !== null &&
      currentView.current === 'ready' &&
      !isAccountTabLeaving() &&
      readAccountTabMarker() === confirmedMarker.current,
    []
  );
  const checkedListeners = useRef(new Set<(sameViewer: boolean) => void>());
  const onChecked = useCallback((listener: (sameViewer: boolean) => void) => {
    const listeners = checkedListeners.current;
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);
  const retryFailedCheck = useCallback(() => {
    if (currentView.current === 'check-retry') retry.current?.();
  }, []);
  const ready = view === 'ready';
  const retryCheck = view === 'check-retry' ? retryFailedCheck : null;
  const scope = useMemo(
    () => ({ ready, canSend, onChecked, retryCheck }),
    [ready, canSend, onChecked, retryCheck]
  );

  useLayoutEffect(() => {
    let controller: AbortController | undefined;
    let lastCheck = -Infinity;

    function show(next: View) {
      currentView.current = next;
      setView(next);
    }

    function leave(destination: 'login' | 'dashboard') {
      leaving.current = true;
      checkedListeners.current.forEach(listener => listener(false));
      flushSync(() => show(wasConfirmed(currentView.current) ? 'leaving-hidden' : 'left'));
      disarmAccountTabUnloadWarning();
      queryClient.clear();
      globalThis.location.replace(`${landing}/${destination}`);
    }

    function showCheckInProgress(marker: string | null) {
      if (currentView.current === 'retry') show('pending');
      if (currentView.current === 'restore-retry') show('restoring');
      if (keepsContentVisible(currentView.current))
        show(marker === confirmedMarker.current ? 'checking' : 'restoring');
    }

    async function check(force = false) {
      if (leaving.current || isAccountTabLeaving()) return;
      if (!force && (controller || Date.now() - lastCheck < CHECK_INTERVAL_MS)) return;
      controller?.abort();
      const request = new AbortController();
      controller = request;
      lastCheck = Date.now();
      const marker = readAccountTabMarker();
      showCheckInProgress(marker);

      function reportCheckFailure() {
        if (currentView.current === 'restoring') show('restore-retry');
        else if (currentView.current === 'checking') show('check-retry');
        else if (currentView.current === 'pending') show('retry');
      }

      try {
        const present = await readPresentViewer(request.signal).catch(() => undefined);
        if (request.signal.aborted || isAccountTabLeaving()) return;
        // A newer storage change can be readable before its event reaches this document.
        if (readAccountTabMarker() !== marker) {
          void check(true);
          return;
        }
        if (present === undefined) {
          reportCheckFailure();
          return;
        }
        if (present !== viewer) {
          leave(present === null || present === '' ? 'login' : 'dashboard');
          return;
        }
        if (marker !== viewer) writeAccountTabMarker(viewer);
        confirmedMarker.current = readAccountTabMarker() === null ? null : viewer;
        show('ready');
        checkedListeners.current.forEach(listener => listener(true));
      } finally {
        if (controller === request) controller = undefined;
      }
    }

    function onStorage(event: StorageEvent) {
      if (event.key === ACCOUNT_TAB_MARKER || event.key === null) void check(true);
    }

    function onPageShow(event: PageTransitionEvent) {
      if (
        event.persisted &&
        (keepsContentVisible(currentView.current) || currentView.current === 'restore-retry')
      ) {
        flushSync(() => show('restoring'));
      }
      void check(event.persisted);
    }

    function onVisible() {
      if (document.visibilityState === 'visible') void check();
    }

    function onFocus() {
      void check();
    }

    retry.current = () => void check(true);
    window.addEventListener('storage', onStorage);
    window.addEventListener('pageshow', onPageShow);
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisible);
    if (leaving.current || isAccountTabLeaving()) show('left');
    else if (readAccountTabMarker() === viewer) {
      confirmedMarker.current = viewer;
      // A reconnected effect can have aborted a check. The marker alone cannot complete it.
      const { current } = currentView;
      show(current === 'checking' || current === 'check-retry' ? 'check-retry' : 'ready');
    } else {
      // Next can reconnect this effect with the previous route's view still mounted.
      show(wasConfirmed(currentView.current) ? 'restoring' : 'pending');
      void check(true);
    }

    return () => {
      controller?.abort();
      retry.current = null;
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('pageshow', onPageShow);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [landing, queryClient, viewer]);

  const hideContent = !keepsContentVisible(view);
  useLayoutEffect(() => {
    if (!hideContent) return;
    const { dataset } = document.body;
    dataset.accountTabConcealed = String(Number(dataset.accountTabConcealed ?? 0) + 1);
    return () => {
      const count = Number(dataset.accountTabConcealed) - 1;
      if (count > 0) dataset.accountTabConcealed = String(count);
      else delete dataset.accountTabConcealed;
    };
  }, [hideContent]);

  useLayoutEffect(() => {
    if (!content.current || fragmentFinished.current) return;
    // Interaction during confirmation also cancels the pending fragment.
    const fragment = watchFragment(content.current, () => {
      fragmentFinished.current = true;
    });
    if (!fragment) return;
    revealFragment.current = fragment.reveal;
    return () => {
      revealFragment.current = null;
      fragment.stop();
    };
  }, []);

  useLayoutEffect(() => {
    if (view === 'ready') revealFragment.current?.();
  }, [view]);

  return (
    <div className={hideContent ? `contents ${styles.concealed}` : 'contents'}>
      {view !== 'left' ? (
        <div
          ref={content}
          className={hideContent ? 'hidden' : 'contents'}
          hidden={hideContent}
          inert={hideContent}
        >
          <AccountTabScope.Provider value={scope}>{children}</AccountTabScope.Provider>
        </div>
      ) : null}
      {view === 'retry' || view === 'restore-retry' ? (
        <Button type="button" className="pointer-events-auto" onClick={() => retry.current?.()}>
          {t('tryAgain')}
        </Button>
      ) : null}
    </div>
  );
}
