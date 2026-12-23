import { ArrowRight, type LucideIcon } from 'lucide-react';

/** Paddings and icons are in px: enlarged text gets the width, not the space around it. */
export const situationCardClassName =
  'group flex h-full min-h-[4.25rem] items-center gap-[12px] rounded-[1.0625rem] border border-border bg-card px-[16px] py-3 text-card-foreground transition-colors hover:border-primary focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring focus-visible:ring-offset-2 motion-reduce:transition-none forced-colors:focus-visible:outline sm:min-h-[5.5rem] sm:py-5';

type PublicSituationCardBodyProps = Readonly<{
  icon: LucideIcon;
  label: string;
  /** The tint pair of the icon tile. It is decoration: the label carries the meaning. */
  tone: string;
}>;

export function PublicSituationCardBody({ icon: Icon, label, tone }: PublicSituationCardBodyProps) {
  return (
    <>
      <Icon
        aria-hidden="true"
        className={`h-[44px] w-[44px] shrink-0 rounded-[14px] p-[10px] ${tone}`}
        strokeWidth={1.8}
      />
      <span className="min-w-0 flex-1 text-[1.04rem] font-[650] leading-snug tracking-[-0.02em]">
        {label}
      </span>
      <ArrowRight
        aria-hidden="true"
        className="h-[20px] w-[20px] shrink-0 text-primary transition-transform group-hover:translate-x-1 motion-reduce:transform-none motion-reduce:transition-none"
      />
    </>
  );
}
