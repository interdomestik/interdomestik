import { PublicBrandMark } from '@/app/[locale]/components/home/public-brand-mark';
import { StateBlock } from '@interdomestik/ui';
import type { ReactNode } from 'react';

type StateScreenProps = Readonly<{
  kind: 'empty' | 'error';
  title: string;
  /** What can be done. */
  description: string;
  icon?: ReactNode;
  /** The way on and the way back: one or two `Button`s. */
  children?: ReactNode;
  /** With it the screen stands alone and has its own bar; without it the frame of the page stays. */
  homeHref?: string;
  /** `section` where the frame of the page already owns the <main> landmark. */
  as?: 'main' | 'section' | 'div';
  testId?: string;
  notFoundScope?: string;
}>;

/** The one form of a page that cannot show its content: failed, not found, no access. */
export function StateScreen({
  kind,
  title,
  description,
  icon,
  children,
  homeHref,
  as: Region = 'div',
  testId,
  notFoundScope,
}: StateScreenProps): React.JSX.Element {
  return (
    <div
      data-wp18-theme="state"
      className={homeHref ? 'min-h-dvh bg-background text-foreground' : undefined}
    >
      {homeHref ? (
        <header className="border-b border-border bg-card pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] pt-[env(safe-area-inset-top)]">
          <div className="mx-auto flex min-h-[4.75rem] w-full max-w-[74rem] items-center px-3 sm:px-6">
            {/* A document navigation: it also leaves a failed client state behind. */}
            <a
              href={homeHref}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg text-[1.08rem] font-[730] tracking-[-0.045em] focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring focus-visible:ring-offset-2 forced-colors:focus-visible:outline sm:text-[1.35rem]"
            >
              <PublicBrandMark className="size-[1.625rem] shrink-0 text-primary sm:size-8" />
              Interdomestik
            </a>
          </div>
        </header>
      ) : null}
      <Region
        aria-label={Region === 'section' ? title : undefined}
        data-testid={testId}
        data-not-found-scope={notFoundScope}
        className="mx-auto w-full max-w-[74rem] px-5 py-4 [overflow-wrap:anywhere] sm:px-6 sm:py-10"
      >
        <StateBlock
          kind={kind}
          title={title}
          description={description}
          icon={icon}
          headingLevel={1}
          action={
            children ? <div className="mt-2 flex flex-wrap gap-3">{children}</div> : undefined
          }
        />
      </Region>
    </div>
  );
}
