import { useLayoutEffect, useRef, type FocusEvent, type RefObject } from 'react';
import { isCardConcealed, type State } from '../staff-import-state';

const TARGETS: Record<State['focus']['to'], string> = {
  card: '[data-card-heading]',
  file: '[data-import-file]',
  retry: '[data-import-retry]',
};

/**
 * Moves the focus once for each action of the user, to the card, field or control that answers it.
 * A background change never moves it. It only returns to where it was after the content was hidden,
 * or goes to the new card heading when the focused control itself is gone.
 */
export function useCardFocus(region: RefObject<HTMLElement | null>, state: State) {
  const served = useRef(state.focus.id);
  const held = useRef<HTMLElement | null>(null);
  const concealed = isCardConcealed(state);

  useLayoutEffect(() => {
    const root = region.current;
    if (!root) return;
    const active = document.activeElement;
    if (concealed) {
      // Hiding the content drops the browser's focus after this commit.
      if (active instanceof HTMLElement && root.contains(active)) held.current = active;
      return;
    }
    if (served.current !== state.focus.id) {
      const target = root.querySelector<HTMLElement>(TARGETS[state.focus.to]);
      if (!target) return;
      served.current = state.focus.id;
      target.focus();
      return;
    }
    if (!held.current || (active && active !== document.body)) return;
    const back = held.current.isConnected
      ? held.current
      : root.querySelector<HTMLElement>(TARGETS.card);
    back?.focus({ preventScroll: true });
  });

  return {
    onFocus: (event: FocusEvent<HTMLElement>) => {
      held.current = event.target;
    },
    onBlur: () => {
      // React reports no blur for a removed control, so this is the user leaving it.
      if (!concealed) held.current = null;
    },
  };
}
