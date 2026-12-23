import { ArrowLeft } from 'lucide-react';
import * as React from 'react';

import type { LinkAs, LinkTarget } from '../lib/link-target';

export interface PageHeadProps extends LinkAs {
  title: React.ReactNode;
  /** Id of the h1, for `aria-labelledby` or a focus target. */
  titleId?: string;
  /** The page above, named. For a record: the list with its search, filters and position. */
  back?: LinkTarget;
  /** One `Status`. */
  status?: React.ReactNode;
  /** One sentence. */
  description?: React.ReactNode;
  /** One `Button`. */
  action?: React.ReactNode;
  className?: string;
}

export function PageHead({
  title,
  titleId,
  back,
  status,
  description,
  action,
  linkAs: LinkComponent = 'a',
  className,
}: Readonly<PageHeadProps>) {
  return (
    <div data-slot="page-head" className={className}>
      {back ? (
        <LinkComponent href={back.href} data-slot="page-head-back">
          <ArrowLeft aria-hidden="true" />
          {back.label}
        </LinkComponent>
      ) : null}
      <div data-slot="page-head-title">
        <h1 id={titleId} tabIndex={titleId ? -1 : undefined}>
          {title}
        </h1>
        {status}
      </div>
      {description ? <p>{description}</p> : null}
      {action ? <div data-slot="page-head-action">{action}</div> : null}
    </div>
  );
}
