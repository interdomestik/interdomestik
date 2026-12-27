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
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import styles from './account-tab-guard.module.css';

const CHECK_INTERVAL_MS = 30_000;

async function readPresentViewer(signal: AbortSignal): Promise<string | null> {
  const response = await fetch('/api/account-tab', { cache: 'no-store', signal });
  if (response.status === 401) return null;
  if (!response.ok) throw new Error('Account check failed');
  const result: unknown = await response.json();
  if (
    typeof result !== 'object' ||
    result === null ||
    !('viewer' in result) ||
    typeof result.viewer !== 'string' ||
    !/^[a-f0-9]{24}$/.test(result.viewer)
  ) {
    throw new Error('Invalid account check');
  }
  return result.viewer;
}

type Props = Readonly<{ viewer: string; landing: string; children: ReactNode }>;
type View =
  'pending' | 'ready' | 'restoring' | 'retry' | 'restore-retry' | 'leaving-hidden' | 'left';

function hasMountedContent(view: View): boolean {
  return (
    view === 'ready' ||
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
  const retry = useRef<() => void>(null);
  const leaving = useRef(false);

  useEffect(() => {
    let current: View = 'pending';
    let controller: AbortController | undefined;
    let lastCheck = -Infinity;

    function show(next: View) {
      current = next;
      setView(next);
    }

    function leave(destination: 'login' | 'dashboard') {
      leaving.current = true;
      flushSync(() => show(hasMountedContent(current) ? 'leaving-hidden' : 'left'));
      disarmAccountTabUnloadWarning();
      queryClient.clear();
      globalThis.location.replace(`${landing}/${destination}`);
    }

    async function check(force = false) {
      if (leaving.current || isAccountTabLeaving()) return;
      if (!force && (controller || Date.now() - lastCheck < CHECK_INTERVAL_MS)) return;
      controller?.abort();
      const request = new AbortController();
      controller = request;
      lastCheck = Date.now();
      const marker = readAccountTabMarker();
      if (current === 'retry') show('pending');
      if (current === 'restore-retry') show('restoring');

      try {
        const present = await readPresentViewer(request.signal);
        if (request.signal.aborted || isAccountTabLeaving()) return;
        // A newer storage change can be readable before its event reaches this document.
        if (readAccountTabMarker() !== marker) {
          void check(true);
          return;
        }
        if (present !== viewer) {
          leave(present === null ? 'login' : 'dashboard');
          return;
        }
        if (marker !== viewer) writeAccountTabMarker(viewer);
        show('ready');
      } catch {
        if (request.signal.aborted || leaving.current) return;
        if (current === 'restoring') show('restore-retry');
        else if (current !== 'ready') show('retry');
      } finally {
        if (controller === request) controller = undefined;
      }
    }

    function onStorage(event: StorageEvent) {
      if (event.key === ACCOUNT_TAB_MARKER || event.key === null) void check(true);
    }

    function onPageShow(event: PageTransitionEvent) {
      if (event.persisted && (current === 'ready' || current === 'restore-retry')) {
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
    else if (readAccountTabMarker() === viewer) show('ready');
    else void check(true);

    return () => {
      controller?.abort();
      retry.current = null;
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('pageshow', onPageShow);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [landing, queryClient, viewer]);

  const hideMounted = hasMountedContent(view) && view !== 'ready';
  return (
    <div className={hideMounted ? `contents ${styles.concealed}` : 'contents'}>
      {hasMountedContent(view) ? (
        <div className={hideMounted ? 'hidden' : 'contents'} hidden={hideMounted}>
          {children}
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
