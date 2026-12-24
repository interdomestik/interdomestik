import { Button, StateBlock } from '@interdomestik/ui';

export type MemberPortalRegionCopy = Readonly<{ error: string; loading: string }>;

type BoundaryProps = Readonly<
  | { copy: MemberPortalRegionCopy; state: 'loading' }
  | {
      copy: MemberPortalRegionCopy;
      headingLevel?: 2 | 3;
      /** What is kept although the read failed. */
      kept: string;
      locale: string;
      retry: string;
      state: 'error';
    }
>;

/** One region of the member home while it loads or after its read failed. */
export function MemberPortalRegionBoundary(props: BoundaryProps) {
  const { copy } = props;
  if (props.state === 'loading')
    return (
      <div aria-busy="true" data-region-state="loading">
        <StateBlock kind="waiting" title={copy.loading} />
      </div>
    );
  return (
    <div data-region-state="error">
      <StateBlock
        kind="error"
        title={copy.error}
        headingLevel={props.headingLevel}
        description={props.kept}
        action={
          <Button asChild variant="outline">
            {/* A full load: it asks the server for every region again. */}
            <a href={`/${props.locale}/member`}>{props.retry}</a>
          </Button>
        }
      />
    </div>
  );
}
