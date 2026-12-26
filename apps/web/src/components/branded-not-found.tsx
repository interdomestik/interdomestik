import { Button } from '@interdomestik/ui';
import { SearchX } from 'lucide-react';
import Link from 'next/link';
import { StateScreen } from './state-screen';

type NotFoundCopy = Readonly<{ title: string; description: string; backHome: string }>;

/** Which boundary rendered: E2E gates tell the locale not-found apart from the error boundary. */
export type NotFoundScope = 'locale' | 'root';

/** What already stands around the page: nothing, the public header and footer, or a role shell. */
export type NotFoundFrame = 'none' | 'public' | 'shell';

export function BrandedNotFound({
  copy,
  homeHref,
  scope,
  frame = 'none',
}: Readonly<{
  copy: NotFoundCopy;
  homeHref: string;
  scope: NotFoundScope;
  frame?: NotFoundFrame;
}>): React.JSX.Element {
  return (
    <StateScreen
      kind="empty"
      icon={<SearchX />}
      title={copy.title}
      description={copy.description}
      homeHref={frame === 'none' ? homeHref : undefined}
      as={frame === 'shell' ? 'section' : 'main'}
      testId="not-found-page"
      notFoundScope={`${scope}-not-found`}
    >
      <Button asChild>
        <Link href={homeHref}>{copy.backHome}</Link>
      </Button>
    </StateScreen>
  );
}
