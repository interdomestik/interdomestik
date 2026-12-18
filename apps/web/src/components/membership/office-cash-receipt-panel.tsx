'use client';

import { Button } from '@interdomestik/ui';
import { useEffect, useId, useRef } from 'react';

type ReceiptPanelState =
  | { kind: 'idle' | 'pending' }
  | { kind: 'failed'; message: string; onRetry?: () => void }
  | { kind: 'recorded'; fiscalReference: string; internalReference: string };

type OfficeCashReceiptPanelProps = Readonly<{
  labels: {
    title: string;
    idle: string;
    pending: string;
    recorded: string;
    awaitingVerification: string;
    fiscalReference: string;
    internalReference: string;
    retry: string;
  };
  state: ReceiptPanelState;
}>;

export function OfficeCashReceiptPanel({ labels, state }: OfficeCashReceiptPanelProps) {
  const titleId = useId();
  const titleRef = useRef<HTMLHeadingElement>(null);
  const failureRef = useRef<HTMLParagraphElement>(null);
  const previousKind = useRef(state.kind);

  useEffect(() => {
    if (previousKind.current === 'pending' && state.kind === 'failed') {
      failureRef.current?.focus();
    }
    previousKind.current = state.kind;
  }, [state.kind]);

  return (
    <section
      aria-labelledby={titleId}
      className="space-y-3 rounded-xl border bg-card p-4 text-card-foreground"
    >
      <h2
        id={titleId}
        ref={titleRef}
        tabIndex={-1}
        className="text-base font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
      >
        {labels.title}
      </h2>
      <div role="status" aria-live="polite" className="space-y-1 text-sm">
        {state.kind === 'idle' && <p>{labels.idle}</p>}
        {state.kind === 'pending' && <p>{labels.pending}</p>}
        {state.kind === 'recorded' && (
          <>
            <p className="font-medium">{labels.recorded}</p>
            <p>{labels.awaitingVerification}</p>
          </>
        )}
      </div>

      <div aria-busy={state.kind === 'pending'}>
        {state.kind === 'recorded' && (
          <dl className="grid gap-3 text-sm sm:grid-cols-2">
            <div className="min-w-0">
              <dt>{labels.fiscalReference}</dt>
              <dd className="break-all font-medium">
                <bdi>{state.fiscalReference}</bdi>
              </dd>
            </div>
            <div className="min-w-0">
              <dt>{labels.internalReference}</dt>
              <dd className="break-all font-medium">
                <bdi>{state.internalReference}</bdi>
              </dd>
            </div>
          </dl>
        )}
      </div>

      {state.kind === 'failed' && (
        <div className="space-y-3">
          <p
            ref={failureRef}
            role="alert"
            tabIndex={-1}
            className="text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            {state.message}
          </p>
          {state.onRetry && (
            <Button
              type="button"
              variant="outline"
              className="min-h-11"
              onClick={() => {
                titleRef.current?.focus();
                state.onRetry?.();
              }}
            >
              {labels.retry}
            </Button>
          )}
        </div>
      )}
    </section>
  );
}
