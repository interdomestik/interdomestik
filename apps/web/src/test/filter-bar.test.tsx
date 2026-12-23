import { FilterBar, type FilterBarProps, type FilterSelect } from '@interdomestik/ui';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { MouseEvent } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

const STATUS_FILTER: FilterSelect = {
  name: 'status',
  label: 'Statusi',
  value: 'open',
  options: [
    { value: '', label: 'Të gjitha statuset' },
    { value: 'open', label: 'Të hapura' },
  ],
};
const ORIGIN_FILTER: FilterSelect = {
  name: 'origin',
  label: 'Origjina',
  value: '',
  options: [
    { value: '', label: 'Të gjitha origjinat' },
    { value: 'web', label: 'Uebi' },
  ],
};

describe('FilterBar', () => {
  const bar = (onApply?: FilterBarProps['onApply'], more: Partial<FilterBarProps> = {}) => (
    <FilterBar
      search={{ name: 'q', label: 'Kërkoni një rast', value: 'Arta' }}
      filters={[STATUS_FILTER, ORIGIN_FILTER]}
      filtersLabel="Filtrat"
      submitLabel="Zbatoni"
      keep={{ tab: 'mine' }}
      onApply={onApply}
      {...more}
    />
  );

  it('says on the phone button what is on, and opens the group it controls', async () => {
    render(bar());
    const toggle = screen.getByRole('button', { name: 'Filtrat: Të hapura' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    const group = document.getElementById(toggle.getAttribute('aria-controls') ?? '');
    expect(group).toHaveAttribute('data-open');
    expect(group).toContainElement(screen.getByLabelText('Statusi'));
  });

  it('hands over every value, the kept ones too, and closes the group', async () => {
    const onApply = vi.fn();
    render(bar(onApply));
    await userEvent.click(screen.getByRole('button', { name: /^Filtrat/u }));
    await userEvent.selectOptions(screen.getByLabelText('Origjina'), 'web');
    const search = screen.getByRole('searchbox', { name: 'Kërkoni një rast' });
    await userEvent.clear(search);
    await userEvent.type(search, 'Besa');
    // A choice alone never reloads the list.
    expect(onApply).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Zbatoni' }));
    expect(onApply).toHaveBeenCalledExactlyOnceWith({
      tab: 'mine',
      q: 'Besa',
      status: 'open',
      origin: 'web',
    });
    expect(screen.getByRole('button', { name: /^Filtrat/u })).toHaveAttribute(
      'aria-expanded',
      'false'
    );
  });

  it('keeps the field, its focus and a draft while the applied search changes', async () => {
    const applied = (value: string) =>
      bar(undefined, { search: { name: 'q', label: 'Kërko', value } });
    const { rerender } = render(applied('Arta'));
    const field = screen.getByRole('searchbox');
    field.focus();
    rerender(applied('Besa'));
    expect(screen.getByRole('searchbox')).toBe(field);
    expect(field).toHaveValue('Besa');
    expect(field).toHaveFocus();
    await userEvent.type(field, 'rta');
    rerender(applied('Drita'));
    expect(field).toHaveValue('Besarta');
  });

  it('follows a filter that was taken off elsewhere', () => {
    const { rerender } = render(bar());
    const select = screen.getByLabelText('Statusi');
    rerender(bar(undefined, { filters: [{ ...STATUS_FILTER, value: '' }] }));
    expect(screen.getByLabelText('Statusi')).toBe(select);
    expect(select).toHaveValue('');
    expect(screen.getByRole('button', { name: 'Filtrat' })).toBeInTheDocument();
  });

  it('follows the applied filter when its old option goes away in the same step', async () => {
    const onApply = vi.fn();
    const closed = { value: 'closed', label: 'Të mbyllura' };
    const [all, open] = STATUS_FILTER.options;
    const { rerender } = render(
      bar(onApply, { filters: [{ ...STATUS_FILTER, options: [all, open, closed] }] })
    );
    const select = screen.getByLabelText('Statusi');
    rerender(
      bar(onApply, { filters: [{ ...STATUS_FILTER, value: 'closed', options: [all, closed] }] })
    );
    expect(screen.getByLabelText('Statusi')).toBe(select);
    expect(select).toHaveValue('closed');
    await userEvent.click(screen.getByRole('button', { name: 'Zbatoni' }));
    expect(onApply).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ status: 'closed' }));
  });

  it('keeps a chosen filter that is not applied yet, and drops it when its option goes away', async () => {
    const closed = { value: 'closed', label: 'Të mbyllura' };
    const options = [...STATUS_FILTER.options, closed];
    const { rerender } = render(bar(undefined, { filters: [{ ...STATUS_FILTER, options }] }));
    const select = screen.getByLabelText('Statusi');
    await userEvent.selectOptions(select, 'closed');
    rerender(bar(undefined, { filters: [{ ...STATUS_FILTER, options }], busy: true }));
    expect(select).toHaveValue('closed');
    rerender(bar());
    expect(select).toHaveValue('open');
  });

  it('follows the applied filter again after a choice was taken back', async () => {
    const onApply = vi.fn();
    const options = [...STATUS_FILTER.options, { value: 'closed', label: 'Të mbyllura' }];
    const applied = (value: string) =>
      bar(onApply, { filters: [{ ...STATUS_FILTER, value, options }] });
    const { rerender } = render(applied('open'));
    const select = screen.getByLabelText('Statusi');
    await userEvent.selectOptions(select, 'closed');
    await userEvent.selectOptions(select, 'open');
    rerender(applied('closed'));
    await userEvent.click(screen.getByRole('button', { name: 'Zbatoni' }));
    expect(onApply).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ status: 'closed' }));
  });

  it('takes the applied filter when its options come after the page is live', () => {
    const [all, open] = STATUS_FILTER.options;
    const closed = { value: 'closed', label: 'Të mbyllura' };
    const withOptions = (options: FilterSelect['options']) =>
      bar(undefined, { filters: [{ ...STATUS_FILTER, value: 'closed', options }] });
    const container = document.createElement('div');
    document.body.append(container);
    container.innerHTML = renderToString(withOptions([all]));
    const { rerender } = render(withOptions([all]), { container, hydrate: true });
    expect(screen.getByLabelText('Statusi')).toHaveValue('');
    rerender(withOptions([all, open, closed]));
    expect(screen.getByLabelText('Statusi')).toHaveValue('closed');
  });

  it('keeps what was typed and chosen before the page is live', () => {
    const container = document.createElement('div');
    document.body.append(container);
    container.innerHTML = renderToString(bar());
    const search = container.querySelector<HTMLInputElement>('input[type="search"]');
    const origin = container.querySelector<HTMLSelectElement>('select[name="origin"]');
    if (!search || !origin) throw new Error('fields missing');
    search.value = 'Besa';
    origin.value = 'web';
    render(bar(), { container, hydrate: true });
    expect(search).toHaveValue('Besa');
    expect(origin).toHaveValue('web');
  });

  it('shows the submit button at once when there is only a search', () => {
    render(bar(undefined, { filters: [] }));
    expect(screen.queryByRole('button', { name: /^Filtrat/u })).toBeNull();
    const group = screen.getByRole('button', { name: 'Zbatoni' }).parentElement;
    expect(group).toHaveAttribute('data-slot', 'filter-group');
    expect(group).toHaveAttribute('data-open');
  });

  it('is a GET form to the given address when nobody handles the values', () => {
    render(bar(undefined, { action: '/staff/claims' }));
    const form = screen.getByRole<HTMLFormElement>('search');
    expect(form.method).toBe('get');
    expect(form).toHaveAttribute('action', '/staff/claims');
    expect(Object.fromEntries(new FormData(form))).toEqual({
      tab: 'mine',
      q: 'Arta',
      status: 'open',
      origin: '',
    });
    // `true`: nothing stopped the browser from sending the form.
    expect(fireEvent.submit(form)).toBe(true);
  });

  it.each([['with a handler', vi.fn()] as const, ['as a GET form', undefined] as const])(
    'refuses a submit by script while the list is on its way: %s',
    (_name, onApply) => {
      render(bar(onApply, { busy: true }));
      expect(fireEvent.submit(screen.getByRole('search'))).toBe(false);
      if (onApply) expect(onApply).not.toHaveBeenCalled();
    }
  );

  it('refuses a second submit while the list is on its way', async () => {
    const onApply = vi.fn();
    render(bar(onApply, { busy: true, testId: 'queue' }));
    expect(screen.getByTestId('queue-form')).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByTestId('queue-submit')).toBeDisabled();
    await userEvent.type(screen.getByTestId('queue-input'), '{Enter}');
    expect(onApply).not.toHaveBeenCalled();
  });

  it('clears the search, draft included, and puts the focus back into the field', async () => {
    const onClick = vi.fn((event: MouseEvent) => event.preventDefault());
    const clear = { href: '/staff/claims', label: 'Pastroni', onClick };
    const { rerender } = render(bar(undefined, { clear }));
    const field = screen.getByRole('searchbox');
    await userEvent.type(field, ' B');
    await userEvent.click(screen.getByRole('link', { name: 'Pastroni' }));
    expect(onClick).toHaveBeenCalledOnce();
    expect(field).toHaveValue('');
    expect(field).toHaveFocus();
    // The list is still on its way: the old search does not come back.
    rerender(bar(undefined, { clear, busy: true }));
    expect(field).toHaveValue('');
    rerender(bar(undefined, { clear, search: { name: 'q', label: 'Kërko', value: '' } }));
    expect(screen.queryByRole('link', { name: 'Pastroni' })).toBeNull();
  });
});
