import { useEffect, useRef, useState } from 'react';

const INTAKE_FRAGMENT = '#free-start-intake';

/**
 * The public choices already ask what happened, so the intake waits for one of them.
 *
 * It opens for good with the first reason: a chosen situation, an offered copy, an account, or its
 * own fragment. A document navigation needs none of this, because the browser marks the target; a
 * link inside the app only changes the address, so the section is brought into view here.
 */
export function useIntakeOpened(reason: boolean) {
  const [opened, setOpened] = useState(reason);
  const sectionRef = useRef<HTMLElement>(null);
  const arrived = useRef(false);
  if (reason && !opened) setOpened(true);

  useEffect(() => {
    const onFragment = () => {
      if (globalThis.location.hash !== INTAKE_FRAGMENT) return;
      arrived.current = !sectionRef.current?.matches(':target');
      setOpened(true);
    };
    onFragment();
    globalThis.addEventListener('hashchange', onFragment);
    return () => globalThis.removeEventListener('hashchange', onFragment);
  }, []);
  useEffect(() => {
    if (!opened || !arrived.current) return;
    arrived.current = false;
    sectionRef.current?.scrollIntoView?.({ block: 'start', behavior: 'instant' });
  }, [opened]);

  return { opened, sectionRef };
}
