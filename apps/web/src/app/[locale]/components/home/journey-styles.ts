/** The one question or outcome of a view. The scoped theme sizes headings, hence the `!`. */
export const QUESTION_HEADING_CLASS =
  '!text-[min(1.75rem,12vw)] !font-[680] !leading-[1.12] !tracking-[-0.035em] outline-none min-[900px]:!text-[2.25rem]';

/** A label inside that headline: the theme sizes labels too, so it takes the size of the headline. */
export const QUESTION_LABEL_CLASS = '!text-[1em] !leading-[inherit]';

/** One answer: the whole row is the target and moves on. */
export const ANSWER_CLASS =
  'group flex w-full items-center justify-between gap-4 !min-h-16 rounded-lg border border-[hsl(var(--border-strong))] bg-card px-[1.125rem] py-3.5 text-left !text-[1.0625rem] !font-[640] tracking-[-0.015em] text-foreground transition-colors hover:border-primary hover:bg-primary-soft focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring focus-visible:ring-offset-2 aria-pressed:border-primary aria-pressed:bg-primary-soft motion-reduce:transition-none forced-colors:focus-visible:outline';

export const ANSWER_ARROW_CLASS =
  'h-5 w-5 shrink-0 text-primary transition-transform group-hover:translate-x-1 motion-reduce:transform-none motion-reduce:transition-none';

export const BACK_ACTION_CLASS =
  'inline-flex items-center gap-2 rounded-lg px-1 text-left font-[640] text-primary underline decoration-1 underline-offset-4 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring forced-colors:focus-visible:outline';

export const MAIN_ACTION_CLASS =
  'group flex w-full items-center justify-between gap-4 !min-h-[3.75rem] rounded-lg bg-primary px-5 py-3 text-left font-[650] text-primary-foreground transition-colors hover:bg-[hsl(var(--primary-hover))] focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring focus-visible:ring-offset-2 motion-reduce:transition-none forced-colors:border forced-colors:focus-visible:outline';
