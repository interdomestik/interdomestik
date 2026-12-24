import { Inbox, TriangleAlert } from 'lucide-react';
import * as React from 'react';

import { Skeleton } from './skeleton';

interface SettledState {
  kind: 'empty' | 'error';
  /** What is so. */
  title: string;
  /** What can be done; after an error also what is kept. */
  description: React.ReactNode;
  /** One `Button`. */
  action?: React.ReactNode;
  icon?: React.ReactNode;
  /** 1 only where the block is the whole page. */
  headingLevel?: 1 | 2 | 3;
  className?: string;
}

interface WaitingState {
  kind: 'waiting';
  /** The named status, read out by assistive technology. */
  title: string;
  /** Grey lines in the shape of the content; three plain lines without it. */
  placeholder?: React.ReactNode;
  className?: string;
}

export type StateBlockProps = Readonly<SettledState> | Readonly<WaitingState>;

const LINES = ['w-2/3', 'w-full', 'w-1/2'];

export function StateBlock(props: StateBlockProps) {
  if (props.kind === 'waiting') {
    return (
      <div data-slot="state-block" data-kind="waiting" className={props.className}>
        <output>{props.title}</output>
        <div aria-hidden="true" data-slot="state-placeholder">
          {props.placeholder ??
            LINES.map(width => <Skeleton key={width} className={`h-4 ${width}`} />)}
        </div>
      </div>
    );
  }
  const { kind, title, description, action, headingLevel = 2, className } = props;
  const Heading = `h${headingLevel}` as const;
  const icon = props.icon ?? (kind === 'error' ? <TriangleAlert /> : <Inbox />);
  return (
    <div
      data-slot="state-block"
      data-kind={kind}
      role={kind === 'error' ? 'alert' : undefined}
      className={className}
    >
      <span data-slot="tile" aria-hidden="true">
        {icon}
      </span>
      <Heading>{title}</Heading>
      <div data-slot="state-text">{description}</div>
      {action}
    </div>
  );
}
