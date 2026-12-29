'use client';

import { useLayoutEffect, type RefObject } from 'react';

import { revealClaimSection } from './member-claim-section';

// React Activity hides a cached route with an inline `display: none`; WebKit can leave focus on an
// element inside it. Such focus is not a place the user chose on the visible page.
function isRendered(element: Element) {
  if (!element.isConnected) return false;
  for (let node: Element | null = element; node; node = node.parentElement) {
    if (getComputedStyle(node).display === 'none') return false;
  }
  return true;
}

export function focusInformationRequestCard(target: HTMLElement) {
  revealClaimSection(target);
  target.focus({ preventScroll: true });
  // Instant movement also respects reduced motion; the card's scroll margin clears the header.
  target.scrollIntoView?.({ block: 'start', behavior: 'instant' });
}

/**
 * Lands an `#information-request-…` fragment (the member dashboard's open-request link) on the
 * matching card of this list. Next's fragment handler only scrolls, and drops a fragment whose
 * target is absent when a route loading state commits. Only this list's own cards are searched,
 * never a hidden cached copy holding the same id.
 *
 * The effect runs when the list appears (first mount, a recovered read) and whenever its cached
 * route copy is revealed again (React Activity re-runs layout effects), so every arrival at the URL
 * lands; data refreshes during one visit do not re-run it. Focus the user placed on a visible
 * element outside this list is never taken.
 *
 * Layout effects run before the read recovery's passive effect, so after a keyboard retry the
 * matching card wins; with no match the recovery keeps its region fallback.
 */
export function useInformationRequestArrival(
  list: RefObject<HTMLElement | null>,
  enabled: boolean
) {
  useLayoutEffect(() => {
    const container = list.current;
    const hash = window.location.hash;
    if (!enabled || !container || !hash.startsWith('#information-request-')) return;
    const target = Array.from(container.children).find(
      (node): node is HTMLElement =>
        node instanceof HTMLElement && node.id !== '' && hash === `#${encodeURIComponent(node.id)}`
    );
    if (!target) return;
    const active = document.activeElement;
    const userFocus =
      active !== null &&
      active !== document.body &&
      !container.contains(active) &&
      isRendered(active);
    if (userFocus) return;
    focusInformationRequestCard(target);
  }, [list, enabled]);
}
