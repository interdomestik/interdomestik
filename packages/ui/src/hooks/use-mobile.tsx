import * as React from 'react';

const MOBILE_BREAKPOINT = 768;

/** `breakpoint` is the first width, in CSS pixels, that is no longer a phone. */
export function useIsMobile(breakpoint = MOBILE_BREAKPOINT) {
  const [isMobile, setIsMobile] = React.useState<boolean | undefined>(undefined);

  React.useEffect(() => {
    const mql = window.matchMedia(`(min-width: ${breakpoint}px)`);
    // Mobile is the exact inverse of the desktop query, including fractional widths (767.5px):
    // an `innerWidth < 768` check rounds and can disagree with CSS for a moment.
    const onChange = () => setIsMobile(!mql.matches);
    mql.addEventListener('change', onChange);
    setIsMobile(!mql.matches);
    return () => mql.removeEventListener('change', onChange);
  }, [breakpoint]);

  return !!isMobile;
}
