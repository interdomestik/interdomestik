'use client';

import { ChevronDown, ListFilter, Search } from 'lucide-react';
import * as React from 'react';

import type { LinkAs, LinkTarget } from '../lib/link-target';
import { Button } from './button';

export type FilterSelect = Readonly<{
  name: string;
  label: string;
  /** The applied value; '' means that this filter is off. */
  value: string;
  /** Include one option with the value '' for "all". */
  options: readonly Readonly<{ value: string; label: string }>[];
}>;

export type FilterBarProps = LinkAs &
  Readonly<{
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
    /** A link beside the search while one is applied. Focus goes back to the search field. */
    clear?: LinkTarget & Readonly<{ onClick?: (event: React.MouseEvent) => void }>;
    /** The list is on its way: no second submit; nothing is rebuilt. */
    busy?: boolean;
    /** Gives `-form`, `-input`, `-submit` and `-clear`. */
    testId?: string;
    className?: string;
  }>;

/** A list can come without the applied value, for example while its options still load. */
function isOptionMissing(field: HTMLInputElement | HTMLSelectElement, value: string): boolean {
  return (
    field instanceof HTMLSelectElement &&
    !Array.from(field.options).some(option => option.value === value)
  );
}

/**
 * The field follows the applied value (a history step, a cleared filter) and stays the same element,
 * so focus is kept. What the person has typed or chosen but not applied is never overwritten.
 * A value that the browser chose itself, because the selected option went away, is not a draft.
 */
function useApplied<T extends HTMLInputElement | HTMLSelectElement>(value: string) {
  const ref = React.useRef<T>(null);
  const draft = React.useRef<string | null>(null);
  const isMounted = React.useRef(false);
  // A choice taken back is no draft: the field follows the applied value again.
  const setDraft = (next: string) => {
    draft.current = next === value ? null : next;
  };
  // After every render: the options can change while the applied value stays.
  React.useEffect(() => {
    const field = ref.current;
    if (!field) return;
    const isMissing = isOptionMissing(field, value);
    if (!isMounted.current) {
      isMounted.current = true;
      // Typed before the page became interactive, or restored by the browser. The first option of a
      // list without the applied value is the browser's own choice.
      const isOwnChoice = isMissing && (field as HTMLSelectElement).selectedIndex <= 0;
      if (field.value !== value && !isOwnChoice) draft.current = field.value;
    }
    if (draft.current !== null && draft.current === field.value && draft.current !== value) return;
    draft.current = null;
    if (field.value !== value && !isMissing) field.value = value;
  });
  return { ref, setDraft };
}

function FilterField({ filter }: Readonly<{ filter: FilterSelect }>) {
  const { ref, setDraft } = useApplied<HTMLSelectElement>(filter.value);
  return (
    <label data-slot="filter-field">
      <span>{filter.label}</span>
      <select
        ref={ref}
        name={filter.name}
        defaultValue={filter.value}
        onChange={event => setDraft(event.target.value)}
        data-active={filter.value ? '' : undefined}
      >
        {filter.options.map(option => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}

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
  clear,
  busy = false,
  testId,
  linkAs: LinkComponent = 'a',
  className,
}: FilterBarProps) {
  const [open, setOpen] = React.useState(false);
  const id = React.useId();
  const active = activeNames(filters);
  // Without filters there is no phone button, so the group with the submit button stays open.
  const isGroupOpen = open || filters.length === 0;
  const { ref: searchField, setDraft: setSearchDraft } = useApplied<HTMLInputElement>(
    search.value ?? ''
  );
  const named = (part: string) => (testId ? `${testId}-${part}` : undefined);

  const clearSearch = (event: React.MouseEvent) => {
    clear?.onClick?.(event);
    // A modified click opens another tab and leaves this page as it is.
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || !searchField.current) {
      return;
    }
    searchField.current.value = '';
    setSearchDraft('');
    searchField.current.focus();
  };

  const submit = (event: React.FormEvent<HTMLFormElement>) => {
    if (busy) {
      event.preventDefault();
      return;
    }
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
      aria-busy={busy || undefined}
      data-slot="filter-bar"
      data-testid={named('form')}
      className={className}
    >
      {Object.entries(keep).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      <div data-slot="filter-search">
        <Search aria-hidden="true" />
        <input
          ref={searchField}
          type="search"
          name={search.name}
          defaultValue={search.value}
          onChange={event => setSearchDraft(event.target.value)}
          aria-label={search.label}
          placeholder={search.label}
          data-testid={named('input')}
        />
        {clear && search.value ? (
          <LinkComponent
            href={clear.href}
            onClick={clearSearch}
            data-slot="filter-clear"
            data-testid={named('clear')}
          >
            {clear.label}
          </LinkComponent>
        ) : null}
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
      <div id={id} data-slot="filter-group" data-open={isGroupOpen ? '' : undefined}>
        {filters.map(filter => (
          <FilterField key={filter.name} filter={filter} />
        ))}
        <Button type="submit" variant="outline" disabled={busy} data-testid={named('submit')}>
          {submitLabel}
        </Button>
      </div>
    </form>
  );
}
