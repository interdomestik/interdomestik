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

export function useRegisterMutation() {
  const router = useRouter();
  const pathname = usePathname();
  const inFlight = useRef(false);
  const [pending, startTransition] = useTransition();
  const [feedback, setFeedback] = useState<{ failed: boolean; key: string } | null>(null);

  useEffect(() => {
    // Wait for the save transition to commit. A navigation started during the save can unmount
    // this form in that commit, leaving the refresh for the next visit to the case.
    if (!pending && pathsNeedingRefresh.delete(pathname)) router.refresh();
  }, [pathname, pending, router]);

  function run(write: () => ActionResult<unknown>, onSaved?: () => void): void;
  function run<T>(write: () => ActionResult<T>, onSaved: (data: T | undefined) => void): void;
  function run<T>(write: () => ActionResult<T>, onSaved?: (data: T | undefined) => void) {
    if (inFlight.current || pending) return;
    inFlight.current = true;
    setFeedback(null);
    startTransition(async () => {
      try {
        const result = await write();
        if (!result.success) {
          const code = result.code ?? '';
          const key = registerErrorKey(code);
          if (code === 'conflict') pathsNeedingRefresh.add(pathname);
          setFeedback({ failed: true, key });
          return;
        }
        onSaved?.(result.data);
        setFeedback({ failed: false, key: 'saved' });
        pathsNeedingRefresh.add(pathname);
      } catch {
        setFeedback({ failed: true, key: 'failed' });
      } finally {
        inFlight.current = false;
      }
    });
  }

  return { feedback, pending, run };
}

export function RegisterFeedback({
  pending,
  feedback,
  reloadRequired = false,
}: Readonly<
  Pick<ReturnType<typeof useRegisterMutation>, 'feedback' | 'pending'> & {
    reloadRequired?: boolean;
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
      {feedback?.failed && (
        <p role="alert" className="text-sm text-red-800">
          {reloadRequired ? common('claimStatusErrors.conflict') : t(feedback.key)}
        </p>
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
    <Button type="submit" disabled={disabled} aria-disabled={pending || disabled} className="w-fit">
      {children}
    </Button>
  );
}

export function RegisterInput({
  label,
  className,
  ...props
}: ComponentProps<typeof Input> & { label: string }) {
  return (
    <label className="grid min-w-0 max-w-full grid-cols-[minmax(0,1fr)] content-start gap-1 text-sm font-medium [overflow-wrap:anywhere]">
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
  return (
    <label className="grid min-w-0 max-w-full grid-cols-[minmax(0,1fr)] content-start gap-1 text-sm font-medium [overflow-wrap:anywhere]">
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

export function useRegisterCorrelation<T extends object = object>() {
  const last = useRef<{ fingerprint: string; id: string } | null>(null);
  const uncertain = useRef<{ fingerprint: string; payload: T & { correlationId: string } } | null>(
    null
  );
  const [reloadRequired, setReloadRequired] = useState(false);

  function forInput(input: object) {
    const fingerprint = JSON.stringify(input);
    if (last.current?.fingerprint !== fingerprint) {
      last.current = { fingerprint, id: createClientUuidV4() };
    }
    return last.current.id;
  }

  function requireReload() {
    setReloadRequired(true);
    return { success: false, code: 'RELOAD_REQUIRED', error: '' } as const;
  }

  async function replay<R>(
    input: T,
    write: (payload: T & { correlationId: string }) => ActionResult<R>
  ): ActionResult<R> {
    const fingerprint = JSON.stringify(input);
    const carried = uncertain.current;
    if (reloadRequired || (carried && carried.fingerprint !== fingerprint)) return requireReload();
    // Retain the actual submitted transport payload for an identical retry.
    const payload = carried?.payload ?? { ...input, correlationId: forInput(input) };
    uncertain.current = { fingerprint, payload };
    const result = await write(payload);
    if (result.success && !result.data) {
      return { success: false, code: 'INTERNAL_SERVER_ERROR', error: '' };
    }
    if (
      result.success ||
      result.code === 'conflict' ||
      (!carried && result.code !== 'INTERNAL_SERVER_ERROR')
    ) {
      uncertain.current = null;
    }
    return result;
  }

  return {
    forInput,
    replay,
    reloadRequired,
    requireReload,
    hasUnconfirmed: () => uncertain.current !== null || reloadRequired,
    clear() {
      last.current = null;
      uncertain.current = null;
    },
  };
}
