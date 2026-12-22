import { useLayoutEffect, useRef, type FocusEvent, type RefObject } from 'react';

export type FocusRequest<Target extends string> = Readonly<{ id: number; to: Target }>;

/**
 * Moves the focus once for each action of the user, to the card, field or control that answers it.
 * A background change never moves it. It only returns to where it was after the content was hidden,
 * or goes to the new card heading when the focused control itself is gone.
 */
export function useMemberImportFocus<Target extends string>(
  region: RefObject<HTMLElement | null>,
  focus: FocusRequest<Target | 'card' | 'retry'>,
  targets: Readonly<Record<Target | 'card' | 'retry', string>>,
  concealed: boolean
) {
  const served = useRef(focus.id);
  const held = useRef<HTMLElement | null>(null);

  useLayoutEffect(() => {
    const root = region.current;
    if (!root) return;
    const active = document.activeElement;
    // The retry of a failed read stands beside the hidden content, not in it.
    if (concealed && (focus.to !== 'retry' || served.current === focus.id)) {
      // Hiding the content drops the browser's focus after this commit.
      if (active instanceof HTMLElement && root.contains(active)) held.current = active;
      return;
    }
    if (served.current !== focus.id) {
      const target = root.querySelector<HTMLElement>(targets[focus.to]);
      if (!target) return;
      served.current = focus.id;
      target.focus();
      return;
    }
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
      if (!concealed) held.current = null;
    },
  };
}
