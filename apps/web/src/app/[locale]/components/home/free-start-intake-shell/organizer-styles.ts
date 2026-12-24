const ACTION =
  'inline-flex min-h-[3.125rem] items-center justify-center gap-2.5 rounded-lg px-5 py-3 text-base font-[650] outline-none transition-colors focus-visible:ring-[3px] focus-visible:ring-ring focus-visible:ring-offset-2 motion-reduce:transition-none forced-colors:border forced-colors:focus-visible:outline disabled:cursor-not-allowed disabled:opacity-60';

export const PRIMARY_ACTION_CLASS = `${ACTION} bg-primary text-primary-foreground hover:bg-[hsl(var(--primary-hover))]`;

export const SECONDARY_ACTION_CLASS = `${ACTION} border border-[hsl(var(--border-strong))] bg-card text-primary hover:bg-primary-soft`;
