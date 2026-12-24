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

type Field = Readonly<{ name: string; applied: string; isOffered: (value: string) => boolean }>;
/** `appliedThen` is the applied value when the draft was submitted; null before that. */
type Draft = Readonly<{ value: string; appliedThen: string | null }>;
type Drafts = Readonly<Record<string, Draft>>;

/**
 * What the person has typed or chosen but not applied, per field. Only their own change sets it. It
 * ends when it is applied, taken back or no longer offered, and with the first new applied value after
 * a submit (the page may shorten what was sent). Until then the applied value never overwrites it.
 */
function useDrafts(fields: readonly Field[]) {
  const [drafts, setDrafts] = React.useState<Drafts>({});
  const live = fields.flatMap(({ name, applied, isOffered }) => {
    const draft = drafts[name];
    if (!draft || draft.value === applied || !isOffered(draft.value)) return [];
    const isAnswered = draft.appliedThen !== null && draft.appliedThen !== applied;
    return isAnswered ? [] : [{ name, applied, draft }];
  });
  // Forgotten during render, so that no later applied value or option brings an old draft back.
  if (live.length < Object.keys(drafts).length) {
    setDrafts(Object.fromEntries(live.map(({ name, draft }) => [name, draft])));
  }
  const change = React.useCallback((name: string, value: string) => {
    setDrafts(current => ({ ...current, [name]: { value, appliedThen: null } }));
  }, []);
  return {
    /** What the field shows and what is sent. */
    valueOf: ({ name, applied }: Field) =>
      live.find(entry => entry.name === name)?.draft.value ?? applied,
    change,
    /** Called before the page hears of the submit: it may answer at once. */
    submit: () =>
      setDrafts(
        Object.fromEntries(
          live.map(({ name, applied, draft }) => [name, { ...draft, appliedThen: applied }])
        )
      ),
  };
}

const isListed = (filter: FilterSelect, value: string) =>
  filter.options.some(option => option.value === value);

function FilterField({
  filter,
  value,
  onChange,
}: Readonly<{ filter: FilterSelect; value: string; onChange: (value: string) => void }>) {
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
        onChange={event => onChange(event.target.value)}
        data-active={value ? '' : undefined}
      >
        {/* Applied but not offered: it stays visible and is sent as it is, as the phone button says. */}
        {isListed(filter, filter.value) ? null : (
          <option value={filter.value}>{filter.value}</option>
        )}
        {filter.options.map(option => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}

const labelOf = (filter: FilterSelect, value: string) =>
  filter.options.find(option => option.value === value)?.label ?? value;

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
  const searchName = search.name;
  const searchField: Field = {
    name: searchName,
    applied: search.value ?? '',
    isOffered: () => true,
  };
  const selects = filters.map(filter => ({
    filter,
    name: filter.name,
    applied: filter.value,
    isOffered: (value: string) => isListed(filter, value),
  }));
  const { valueOf, change, submit: submitDrafts } = useDrafts([searchField, ...selects]);
  // The phone button stands for the hidden lists, so it says what they would send.
  const active = selects
    .filter(field => valueOf(field) !== '')
    .map(field => labelOf(field.filter, valueOf(field)))
    .join(' + ');
  // Without filters there is no phone button, so the group with the submit button stays open.
  const isGroupOpen = open || filters.length === 0;
  const input = React.useRef<HTMLInputElement>(null);
  // Text typed before the page was live, or restored by the browser, is kept.
  React.useEffect(() => {
    if (input.current) change(searchName, input.current.value);
  }, [change, searchName]);
  const named = (part: string) => (testId ? `${testId}-${part}` : undefined);

  const clearSearch = (event: React.MouseEvent) => {
    clear?.onClick?.(event);
    // A modified click opens another tab and leaves this page as it is.
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || !input.current) {
      return;
    }
    change(searchName, '');
    input.current.focus();
  };

  const submit = (event: React.FormEvent<HTMLFormElement>) => {
    if (busy) {
      event.preventDefault();
      return;
    }
    setOpen(false);
    submitDrafts();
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
          ref={input}
          type="search"
          name={search.name}
          value={valueOf(searchField)}
          onChange={event => change(searchName, event.target.value)}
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
        {selects.map(field => (
          <FilterField
            key={field.name}
            filter={field.filter}
            value={valueOf(field)}
            onChange={value => change(field.name, value)}
          />
        ))}
        <Button type="submit" variant="outline" disabled={busy} data-testid={named('submit')}>
          {submitLabel}
        </Button>
      </div>
    </form>
  );
}
