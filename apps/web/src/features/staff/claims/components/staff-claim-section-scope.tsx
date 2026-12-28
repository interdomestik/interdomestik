'use client';

import {
  ClaimSectionScope,
  revealClaimSection,
} from '@/features/member/claims/components/member-claim-section';
import { useLayoutEffect, type ComponentProps } from 'react';

const workspaceId = 'staff-case-workspace';

export function StaffClaimSectionScope({
  queueDestinations,
  ...props
}: ComponentProps<typeof ClaimSectionScope> & { queueDestinations: readonly string[] }) {
  useLayoutEffect(() => {
    const scope = document.getElementById(workspaceId);
    if (!scope) return;
    let pendingSection: MutationObserver | undefined;

    const focus = (section: HTMLElement) => {
      revealClaimSection(section);
      section.tabIndex = -1;
      section.focus({ preventScroll: true });
      section.scrollIntoView?.({ block: 'start' });
    };

    const focusArrival = () => {
      pendingSection?.disconnect();
      const id = queueDestinations.find(section => location.hash === '#' + section);
      if (!id) return;
      const section = document.getElementById(id);
      if (!section || !scope.contains(section)) return;
      focus(section);
      if (!section.hasAttribute('data-claim-row-placeholder')) return;

      pendingSection = new MutationObserver(() => {
        const ready = document.getElementById(id);
        if (!ready || ready.hasAttribute('data-claim-row-placeholder')) return;
        pendingSection?.disconnect();
        if (document.activeElement === document.body || document.activeElement === section) {
          focus(ready);
        }
      });
      pendingSection.observe(scope, { subtree: true, childList: true });
    };

    focusArrival();
    window.addEventListener('hashchange', focusArrival);
    return () => {
      pendingSection?.disconnect();
      window.removeEventListener('hashchange', focusArrival);
    };
  }, [queueDestinations]);

  return <ClaimSectionScope {...props} id={workspaceId} />;
}
