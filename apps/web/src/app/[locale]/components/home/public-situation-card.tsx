import type { LucideIcon } from 'lucide-react';

/** One tile for each of the four situations: the same size and weight, so none looks preferred. */
export const situationCardClassName =
  'flex h-full min-h-16 items-center gap-[10px] rounded-xl border border-[hsl(var(--border-strong))] px-[12px] py-2 text-card-foreground transition-colors hover:bg-primary-soft focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring focus-visible:ring-offset-2 motion-reduce:transition-none forced-colors:focus-visible:outline';

type PublicSituationCardBodyProps = Readonly<{ icon: LucideIcon; label: string }>;

export function PublicSituationCardBody({ icon: Icon, label }: PublicSituationCardBodyProps) {
  return (
    <>
      <Icon aria-hidden="true" className="h-[22px] w-[22px] shrink-0 text-primary" />
      <span className="min-w-0 text-[0.95rem] font-[640] leading-snug [overflow-wrap:anywhere]">
        {label}
      </span>
    </>
  );
}
