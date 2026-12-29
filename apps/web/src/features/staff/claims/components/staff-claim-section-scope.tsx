'use client';

import {
  ClaimSectionScope,
  revealClaimSection,
} from '@/features/member/claims/components/member-claim-section';
import { focusPageRegion } from '@/components/shell/page-focus';
import { useLayoutEffect, useRef, type ComponentProps, type MouseEvent } from 'react';

function isVisibleSection(section: HTMLElement) {
  if (section.closest('[hidden], [inert]')) return false;
  if (getComputedStyle(section).visibility !== 'visible') return false;
  for (let node: HTMLElement | null = section; node; node = node.parentElement) {
    if (getComputedStyle(node).display === 'none') return false;
  }
  return true;
}

function findSection(scope: HTMLElement, hash: string) {
  return Array.from(scope.querySelectorAll<HTMLElement>('[id]')).find(
    node => hash === '#' + node.id && isVisibleSection(node)
  );
}

function landOnSection(section: HTMLElement) {
  revealClaimSection(section);
  if (document.activeElement !== section) focusPageRegion(section);
  section.scrollIntoView?.({ block: 'start' });
}

function watchSectionArrival(scope: HTMLElement, hash: string) {
  let frame = 0;
  const events = new AbortController();
  const observer = new MutationObserver(schedule);

  function stop() {
    events.abort();
    observer.disconnect();
    cancelAnimationFrame(frame);
  }

  function land() {
    frame = 0;
    if (location.hash !== hash) {
      stop();
      return;
    }
    const section = findSection(scope, hash);
    if (!section || section.hasAttribute('data-claim-row-placeholder')) return;
    stop();
    landOnSection(section);
  }

  // Let layout effects and the router's scroll restoration finish before landing.
  function schedule() {
    if (!frame) frame = requestAnimationFrame(land);
  }

  const options = { capture: true, signal: events.signal };
  window.addEventListener('pointerdown', stop, options);
  window.addEventListener('keydown', stop, options);
  window.addEventListener('click', stop, options);
  const visibilityAttributes = ['hidden', 'inert', 'style', 'class'];
  observer.observe(scope, {
    childList: true,
    subtree: true,
    attributeFilter: [...visibilityAttributes, 'data-claim-row-placeholder'],
  });
  for (let node = scope.parentElement; node; node = node.parentElement) {
    observer.observe(node, { attributeFilter: visibilityAttributes });
  }
  schedule();
  return stop;
}

function jumpToSection(event: MouseEvent<HTMLDivElement>) {
  if (
    event.defaultPrevented ||
    event.button ||
    event.ctrlKey ||
    event.metaKey ||
    event.altKey ||
    event.shiftKey ||
    !(event.target instanceof Element)
  )
    return;
  const hash = event.target.closest('a[data-claim-row-jump="section"]')?.getAttribute('href');
  if (!hash) return;
  const section = findSection(event.currentTarget, hash);
  if (!section) return;

  event.preventDefault();
  // Keep the case's return path one browser Back away and leave a reloadable address.
  if (location.hash !== hash) history.replaceState(history.state, '', hash);
  landOnSection(section);
}

export function StaffClaimSectionScope({
  queueDestinations,
  ...props
}: ComponentProps<typeof ClaimSectionScope> & { queueDestinations: readonly string[] }) {
  const workspace = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const scope = workspace.current;
    const hash = location.hash;
    if (scope && queueDestinations.some(id => hash === '#' + id)) {
      return watchSectionArrival(scope, hash);
    }
  }, [queueDestinations]);

  return (
    <div ref={workspace} onClickCapture={jumpToSection}>
      <ClaimSectionScope {...props} id="staff-case-workspace" />
    </div>
  );
}
