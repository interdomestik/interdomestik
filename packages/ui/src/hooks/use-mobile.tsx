import * as React from 'react';

const MOBILE_BREAKPOINT = 768;
const DESKTOP_QUERY = `(min-width: ${MOBILE_BREAKPOINT}px)`;

export function useIsMobile() {
  const [isMobile, setIsMobile] = React.useState<boolean | undefined>(undefined);

  React.useEffect(() => {
    const mql = window.matchMedia(DESKTOP_QUERY);
    // Mobile is the exact inverse of the desktop query, including fractional widths (767.5px):
    // an `innerWidth < 768` check rounds and can disagree with CSS for a moment.
    const onChange = () => setIsMobile(!mql.matches);
    mql.addEventListener('change', onChange);
    setIsMobile(!mql.matches);
    return () => mql.removeEventListener('change', onChange);
  }, []);

  return !!isMobile;
}
