'use client';

import { Button } from '@interdomestik/ui';
import Form from 'next/form';
import { useEffect, useRef } from 'react';

type Props = Readonly<{
  action: string;
  current: string;
  hiddenFields: readonly Readonly<{ name: string; value: string }>[];
  label: string;
  submitLabel: string;
}>;

/**
 * The search of the queue. Without JavaScript it is a plain GET form. With it the same address is
 * opened inside the application, so a step that is still pending keeps its outcome and its text.
 */
export function SupportHandoffSearchForm({
  action,
  current,
  hiddenFields,
  label,
  submitLabel,
}: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const shown = useRef(current);

  useEffect(() => {
    if (shown.current === current) return;
    shown.current = current;
    // The address changed, for example with Back. Text that staff are typing is left alone.
    const input = inputRef.current;
    if (input && input !== input.ownerDocument.activeElement) input.value = current;
  }, [current]);

  return (
    <Form
      action={action}
      prefetch={false}
      className="flex flex-col gap-3 md:flex-row"
      data-testid="staff-support-handoffs-search-form"
    >
      {hiddenFields.map(field => (
        <input key={field.name} type="hidden" name={field.name} value={field.value} />
      ))}
      <input
        ref={inputRef}
        className="h-10 flex-1 rounded-md border border-input bg-background px-3 py-2 text-sm"
        name="search"
        defaultValue={current}
        placeholder={label}
        aria-label={label}
        data-testid="staff-support-handoffs-search-input"
      />
      <Button type="submit" variant="outline" data-testid="staff-support-handoffs-search-submit">
        {submitLabel}
      </Button>
    </Form>
  );
}
