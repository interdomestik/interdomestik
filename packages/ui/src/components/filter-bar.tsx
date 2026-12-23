'use client';

import { ChevronDown, ListFilter, Search } from 'lucide-react';
import * as React from 'react';

import { Button } from './button';

export type FilterSelect = Readonly<{
  name: string;
  label: string;
  /** The applied value; '' means that this filter is off. */
  value: string;
  /** Include one option with the value '' for "all". */
  options: readonly Readonly<{ value: string; label: string }>[];
}>;

export type FilterBarProps = Readonly<{
  search: Readonly<{ name: string; label: string; value?: string }>;
  /** At most three. */
  filters?:
    | readonly []
    | readonly [FilterSelect]
    | readonly [FilterSelect, FilterSelect]
    | readonly [FilterSelect, FilterSelect, FilterSelect];
  /** The phone button, for example "Filtrat". It adds what is on. */
  filtersLabel: string;
  submitLabel: string;
  /** Without `onApply` the bar is a GET form to this address (default: the current page). */
  action?: string;
  /** Other query values to keep, for example the current tab. */
  keep?: Readonly<Record<string, string>>;
  onApply?: (values: Readonly<Record<string, string>>) => void;
  className?: string;
}>;

function activeNames(filters: readonly FilterSelect[]): string {
  return filters
    .filter(filter => filter.value !== '')
    .map(
      filter => filter.options.find(option => option.value === filter.value)?.label ?? filter.value
    )
    .join(' + ');
}

export function FilterBar({
  search,
  filters = [],
  filtersLabel,
  submitLabel,
  action,
  keep = {},
  onApply,
  className,
}: FilterBarProps) {
  const [open, setOpen] = React.useState(false);
  const id = React.useId();
  const active = activeNames(filters);

  const submit = (event: React.FormEvent<HTMLFormElement>) => {
    setOpen(false);
    if (!onApply) return;
    event.preventDefault();
    const values: Record<string, string> = {};
    new FormData(event.currentTarget).forEach((value, name) => {
      if (typeof value === 'string') values[name] = value;
    });
    onApply(values);
  };

  return (
    <form
      role="search"
      action={action}
      method="get"
      onSubmit={submit}
      data-slot="filter-bar"
      className={className}
    >
      {Object.entries(keep).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      <div data-slot="filter-search">
        <Search aria-hidden="true" />
        <input
          key={search.value}
          type="search"
          name={search.name}
          defaultValue={search.value}
          aria-label={search.label}
          placeholder={search.label}
        />
      </div>
      {filters.length > 0 ? (
        <button
          type="button"
          data-slot="filter-toggle"
          data-active={active ? '' : undefined}
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen(current => !current)}
        >
          <ListFilter aria-hidden="true" />
          <span>{active ? `${filtersLabel}: ${active}` : filtersLabel}</span>
          <ChevronDown aria-hidden="true" />
        </button>
      ) : null}
      <div id={id} data-slot="filter-group" data-open={open ? '' : undefined}>
        {filters.map(filter => (
          <label key={filter.name} data-slot="filter-field">
            <span>{filter.label}</span>
            <select
              key={filter.value}
              name={filter.name}
              defaultValue={filter.value}
              data-active={filter.value ? '' : undefined}
            >
              {filter.options.map(option => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
        ))}
        <Button type="submit" variant="outline">
          {submitLabel}
        </Button>
      </div>
    </form>
  );
}
