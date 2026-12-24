import type { ReactNode, RefObject } from 'react';
import { SentNotice } from './sent-notice';

export type PublicJourneyLiveMode = 'off' | 'polite' | 'assertive';

type PublicJourneyFrameProps = Readonly<{
  children: ReactNode;
  contentRef: RefObject<HTMLDivElement | null>;
  eyebrow: string;
  headingId: string;
  intro: string;
  liveMode: PublicJourneyLiveMode;
  privacy: string;
  testId: string;
}>;

export function PublicJourneyFrame(props: PublicJourneyFrameProps) {
  return (
    <section
      id="free-start-intake"
      data-testid={props.testId}
      data-wp18-theme="public"
      className="scroll-mt-24 border-t border-border bg-card [overflow-wrap:anywhere]"
    >
      <SentNotice detail={props.privacy} />
      <div className="mx-auto w-full max-w-[74rem] px-[16px] pb-12 pt-6 sm:px-6 sm:pb-16 sm:pt-9">
        <div className="max-w-[40rem] space-y-6">
          <div className="space-y-1 text-muted-foreground">
            <p className="font-[640] text-foreground">{props.eyebrow}</p>
            <p>{props.intro}</p>
          </div>
          <div
            ref={props.contentRef}
            aria-live={props.liveMode}
            aria-atomic="true"
            aria-labelledby={props.headingId}
          >
            {props.children}
          </div>
        </div>
      </div>
    </section>
  );
}
