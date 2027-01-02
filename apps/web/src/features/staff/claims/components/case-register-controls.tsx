'use client';

import { createClientUuidV4 } from '@/lib/client-request-id';
import type { ActionResult } from '@/lib/safe-action';
import { Button, Input, cn } from '@interdomestik/ui';
import { useTranslations } from 'next-intl';
import { usePathname, useRouter } from 'next/navigation';
import {
  useEffect,
  useRef,
  useState,
  useTransition,
  type ComponentProps,
  type ReactNode,
} from 'react';
import { RegisterUtcInput } from './register-utc-input';

export type RegisterDocument = { id: string; name: string };

const errorKeys: Readonly<Record<string, string>> = {
  UNAUTHORIZED: 'signIn',
  FORBIDDEN: 'forbidden',
  NOT_FOUND: 'forbidden',
  MISSING_TENANT: 'forbidden',
  VALIDATION_ERROR: 'invalid',
  invalid: 'invalid',
  invalid_state: 'invalidState',
  authority_invalid: 'authorityInvalid',
  document_invalid: 'documentInvalid',
  conflict: 'conflict',
  RELOAD_REQUIRED: 'conflict',
};

export function registerErrorKey(code: string) {
  if (code.startsWith('FORBIDDEN')) return 'forbidden';
  return errorKeys[code] ?? 'failed';
}

// A case can be restored from browser history after its form unmounts.
const pathsNeedingRefresh = new Set<string>();

export type RegisterFailure = { key: string; unconfirmed: boolean };

type RegisterWrite<T> = () => ActionResult<T>;
type RegisterReplay = { requiredData: boolean; retained: () => boolean; unconfirmed: boolean };

export function useRegisterMutation(onFailure?: (failure: RegisterFailure) => void) {
  const router = useRouter();
  const pathname = usePathname();
  const inFlight = useRef(false);
  const [pending, startTransition] = useTransition();
  const [feedback, setFeedback] = useState<{ failed: boolean; key: string } | null>(null);
  const [retry, setRetry] = useState<(() => void) | null>(null);

  useEffect(() => {
    // Wait for the save transition to commit. A navigation started during the save can unmount
    // this form in that commit, leaving the refresh for the next visit to the case.
    if (!pending && pathsNeedingRefresh.delete(pathname)) router.refresh();
  }, [pathname, pending, router]);

  // A write whose steps answer with different data takes the first form.
  function run(write: RegisterWrite<unknown>, onSaved?: () => void): void;
  function run<T>(
    write: RegisterWrite<T>,
    onSaved?: (data: T | undefined) => void,
    replay?: RegisterReplay
  ): void;
  function run<T>(
    write: RegisterWrite<T>,
    onSaved?: (data: T | undefined) => void,
    replay?: RegisterReplay
  ) {
    if (inFlight.current || pending) return;
    inFlight.current = true;
    setFeedback(null);

    function fail(code?: string) {
      const key = registerErrorKey(code ?? '');
      // A refusal answers this attempt. It cannot settle an earlier lost answer.
      const unconfirmed = !code || code === 'INTERNAL_SERVER_ERROR' || replay?.unconfirmed === true;
      if (replay) replay.unconfirmed = unconfirmed;
      if (code === 'conflict') pathsNeedingRefresh.add(pathname);
      setFeedback({ failed: true, key });
      setRetry(unconfirmed && replay?.retained() ? () => () => run(write, onSaved, replay) : null);
      onFailure?.({ key, unconfirmed });
    }

    startTransition(async () => {
      try {
        const result = await write();
        if (!result.success) {
          fail(result.code);
          return;
        }
        if (replay?.requiredData && !result.data) {
          fail();
          return;
        }
        setRetry(null);
        onSaved?.(result.data);
        setFeedback({ failed: false, key: 'saved' });
        pathsNeedingRefresh.add(pathname);
      } catch {
        fail();
      } finally {
        inFlight.current = false;
      }
    });
  }

  function runWithReplay<T>(
    prepare: () => RegisterWrite<T>,
    onSaved: (data: T | undefined) => void,
    requiredData = true
  ) {
    let retained: RegisterWrite<T> | undefined;
    run(
      () => {
        retained ??= prepare();
        return retained();
      },
      onSaved,
      { requiredData, retained: () => retained !== undefined, unconfirmed: false }
    );
  }

  return { feedback, pending, retry, run, runWithReplay };
}

