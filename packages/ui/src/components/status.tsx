import * as React from 'react';

/** turn = the reader acts, waiting = someone else acts, attention = look, done, failed. */
export type StatusTone = 'turn' | 'waiting' | 'attention' | 'done' | 'failed';

export interface StatusProps extends React.HTMLAttributes<HTMLSpanElement> {
  tone: StatusTone;
  /** The word. Colour and mark never stand alone. */
  children: React.ReactNode;
}

export function Status({ tone, children, ...props }: Readonly<StatusProps>) {
  return (
    <span data-slot="status" data-tone={tone} {...props}>
      <span data-slot="status-mark" aria-hidden="true" />
      <span>{children}</span>
    </span>
  );
}
