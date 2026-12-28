'use client';

import {
  ClaimSectionScope,
  revealClaimSection,
} from '@/features/member/claims/components/member-claim-section';
import { useLayoutEffect, type ComponentProps } from 'react';
import {
  SECTION_CASE_BASIS,
  SECTION_DOCUMENTS,
  SECTION_MESSAGES,
  SECTION_PROCEDURE,
  SECTION_REQUESTS,
} from './staff-claim-workspace-view';

const workspaceId = 'staff-case-workspace';
const queueDestinations = [
  SECTION_CASE_BASIS,
  SECTION_DOCUMENTS,
  SECTION_MESSAGES,
  SECTION_PROCEDURE,
  SECTION_REQUESTS,
];

export function StaffClaimSectionScope(props: ComponentProps<typeof ClaimSectionScope>) {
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
  }, []);

  return <ClaimSectionScope {...props} id={workspaceId} />;
}
