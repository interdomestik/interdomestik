'use client';

import { formatPilotDateTime } from '@/lib/utils/date';
import { Input, cn } from '@interdomestik/ui';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useId, useRef, useState, type ComponentProps } from 'react';

// A screen reader hears the local time once typing has paused, not at every segment.
const ANNOUNCE_AFTER_MS = 1000;

/** A date-time control read as UTC, with the same instant in local time. What is sent stays as typed. */
export function RegisterUtcInput({
  label,
  labelClassName,
  className,
  onChange,
  ...props
}: ComponentProps<typeof Input> & { label: string; labelClassName: string }) {
  const t = useTranslations('staff-correspondence');
  const locale = useLocale();
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [typed, setTyped] = useState(String(props.defaultValue ?? ''));
  // The browser holds an empty value while a date is incomplete or impossible.
  const value = props.value === undefined ? typed : String(props.value);
  const dateTime = formatPilotDateTime(value, locale, '');
  const preview = dateTime && t('utcInputLocalPreview', { dateTime });
  // Filled only by the pause below: a live region speaks a change, not the text it starts with.
  const [announced, setAnnounced] = useState('');

  useEffect(() => {
    const control = input.current;
    const form = control?.form;
    if (!control) return;
    // The browser may restore a value before React listens, and a reset sends no change.
    setTyped(control.value);
    const onReset = () => setTyped(control.defaultValue);
    form?.addEventListener('reset', onReset);
    return () => form?.removeEventListener('reset', onReset);
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => setAnnounced(preview), ANNOUNCE_AFTER_MS);
    return () => {
      clearTimeout(timer);
      setAnnounced('');
    };
    // Two instants of the autumn hour show one local time; each edit starts the pause again.
  }, [preview, value]);

  return (
    <div className="col-span-full grid min-w-0 grid-cols-[minmax(0,1fr)] content-start gap-1 text-sm [overflow-wrap:anywhere]">
      <label className={labelClassName}>
        {label}
        <Input
          className={cn('min-w-0 max-w-full', className)}
          {...props}
          ref={input}
          aria-describedby={id}
          onChange={event => {
            setTyped(event.currentTarget.value);
            onChange?.(event);
          }}
        />
      </label>
      <p id={id} className="text-muted-foreground">
        {t('utcInputHelp')}
      </p>
      {preview && (
        <p aria-hidden="true" data-testid="register-utc-local">
          {preview}
        </p>
      )}
      <span aria-live="polite" aria-atomic="true" className="sr-only">
        {announced}
      </span>
    </div>
  );
}
