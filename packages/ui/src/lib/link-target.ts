import type { ElementType } from 'react';

/** Where a part leads. The app passes its localized `Link` as `linkAs`; the default is `<a>`. */
export type LinkTarget = Readonly<{ href: string; label: string }>;

export type LinkAs = Readonly<{ linkAs?: ElementType }>;
