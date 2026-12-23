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

type Draft = Readonly<{
  value: string;
  /** The number of submits so far, and the applied value at the last of them. */
  submits: number;
  appliedThen: string | null;
}>;

/**
 * What the person has typed or chosen but not applied. Only their own change sets it. It ends when it
 * is applied, taken back or no longer offered, and with the first new applied value after a submit
 * (the page may shorten what was sent). Until then the applied value never overwrites it.
 */
function useDraft(
  applied: string,
  submits: number,
  isOffered: (value: string) => boolean = () => true
) {
  const [draft, setDraft] = React.useState<Draft | null>(null);
  const isAnswered = draft?.appliedThen != null && draft.appliedThen !== applied;
  const isLive = draft !== null && draft.value !== applied && isOffered(draft.value) && !isAnswered;
  // Settled during render, so that no later applied value or option brings an old draft back.
  if (draft !== null && !isLive) setDraft(null);
  else if (draft !== null && draft.submits !== submits) {
    setDraft({ ...draft, submits, appliedThen: applied });
  }
  const change = (value: string) => setDraft({ value, submits, appliedThen: null });
  return [isLive ? draft.value : applied, change] as const;
}

function FilterField({ filter, submits }: Readonly<{ filter: FilterSelect; submits: number }>) {
  const isListed = (value: string) => filter.options.some(option => option.value === value);
  const [value, setDraft] = useDraft(filter.value, submits, isListed);
  const field = React.useRef<HTMLSelectElement>(null);
  const first = React.useRef(value);
  // A choice made before the page was live is dropped: the list shows what the page knows.
  React.useEffect(() => {
    if (field.current) field.current.value = first.current;
  }, []);
  return (
    <label data-slot="filter-field">
      <span>{filter.label}</span>
      <select
        ref={field}
        name={filter.name}
        value={value}
        onChange={event => setDraft(event.target.value)}
        data-active={filter.value ? '' : undefined}
      >
        {/* Applied but not offered: it stays visible and is sent as it is, as the phone button says. */}
        {isListed(filter.value) ? null : <option value={filter.value}>{filter.value}</option>}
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
  const [submits, setSubmits] = React.useState(0);
  const [searchText, setSearchDraft] = useDraft(search.value ?? '', submits);
  const searchField = React.useRef<HTMLInputElement>(null);
  const keepEarlyText = React.useRef(setSearchDraft);
  // Text typed before the page was live is kept. Only a person writes there, never the browser.
  React.useEffect(() => {
    if (searchField.current) keepEarlyText.current(searchField.current.value);
  }, []);
  const named = (part: string) => (testId ? `${testId}-${part}` : undefined);

  const clearSearch = (event: React.MouseEvent) => {
    clear?.onClick?.(event);
    // A modified click opens another tab and leaves this page as it is.
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || !searchField.current) {
      return;
    }
    setSearchDraft('');
    searchField.current.focus();
  };

  const submit = (event: React.FormEvent<HTMLFormElement>) => {
    if (busy) {
      event.preventDefault();
      return;
    }
    setOpen(false);
    setSubmits(count => count + 1);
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
          value={searchText}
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
          <FilterField key={filter.name} filter={filter} submits={submits} />
        ))}
        <Button type="submit" variant="outline" disabled={busy} data-testid={named('submit')}>
          {submitLabel}
        </Button>
      </div>
    </form>
  );
}
