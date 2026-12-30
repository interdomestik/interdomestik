import { useLayoutEffect, useRef, type FocusEvent, type RefObject } from 'react';

export type FocusRequest<Target extends string> = Readonly<{ id: number; to: Target }>;

/**
 * Moves the focus once for each action of the user, to the card, field or control that answers it.
 * A new card is shown from its start, so that a phone shows its main action too.
 * A background change never moves it. Only when the focused control itself is gone it goes to the new
 * card heading.
 */
export function useMemberImportFocus<Target extends string>(
  region: RefObject<HTMLElement | null>,
  focus: FocusRequest<Target | 'card' | 'retry'>,
  targets: Readonly<Record<Target | 'card' | 'retry', string>>
) {
  // The first state asks for no focus, unless its screen replaced the one of another session.
  const served = useRef(0);
  const held = useRef<HTMLElement | null>(null);

  useLayoutEffect(() => {
    const root = region.current;
    if (!root) return;
    if (served.current !== focus.id) {
      const target = root.querySelector<HTMLElement>(targets[focus.to]);
      if (!target) return;
      served.current = focus.id;
      target.focus({ preventScroll: focus.to === 'card' });
      if (focus.to === 'card') target.scrollIntoView({ block: 'start' });
      return;
    }
    const active = document.activeElement;
    if (!held.current || (active && active !== document.body)) return;
    const back = held.current.isConnected
      ? held.current
      : root.querySelector<HTMLElement>(targets.card);
    back?.focus({ preventScroll: true });
  });

  return {
    onFocus: (event: FocusEvent<HTMLElement>) => {
      held.current = event.target;
    },
    onBlur: () => {
      // React reports no blur for a removed control, so this is the user leaving it.
      held.current = null;
    },
  };
}
