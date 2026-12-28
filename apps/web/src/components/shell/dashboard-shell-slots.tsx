'use client';

import { CommandMenuTrigger } from '@/components/dashboard/command-menu-trigger';
import { PortalSurfaceIndicator } from '@/components/dashboard/portal-surface-indicator';
import { NotificationBell } from '@/components/notifications';
import type { ClientShellUser } from './client-shell-user';
import type { FrameMenu } from './frame-menu';

/** What the frame's bar shows besides its menu: the place, read out, and the office's search and bell. */
export function useDashboardShellSlots(user: ClientShellUser, theme?: FrameMenu['audience']) {
  return {
    context: <PortalSurfaceIndicator role={user.role} className="min-w-0 max-w-full flex-wrap" />,
    tools: (
      <>
        <CommandMenuTrigger theme={theme} />
        <NotificationBell subscriberId={user.id} prefetchNotifications={false} />
      </>
    ),
  };
}
