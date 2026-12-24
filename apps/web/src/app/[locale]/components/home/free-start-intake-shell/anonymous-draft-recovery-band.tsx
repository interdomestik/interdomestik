'use client';

import { useTranslations } from 'next-intl';

import type { useAnonymousDraftRecovery } from './use-anonymous-draft-recovery';

type Props = Readonly<{ recovery: ReturnType<typeof useAnonymousDraftRecovery> }>;
type RecoveryCopy = Readonly<{
  body: string;
  continue: string;
  discard: string;
  eyebrow: string;
  heading: string;
  offerBody: string;
  offerHeading: string;
  privateDevice: string;
  status: Record<
    'conflict' | 'discarded' | 'retained' | 'saved' | 'secure' | 'unavailable',
    string
  >;
}>;

function getRecoveryStatus(copy: RecoveryCopy, recovery: Props['recovery']) {
  if (recovery.state === 'retained') return copy.status.retained;
  if (recovery.state === 'offer') return copy.offerBody;
  return copy.status[recovery.state as keyof RecoveryCopy['status']];
}

// The bounded branches intentionally mirror the explicit recovery states.
// prettier-ignore
export function AnonymousDraftRecoveryBand({ recovery }: Props) { // NOSONAR
  const t = useTranslations('freeStart');
  const secureCopy = JSON.parse(String(t.raw('secureSave'))) as {
    recovery: RecoveryCopy;
    startAnother: string;
  };
  const disclosure = t.raw('localRecoveryDisclosure') as {
    eligible: string;
    lifecycle: string;
    securePath: string;
  };
  const copy = secureCopy.recovery;
  if (recovery.state === 'idle') return null;

  const hasOffer = Boolean(recovery.offer);
  const fresh = recovery.state === 'discarded';
  const retained = recovery.state === 'retained';
  const recoverable =
    hasOffer || retained || recovery.state === 'saved' || recovery.state === 'conflict';
  const status = getRecoveryStatus(copy, recovery);
  let heading = status;
  if (recoverable && !retained) heading = copy.heading;
  if (hasOffer) heading = copy.offerHeading;

  return (
    <section
      data-testid={hasOffer ? 'anonymous-draft-recovery-offer' : 'anonymous-draft-recovery-status'}
      aria-labelledby="anonymous-draft-recovery-heading"
      aria-busy={recovery.pending}
      className={`break-words rounded-panel border border-[hsl(var(--info-border))] bg-primary-soft text-foreground ${hasOffer ? '-mx-4 p-2 sm:mx-0 sm:p-3' : 'p-4'}`}
    >
      {recoverable && !retained ? (
        <p className="text-sm font-semibold text-primary">
          {copy.eyebrow}
        </p>
      ) : null}
      <h3 id="anonymous-draft-recovery-heading" tabIndex={-1} className="mt-1 scroll-mt-24 text-lg font-bold text-foreground outline-none">
        {heading}
      </h3>
      {recoverable ? (
        <>
          {!retained ? <p className={hasOffer ? "mt-1 text-sm leading-5" : "mt-1 text-sm leading-6"}>{copy.body}</p> : null}
          {hasOffer ? (
            <div className="mt-1 space-y-1 text-sm leading-5">
              <p className="leading-5">{copy.offerBody}</p>
              <p className="leading-5">{disclosure.eligible}</p>
              <p className="leading-5">{disclosure.lifecycle}</p>
              <p className="leading-5">{disclosure.securePath}</p>
            </div>
          ) : null}
          <p className="mt-1 text-sm leading-5 text-muted-foreground">{copy.privateDevice}</p>
        </>
      ) : null}
      <p
        role="status"
        aria-live="polite"
        aria-atomic="true"
        className={hasOffer || !recoverable ? 'sr-only' : 'mt-2 text-sm font-semibold'}
      >
        {status}
      </p>
      <div className={hasOffer ? "mt-1 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap" : "mt-3 flex flex-wrap gap-3"}>
        {hasOffer ? (
          <button
            type="button"
            disabled={recovery.pending}
            onClick={recovery.resume}
            className="min-h-12 min-w-0 whitespace-normal rounded-lg bg-primary px-3 text-base font-bold text-white outline-none focus-visible:ring-[3px] focus-visible:ring-ring focus-visible:ring-offset-2 sm:px-4"
          >
            {copy.continue}
          </button>
        ) : null}
        {recoverable || fresh ? (
          <button
            type="button"
            disabled={recovery.pending}
            onClick={recovery.discard}
            className={`min-h-12 rounded-lg border border-[hsl(var(--border-strong))] bg-card font-bold text-primary outline-none focus-visible:ring-[3px] focus-visible:ring-ring ${hasOffer ? 'min-w-0 whitespace-normal px-3 text-base sm:px-4' : 'px-4'}`}
          >
            {fresh ? secureCopy.startAnother : copy.discard}
          </button>
        ) : null}
      </div>
    </section>
  );
}
