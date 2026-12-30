import { DocumentRequestArt } from '@/components/dashboard/member-home-art';
import { Alert, cn, Skeleton, Status, type StatusTone } from '@interdomestik/ui';
import { Inbox, ShieldAlert, TriangleAlert } from 'lucide-react';
import { useId, type ReactNode } from 'react';

export type CardTone = 'plain' | 'info' | 'warning' | 'success';

/**
 * The part of design standard 1.0 that a card takes. `notice` is a panel whose title and text stand
 * on amber, `failed` a red notice beside another card, `bare` a section without a panel of its own.
 */
type Look = 'panel' | 'notice' | 'failed' | 'bare' | 'empty' | 'error' | 'waiting';

const STATUS: Record<CardTone, StatusTone> = {
  plain: 'waiting',
  info: 'waiting',
  warning: 'attention',
  success: 'done',
};
const PANEL = 'border bg-card p-5 text-card-foreground min-[900px]:p-6';
const STACK = 'grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4 [overflow-wrap:anywhere]';
const WAITING = ['w-2/3', 'w-1/2', 'w-3/5'];

export function statusTone(status: string): CardTone {
  if (status === 'approved') return 'success';
  if (status === 'rejected' || status === 'revoked') return 'warning';
  return 'info';
}

export function StatusTag({ tone, children }: Readonly<{ tone: CardTone; children: ReactNode }>) {
  return <Status tone={STATUS[tone]}>{children}</Status>;
}

/** Amber: know this first. Red: this failed. The screen's own live region announces it. */
export function ImportNotice({
  bad = false,
  testId,
  children,
}: Readonly<{ bad?: boolean; testId?: string; children: ReactNode }>) {
  const Icon = bad ? TriangleAlert : ShieldAlert;
  return (
    <Alert variant={bad ? 'destructive' : 'warning'} role={undefined} data-testid={testId}>
      <Icon aria-hidden="true" className="!top-3 size-5" />
      <div className="grid gap-1.5">{children}</div>
    </Alert>
  );
}

/** The one active card of an import screen: tag, title, explanation, facts, then the actions. */
export function ImportStatusCard({
  testId,
  look = 'panel',
  tone = 'plain',
  tag,
  title,
  text,
  actions,
  illustrated = false,
  children,
}: Readonly<{
  testId: string;
  look?: Look;
  tone?: CardTone;
  tag?: string;
  title: string;
  /** Read with the title when it takes the focus. */
  text?: ReactNode;
  actions?: ReactNode;
  illustrated?: boolean;
  children?: ReactNode;
}>) {
  const id = useId();
  const waiting = look === 'waiting';
  const settled = look === 'empty' || look === 'error';
  const heading = (
    <h2
      id={id}
      data-card-heading=""
      tabIndex={-1}
      aria-describedby={text ? `${id}-text` : undefined}
      className={cn(
        'rounded-sm focus-visible:outline-2 focus-visible:outline-ring',
        waiting && '!text-base !tracking-normal'
      )}
    >
      {title}
    </h2>
  );
  const words = text && (
    <div
      id={`${id}-text`}
      data-slot={settled ? 'state-text' : undefined}
      className={waiting ? 'type-small' : 'grid gap-2'}
    >
      {text}
    </div>
  );
  let head = (
    <>
      {heading}
      {words}
    </>
  );
  if (illustrated) {
    head = (
      <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_min(27%,9rem)] items-center gap-3">
        <div className="grid min-w-0 gap-2">{head}</div>
        <DocumentRequestArt />
      </div>
    );
  }
  if (look === 'notice' || look === 'failed') {
    head = (
      <ImportNotice bad={look === 'failed'}>
        {head}
        {look === 'failed' && <div className="mt-2">{actions}</div>}
      </ImportNotice>
    );
  }
  if (settled) {
    head = (
      <div data-slot="state-block" data-kind={look} className="!py-0">
        <span data-slot="tile" aria-hidden="true">
          {look === 'error' ? <TriangleAlert /> : <Inbox />}
        </span>
        {head}
        {actions}
      </div>
    );
  }
  const boxed = look !== 'bare' && look !== 'failed';
  return (
    <section
      data-testid={testId}
      data-tone={tone}
      data-slot={boxed ? 'card' : undefined}
      aria-labelledby={id}
      aria-busy={waiting}
      className={cn(STACK, boxed && PANEL)}
    >
      {tag && (
        <div>
          <StatusTag tone={tone}>{tag}</StatusTag>
        </div>
      )}
      {head}
      {waiting && (
        <div aria-hidden="true" className="divide-y border-t">
          {WAITING.map(width => (
            <div key={width} className="grid gap-2 py-4">
              <Skeleton className={cn('h-4', width)} />
              <Skeleton className="h-3 w-1/3" />
            </div>
          ))}
        </div>
      )}
      {children}
      {actions && boxed && !settled && <div className="grid gap-3">{actions}</div>}
    </section>
  );
}

/** Facts of one list or file: the label above its value. */
export function Facts({
  items,
}: Readonly<{ items: readonly Readonly<{ label: string; value: ReactNode }>[] }>) {
  return (
    <dl className="grid gap-3.5">
      {items.map(({ label, value }) => (
        <div key={label}>
          <dt className="type-label">{label}</dt>
          <dd className="font-semibold">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
