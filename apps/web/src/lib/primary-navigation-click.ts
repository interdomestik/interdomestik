import type { MouseEvent } from 'react';

/** A plain click that the page may answer itself; a modified one opens another tab. */
export function isPrimaryNavigationClick(event: MouseEvent<HTMLElement>): boolean {
  return event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
}
