// Panel and pagination controls for the case list.
export const CARD =
  'min-w-0 rounded-[var(--radius-panel)] border border-border bg-[hsl(var(--surface))] [overflow-wrap:anywhere] forced-colors:border-[CanvasText]';
export const STATE_PANEL = `${CARD} px-[min(1.25rem,6vw)]`;
const CONTROL =
  'inline-flex min-h-11 min-w-11 max-w-full items-center justify-center rounded-[var(--radius)] px-4 py-2 text-center text-base font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 forced-colors:border forced-colors:border-[CanvasText] forced-colors:focus-visible:outline';
export const PAGE_LINK = `${CONTROL} border border-foreground/60 aria-disabled:cursor-default aria-disabled:text-foreground/70 hover:bg-[hsl(var(--surface-strong))]`;