export function RegisterFeedback({
  pending,
  feedback,
  reloadRequired = false,
  retry,
  hideError = false,
}: Readonly<
  Pick<ReturnType<typeof useRegisterMutation>, 'feedback' | 'pending'> & {
    reloadRequired?: boolean;
    retry?: (() => void) | null;
    hideError?: boolean;
  }
>) {
  const t = useTranslations('staff-correspondence.feedback');
  const common = useTranslations('common');
  let status: string | null = null;
  if (pending) status = t('saving');
  else if (feedback && !feedback.failed) status = t(feedback.key);
  return (
    <>
      <output className="text-sm">{status}</output>
      {!hideError && feedback?.failed && (
        <p role="alert" className="text-sm text-red-800">
          {reloadRequired ? common('claimStatusErrors.conflict') : t(feedback.key)}
        </p>
      )}
      {retry && !reloadRequired && (
        <Button type="button" variant="outline" disabled={pending} onClick={retry}>
          {t('retry')}
        </Button>
      )}
    </>
  );
}

export function RegisterReadError({ code }: Readonly<{ code?: string }>) {
  const t = useTranslations('staff-correspondence.feedback');
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  return (
    <div className="space-y-2" aria-busy={pending}>
      <p role="alert">{t(code === 'forbidden' ? 'forbidden' : 'readFailed')}</p>
      <Button
        type="button"
        variant="outline"
        aria-disabled={pending}
        onClick={() => {
          if (!pending) startTransition(() => router.refresh());
        }}
      >
        {t('retry')}
      </Button>
      <output className="ms-2 text-sm">{pending && t('loading')}</output>
    </div>
  );
}

export function RegisterSubmit({
  children,
  disabled = false,
  pending,
}: Readonly<{ children: ReactNode; disabled?: boolean; pending: boolean }>) {
  return (
    <Button
      type="submit"
      disabled={disabled}
      aria-disabled={pending || disabled}
      className="h-auto min-h-10 w-fit max-w-full whitespace-normal"
    >
      {children}
    </Button>
  );
}

const registerFieldLabel =
  'grid min-w-0 max-w-full grid-cols-[minmax(0,1fr)] content-start gap-1 text-sm font-medium [overflow-wrap:anywhere]';

export function RegisterInput({
  label,
  className,
  ...props
}: ComponentProps<typeof Input> & { label: string }) {
  // Every date-time of the register is sent through formTimestamp, which reads it as UTC.
  if (props.type === 'datetime-local') {
    return (
      <RegisterUtcInput
        label={label}
        labelClassName={cn(registerFieldLabel, 'col-span-full')}
        className={className}
        {...props}
      />
    );
  }
  return (
    <label className={registerFieldLabel}>
      {label}
      <Input className={cn('min-w-0 max-w-full', className)} {...props} />
    </label>
  );
}

export function RegisterSelect({
  label,
  children,
  className,
  ...props
}: ComponentProps<'select'> & { label: string }) {
  // A native select shows one line only; half a row cuts a choice such as "Email" in the other languages.
  return (
    <label className={cn(registerFieldLabel, 'col-span-full')}>
      {label}
      <select
        className={cn(
          'h-10 w-full min-w-0 max-w-full rounded-md border border-slate-500 bg-background px-2 focus-visible:outline-2 focus-visible:outline-offset-2',
          className
        )}
        {...props}
      >
        {children}
      </select>
    </label>
  );
}

/** A form value exactly as submitted (opaque ids are never trimmed). */
export function formValue(data: FormData, field: string): string {
  const value = data.get(field);
  return typeof value === 'string' ? value : '';
}

export function formText(data: FormData, field: string): string {
  const value = data.get(field);
  return typeof value === 'string' ? value.trim() : '';
}

export function formTimestamp(data: FormData, field: string): string | null {
  const value = formText(data, field);
  if (!value) return null;
  const time = new Date(`${value}Z`);
  return time.toISOString();
}

export function utcInputValue(iso: string | null): string {
  return iso?.slice(0, -1) ?? '';
}

export function useRegisterCorrelation() {
  const last = useRef<{ fingerprint: string; id: string } | null>(null);
  const [reloadRequired, setReloadRequired] = useState(false);

  function forInput(input: object) {
    const fingerprint = JSON.stringify(input);
    if (last.current?.fingerprint !== fingerprint) {
      last.current = { fingerprint, id: createClientUuidV4() };
    }
    return last.current.id;
  }

  return {
    forInput,
    reloadRequired,
    requireReload: () => setReloadRequired(true),
    clear() {
      last.current = null;
    },
  };
}
