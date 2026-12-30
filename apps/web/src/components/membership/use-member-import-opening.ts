import { useLayoutEffect, useRef, useState } from 'react';

/**
 * The number of this opening of an import screen, or null while it is not open. The router can hide
 * a page and show it again as it was, beside a later page of the same tab. An import screen never
 * comes back like that: hiding ends it with all it holds, and showing opens a new one, which starts
 * from what the tab remembers at that moment. Both happen before the browser paints.
 */
export function useMemberImportOpening(): number | null {
  const [opening, setOpening] = useState<number | null>(null);
  const last = useRef(0);
  useLayoutEffect(() => {
    last.current += 1;
    setOpening(last.current);
    return () => setOpening(null);
  }, []);
  return opening;
}
