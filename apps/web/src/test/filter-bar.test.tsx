import { FilterBar, type FilterBarProps, type FilterSelect } from '@interdomestik/ui';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { MouseEvent } from 'react';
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
    rerender(bar(undefined, { clear, search: { name: 'q', label: 'Kërko', value: '' } }));
    expect(screen.queryByRole('link', { name: 'Pastroni' })).toBeNull();
  });
});
