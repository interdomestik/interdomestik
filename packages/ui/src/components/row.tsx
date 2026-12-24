import { ChevronRight } from 'lucide-react';
import * as React from 'react';

import type { LinkAs } from '../lib/link-target';

/** Rows with a line between them. Inside a `Card` they take its inner edge. */
export function RowList({ children, ...props }: Readonly<React.ComponentPropsWithoutRef<'ul'>>) {
  // The stylesheet keeps the list a list for Safari with VoiceOver: see wp18-rows.css.
  return (
    <ul data-slot="row-list" {...props}>
      {children}
    </ul>
  );
}

export interface RowProps extends LinkAs {
  title: React.ReactNode;
  /** One line below. Without it the row may be 56 px high in work density. */
  detail?: React.ReactNode;
  /** One icon, decorative. */
  icon?: React.ReactNode;
  /** One `Status`. */
  status?: React.ReactNode;
  /** The whole row opens this page. */
  href?: string;
  /** The whole row is a button. Not together with `href`. */
  onSelect?: () => void;
  className?: string;
}

export function Row({
  title,
  detail,
  icon,
  status,
  href,
  onSelect,
  linkAs: LinkComponent = 'a',
  className,
}: Readonly<RowProps>) {
  const isTarget = Boolean(href ?? onSelect);
  const content = (
    <>
      {icon ? (
        <span data-slot="tile" aria-hidden="true">
          {icon}
        </span>
      ) : null}
      <span data-slot="row-text">
        <span data-slot="row-title">{title}</span>
        {detail ? <span data-slot="row-detail">{detail}</span> : null}
      </span>
      {status}
      {isTarget ? <ChevronRight data-slot="row-arrow" aria-hidden="true" /> : null}
    </>
  );
  const shared = { 'data-slot': 'row', 'data-lines': detail ? 2 : 1, className };
  let row = <div {...shared}>{content}</div>;
  if (href) {
    row = (
      <LinkComponent href={href} {...shared}>
        {content}
      </LinkComponent>
    );
  } else if (onSelect) {
    row = (
      <button type="button" onClick={onSelect} {...shared}>
        {content}
      </button>
    );
  }
  return <li>{row}</li>;
}
