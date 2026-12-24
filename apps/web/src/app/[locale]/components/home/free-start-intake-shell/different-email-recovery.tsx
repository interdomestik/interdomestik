'use client';

import type { RecoveryResult } from '@/actions/different-email-recovery.core';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';

type Stage = 'closed' | 'start' | 'current' | 'replacement' | 'complete' | 'intakeClosed';
// prettier-ignore
const copyKeys = ['body', 'close', 'codeLabel', 'complete', 'confirm', 'currentBody', 'currentHeading', 'emailLabel', 'error', 'heading', 'open', 'pending', 'replacementBody', 'replacementHeading', 'start', 'submitCurrent'] as const;
type Copy = Record<(typeof copyKeys)[number], string>;
type RecoverySetters = Record<'failed' | 'pending', (value: boolean) => void> & {
  code: (value: string) => void;
  email: (value: string) => void;
  stage: (value: Stage) => void;
};

function parseCopy(value: unknown): Copy | null {
  try {
    const candidate = (
      JSON.parse(String(value)) as { manage?: { differentEmailRecovery?: unknown } }
    ).manage?.differentEmailRecovery;
    if (!candidate || typeof candidate !== 'object') return null;
    return copyKeys.every(key => typeof (candidate as Record<string, unknown>)[key] === 'string')
      ? (candidate as Copy)
      : null;
  } catch {
    return null;
  }
}

function stageText(stage: Stage, copy: Copy) {
  if (stage === 'current') return { body: copy.currentBody, title: copy.currentHeading };
  if (stage === 'replacement') {
    return { body: copy.replacementBody, title: copy.replacementHeading };
  }
  return { body: copy.body, title: copy.heading };
}

function submitText(stage: Stage, pending: boolean, copy: Copy) {
  if (pending) return copy.pending;
  return stage === 'current' ? copy.submitCurrent : copy.confirm;
}

function useRecoveryRunner(isPending: boolean, set: RecoverySetters) {
  const router = useRouter();
  return async (task: () => Promise<RecoveryResult>) => {
    if (isPending) return;
    set.pending(true);
    set.failed(false);
    try {
      const result = await task();
      if (!result.ok) {
        if (result.code === 'CLOSED') {
          set.code('');
          set.email('');
          set.stage('intakeClosed');
        } else {
          set.failed(true);
        }
      } else if (result.stage === 'current') {
        set.code('');
        set.stage('current');
      } else if (result.stage === 'replacement') {
        set.code('');
        set.email('');
        set.stage('replacement');
      } else {
        set.stage('complete');
        router.refresh();
      }
    } catch {
      set.failed(true);
    } finally {
      set.pending(false);
    }
  };
}

function RecoverySteps({
  body,
  code,
  copy,
  email,
  failed,
  onCodeChange,
  onEmailChange,
  onStart,
  onSubmit,
  pending,
  stage,
}: Readonly<{
  body: string;
  code: string;
  copy: Copy;
  email: string;
  failed: boolean;
  onCodeChange: RecoverySetters['code'];
  onEmailChange: RecoverySetters['email'];
  onStart: () => void;
  onSubmit: () => void;
  pending: boolean;
  stage: 'start' | 'current' | 'replacement';
}>) {
  // prettier-ignore
  return (
    <>
      <p className="mt-2 text-sm leading-6 text-muted-foreground">{body}</p>
      {stage === 'start' ? (
        <button type="button" disabled={pending} onClick={onStart}
          className="mt-3 min-h-11 rounded-lg bg-primary px-4 font-bold text-primary-foreground disabled:opacity-60">
          {pending ? copy.pending : copy.start}
        </button>
      ) : (
        <form className="mt-3 space-y-3" onSubmit={event => { event.preventDefault(); onSubmit(); }}>
          <label className="block text-sm font-bold text-foreground">{copy.codeLabel}
            <input required inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" value={code} onChange={event => onCodeChange(event.target.value)}
              className="mt-1 block min-h-11 w-full rounded-lg border border-[hsl(var(--border-strong))] px-3" />
          </label>
          {stage === 'current' ? <label className="block text-sm font-bold text-foreground">{copy.emailLabel}
            <input required type="email" autoComplete="email" value={email} onChange={event => onEmailChange(event.target.value)}
              className="mt-1 block min-h-11 w-full rounded-lg border border-[hsl(var(--border-strong))] px-3" />
          </label> : null}
          <button type="submit" disabled={pending} className="min-h-11 rounded-lg bg-primary px-4 font-bold text-primary-foreground disabled:opacity-60">
            {submitText(stage, pending, copy)}
          </button>
        </form>
      )}
      {failed ? <p role="alert" className="mt-3 text-sm font-semibold text-[hsl(var(--destructive-soft-foreground))]">{copy.error}</p> : null}
    </>
  );
}

export function DifferentEmailRecovery() {
  const locale = useLocale() as 'sq' | 'en' | 'sr' | 'mk' | 'de';
  const t = useTranslations('freeStart');
  const copy = parseCopy(t.raw('secureSave'));
  const [stage, setStage] = useState<Stage>('closed');
  const [code, setCode] = useState('');
  const [email, setEmail] = useState('');
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), [stage]);

  const run = useRecoveryRunner(pending, {
    code: setCode,
    email: setEmail,
    failed: setFailed,
    pending: setPending,
    stage: setStage,
  });

  if (!copy) return null;

  // prettier-ignore
  if (stage === 'closed') return (
    <button type="button" data-testid="different-email-recovery-open" onClick={() => setStage('start')}
      className="min-h-11 rounded-lg border border-[hsl(var(--border-strong))] px-4 text-sm font-bold text-primary outline-none focus-visible:ring-[3px] focus-visible:ring-ring">
      {copy.open}
    </button>
  );

  const { body, title } = stageText(stage, copy);
  const submit = async () => {
    const actions = await import('@/actions/different-email-recovery');
    if (stage === 'current') return actions.submitCurrentEmailProof({ code, email, locale });
    return actions.confirmReplacementEmail({ code });
  };

  let content: ReactNode;
  if (stage === 'intakeClosed') {
    content = (
      <output className="mt-2 block text-sm text-foreground">
        {t('differentEmailRecovery.CLOSED')}
      </output>
    );
  } else if (stage === 'complete') {
    content = <output className="mt-2 block text-sm text-foreground">{copy.complete}</output>;
  } else {
    content = (
      <RecoverySteps
        body={body}
        code={code}
        copy={copy}
        email={email}
        failed={failed}
        onCodeChange={setCode}
        onEmailChange={setEmail}
        onStart={() =>
          void run(async () =>
            (await import('@/actions/different-email-recovery')).startDifferentEmailRecovery({
              locale,
            })
          )
        }
        onSubmit={() => void run(submit)}
        pending={pending}
        stage={stage}
      />
    );
  }

  // prettier-ignore
  return (
    <section data-testid="different-email-recovery" aria-labelledby="different-email-recovery-heading"
      className="mt-4 rounded-lg border border-[hsl(var(--info-border))] bg-primary-soft p-4">
      <h5 ref={heading} tabIndex={-1} id="different-email-recovery-heading" className="font-bold text-foreground outline-none">{title}</h5>
      {content}
      {stage !== 'complete' && stage !== 'intakeClosed' ? <button type="button" disabled={pending} onClick={() => { setCode(''); setEmail(''); setStage('closed'); setFailed(false); }}
        className="mt-3 min-h-11 px-2 text-sm font-bold text-muted-foreground underline">{copy.close}</button> : null}
    </section>
  );
}
