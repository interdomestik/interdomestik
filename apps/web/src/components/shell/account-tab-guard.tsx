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
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import styles from './account-tab-guard.module.css';
import { focusPageRegion } from './page-focus';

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
  const elements = template.content.querySelectorAll('[data-viewer]');
  const viewer = elements[0]?.getAttribute('data-viewer');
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
  'pending' | 'ready' | 'restoring' | 'retry' | 'restore-retry' | 'leaving-hidden' | 'left';

function wasConfirmed(view: View): boolean {
  return (
    view === 'ready' ||
    view === 'restoring' ||
    view === 'restore-retry' ||
    view === 'leaving-hidden'
  );
}

function revealFragment(content: HTMLDivElement | null) {
  const fragment = window.location.hash.slice(1);
  if (!fragment) return;
  let id = fragment;
  try {
    id = decodeURIComponent(fragment);
  } catch {
    // A fragment with invalid percent escapes may still match a literal ID.
  }
  const target = document.getElementById(id);
  if (!target || !content?.contains(target)) return;
  target.focus({ preventScroll: true });
  if (
    document.activeElement !== target &&
    target.tabIndex === -1 &&
    !target.hasAttribute('tabindex')
  ) {
    focusPageRegion(target);
  }
  target.scrollIntoView();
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
  const revealed = useRef(false);

  useLayoutEffect(() => {
    let controller: AbortController | undefined;
    let lastCheck = -Infinity;

    function show(next: View) {
      currentView.current = next;
      setView(next);
    }

    function leave(destination: 'login' | 'dashboard') {
      leaving.current = true;
      flushSync(() => show(wasConfirmed(currentView.current) ? 'leaving-hidden' : 'left'));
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
      if (currentView.current === 'retry') show('pending');
      if (currentView.current === 'restore-retry') show('restoring');

      try {
        const present = await readPresentViewer(request.signal).catch(() => undefined);
        if (request.signal.aborted || isAccountTabLeaving()) return;
        // A newer storage change can be readable before its event reaches this document.
        if (readAccountTabMarker() !== marker) {
          void check(true);
          return;
        }
        if (present === undefined) {
          if (currentView.current === 'restoring') show('restore-retry');
          else if (currentView.current !== 'ready') show('retry');
          return;
        }
        if (present !== viewer) {
          leave(present === null || present === '' ? 'login' : 'dashboard');
          return;
        }
        if (marker !== viewer) writeAccountTabMarker(viewer);
        show('ready');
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
        (currentView.current === 'ready' || currentView.current === 'restore-retry')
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
    else if (readAccountTabMarker() === viewer) show('ready');
    else {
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

  const hideContent = view !== 'ready';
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
    if (view !== 'ready' || revealed.current) return;
    revealed.current = true;
    // The browser could not scroll to the fragment while the server HTML was hidden.
    revealFragment(content.current);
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
