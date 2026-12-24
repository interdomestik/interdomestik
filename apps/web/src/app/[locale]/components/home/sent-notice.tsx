import { Send } from 'lucide-react';

type SentNoticeProps = Readonly<{
  /** What has been sent so far, in a few words. */
  title?: string;
  /** Where the answers are kept. */
  detail?: string;
  testId?: string;
}>;

/** The line above every question: what has been sent and what is kept. */
export function SentNotice({ detail, testId, title }: SentNoticeProps) {
  return (
    <div data-testid={testId} className="border-b border-border">
      <div className="mx-auto flex w-full max-w-[74rem] items-center gap-3 px-[16px] py-2.5 sm:px-6">
        <Send aria-hidden="true" className="h-[20px] w-[20px] shrink-0" />
        <p className="min-w-0 leading-snug text-muted-foreground">
          {title ? <strong className="block font-[650] text-foreground">{title}</strong> : null}
          {detail ? <span className={title ? undefined : 'text-foreground'}>{detail}</span> : null}
        </p>
      </div>
    </div>
  );
}
