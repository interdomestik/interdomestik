'use client';

import { ChevronDown } from 'lucide-react';

import styles from '@/components/office/claims-filters.module.css';

type ClaimsFilterSelectProps = Readonly<{
  label: string;
  /** The first option means "no filter". */
  options: readonly Readonly<{ value: string; label: string; testId?: string }>[];
  value: string;
  onChange: (value: string) => void;
  testId: string;
  disabled?: boolean;
  isPending?: boolean;
}>;

/** One list of the case filters, in the form of `FilterBar`. */
export function ClaimsFilterSelect({
  label,
  options,
  value,
  onChange,
  testId,
  disabled,
  isPending,
}: ClaimsFilterSelectProps) {
  return (
    <label data-slot="filter-field" className={styles.field}>
      <span>{label}</span>
      <select
        value={value}
        disabled={disabled}
        aria-disabled={isPending || undefined}
        data-active={value === options[0]?.value ? undefined : ''}
        data-testid={testId}
        onChange={event => onChange(event.target.value)}
      >
        {options.map(option => (
          <option key={option.value} value={option.value} data-testid={option.testId}>
            {option.label}
          </option>
        ))}
      </select>
      <ChevronDown aria-hidden="true" />
    </label>
  );
}
