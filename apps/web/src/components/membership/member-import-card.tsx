import { Badge, cn } from '@interdomestik/ui';
import { useId, type ReactNode } from 'react';

export type CardTone = 'plain' | 'info' | 'warning' | 'success';

// Each tone is a pair of the scoped WP-18 theme. The tag always names the state in words.
const TONES: Record<CardTone, string> = {
  plain: 'border-border bg-card',
  info: 'border-[hsl(var(--info-border))] bg-card',
  warning: 'border-[hsl(var(--warning-border))] bg-[hsl(var(--warning-surface))]',
  success: 'border-[hsl(var(--success-border))] bg-[hsl(var(--success-surface))]',
};

export function statusTone(status: string): CardTone {
  if (status === 'approved') return 'success';
  if (status === 'rejected' || status === 'revoked') return 'warning';
  return 'info';
}

export function StatusTag({ tone, children }: Readonly<{ tone: CardTone; children: ReactNode }>) {
  return (
    <Badge variant={tone === 'plain' ? 'outline' : tone} className="text-sm">
      {children}
    </Badge>
  );
}

/** The one active card of an import screen: tag, title, explanation, facts, then the actions. */
export function ImportStatusCard({
  testId,
  tone = 'plain',
  tag,
  title,
  text,
  busy = false,
  actions,
  children,
}: Readonly<{
  testId: string;
  tone?: CardTone;
  tag?: string;
  title: string;
  /** Read with the title when it takes the focus. */
  text?: ReactNode;
  busy?: boolean;
  actions?: ReactNode;
  children?: ReactNode;
}>) {
  const id = useId();
  return (
    <section
      data-testid={testId}
      data-tone={tone}
      aria-labelledby={id}
      aria-busy={busy}
      className={cn(
        'min-w-0 space-y-3 rounded-2xl border p-4 text-card-foreground md:space-y-4 [overflow-wrap:anywhere] md:p-6',
        TONES[tone]
      )}
    >
      {tag && <StatusTag tone={tone}>{tag}</StatusTag>}
      <h2
        id={id}
        data-card-heading=""
        tabIndex={-1}
        aria-describedby={text ? `${id}-text` : undefined}
        className="rounded-sm focus-visible:outline-2 focus-visible:outline-ring"
      >
        {title}
      </h2>
      {text && <div id={`${id}-text`}>{text}</div>}
      {children}
      {actions && <div className="grid gap-3">{actions}</div>}
    </section>
  );
}

/** Label and value rows. They wrap instead of forcing the page wider. */
export function Facts({
  items,
}: Readonly<{ items: readonly Readonly<{ label: string; value: ReactNode }>[] }>) {
  return (
    <dl className="divide-y divide-border">
      {items.map(({ label, value }) => (
        <div
          key={label}
          className="flex flex-wrap items-baseline justify-between gap-x-4 py-1.5 md:py-2"
        >
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="font-semibold">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
