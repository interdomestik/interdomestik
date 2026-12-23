import { FilterBar } from '@interdomestik/ui';
import { fireEvent, render, screen } from '@testing-library/react';
import { useState, type ReactElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

/**
 * What changes, against what the person did before: the list, the phone button and the sent value
 * always agree.
 */
describe('FilterBar drafts', () => {
  const OPTIONS = {
    all: { value: '', label: 'Të gjitha' },
    open: { value: 'open', label: 'Të hapura' },
    closed: { value: 'closed', label: 'Të mbyllura' },
    waiting: { value: 'waiting', label: 'Në pritje' },
  };
  type Name = keyof typeof OPTIONS;
  const setup = () => {
    const onApply = vi.fn();
    const view = (value: string, names: readonly Name[], q = 'Arta') => (
      <FilterBar
        search={{ name: 'q', label: 'Kërko', value: q }}
        filters={[
          { name: 'status', label: 'Statusi', value, options: names.map(name => OPTIONS[name]) },
        ]}
        filtersLabel="Filtrat"
        submitLabel="Zbatoni"
        onApply={onApply}
      />
    );
    const select = () => screen.getByLabelText<HTMLSelectElement>('Statusi');
    const search = () => screen.getByRole<HTMLInputElement>('searchbox');
    const expectStatus = (status: string) => {
      const label = Object.values(OPTIONS).find(option => option.value === status)?.label;
      const isOffered = Array.from(select().options).some(option => option.text === label);
      const word = isOffered ? label : status;
      const name = status ? `Filtrat: ${word}` : 'Filtrat';
      expect(screen.getByRole('button', { name })).toBeInTheDocument();
      expect(select().value).toBe(status);
      expect(select().selectedOptions).toHaveLength(1);
      onApply.mockClear();
      fireEvent.submit(screen.getByRole('search'));
      expect(onApply).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ status }));
    };
    const server = (element: ReactElement) => {
      const container = document.createElement('div');
      document.body.append(container);
      container.innerHTML = renderToString(element);
      return container;
    };
    return { view, select, search, expectStatus, server, onApply };
  };
  const ALL: readonly Name[] = ['all', 'open', 'closed', 'waiting'];
  // Applied before: "open". The steps are the choices of the person, in order.
  const NO_EDIT: readonly string[] = [];
  const EDIT = ['waiting'];
  const TAKEN_BACK = ['waiting', 'open'];

  it.each([
    ['no edit', NO_EDIT, 'closed'],
    ['an edit', EDIT, 'waiting'],
    ['an edit taken back', TAKEN_BACK, 'closed'],
  ])('applied value changes after %s', (_name, steps, expected) => {
    const { view, select, expectStatus } = setup();
    const { rerender } = render(view('open', ALL));
    for (const value of steps) fireEvent.change(select(), { target: { value } });
    rerender(view('closed', ALL));
    expectStatus(expected);
  });

  it.each([
    ['no edit', NO_EDIT, 'open'],
    ['an edit', EDIT, 'waiting'],
    ['an edit taken back', TAKEN_BACK, 'open'],
  ])('options change after %s', (_name, steps, expected) => {
    const { view, select, expectStatus } = setup();
    const { rerender } = render(view('open', ALL));
    for (const value of steps) fireEvent.change(select(), { target: { value } });
    rerender(view('open', ['all', 'waiting', 'open']));
    expectStatus(expected);
    rerender(view('closed', ALL));
    // expectStatus submits: the new applied value is the answer to that.
    expectStatus('closed');
  });

  it.each([
    ['no edit', NO_EDIT],
    ['an edit', EDIT],
    ['an edit taken back', TAKEN_BACK],
  ])('the applied value changes to one that is not offered after %s', (_name, steps) => {
    const { view, select, expectStatus } = setup();
    const { rerender } = render(view('open', ALL));
    for (const value of steps) fireEvent.change(select(), { target: { value } });
    rerender(view('closed', ['all', 'open']));
    expectStatus('closed');
    expect(screen.getByRole('button', { name: 'Filtrat: closed' })).toBeInTheDocument();
    rerender(view('closed', ALL));
    expectStatus('closed');
    expect(select().options).toHaveLength(ALL.length);
  });

  it.each([
    ['no edit', NO_EDIT],
    ['an edit', EDIT],
    ['an edit taken back', TAKEN_BACK],
  ])('the applied option goes away and comes back after %s', (_name, steps) => {
    const { view, select, expectStatus } = setup();
    const { rerender } = render(view('open', ALL));
    for (const value of steps) fireEvent.change(select(), { target: { value } });
    // The chosen option goes as well, so nothing the person chose is left.
    rerender(view('open', ['all', 'closed']));
    expectStatus('open');
    rerender(view('open', ALL));
    expectStatus('open');
  });

  it.each([
    ['no edit', NO_EDIT],
    ['an edit', EDIT],
    ['an edit taken back', TAKEN_BACK],
  ])('the page becomes live after %s: a choice from before is dropped', (_name, steps) => {
    const { view, select, expectStatus, server } = setup();
    const container = server(view('open', ALL));
    for (const value of steps) select().value = value;
    const { rerender } = render(view('open', ALL), { container, hydrate: true });
    expectStatus('open');
    rerender(view('closed', ALL));
    expectStatus('closed');
  });

  it('the page becomes live with an applied value that is offered only later', () => {
    const { view, expectStatus, server } = setup();
    const container = server(view('closed', ['all']));
    const { rerender } = render(view('closed', ['all']), { container, hydrate: true });
    expectStatus('closed');
    rerender(view('closed', ALL));
    expectStatus('closed');
  });

  it.each([
    ['no edit', NO_EDIT, 'Besa'],
    ['an edit', ['Drita'], 'Drita'],
    ['an edit taken back', ['Drita', 'Arta'], 'Besa'],
  ])('the applied search changes after %s, typed live or before', (_name, steps, expected) => {
    for (const isLive of [true, false]) {
      const { view, search, server, onApply } = setup();
      const container = server(view('open', ALL));
      if (!isLive) for (const value of steps) search().value = value;
      const { rerender, unmount } = render(view('open', ALL), { container, hydrate: true });
      if (isLive) for (const value of steps) fireEvent.change(search(), { target: { value } });
      rerender(view('open', ALL, 'Besa'));
      expect(search()).toHaveValue(expected);
      onApply.mockClear();
      fireEvent.submit(screen.getByRole('search'));
      expect(onApply).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ q: expected }));
      unmount();
      container.remove();
    }
  });

  it('ends a submitted draft with the answer, even when the page changed what was sent', () => {
    const { view, search } = setup();
    const { rerender } = render(view('open', ALL));
    fireEvent.change(search(), { target: { value: 'Besa  ' } });
    // Another change arrives first: the text is not submitted yet and stays.
    rerender(view('open', ALL, 'Drita'));
    fireEvent.submit(screen.getByRole('search'));
    expect(search()).toHaveValue('Besa  ');
    rerender(view('open', ALL, 'Besa'));
    expect(search()).toHaveValue('Besa');
    rerender(view('open', ALL, 'Arta'));
    expect(search()).toHaveValue('Arta');
  });

  it('keeps what is typed after a submit while the answer is on its way', () => {
    const { view, search } = setup();
    const { rerender } = render(view('open', ALL));
    fireEvent.change(search(), { target: { value: 'Besa' } });
    fireEvent.submit(screen.getByRole('search'));
    fireEvent.change(search(), { target: { value: 'Besart' } });
    rerender(view('open', ALL, 'Besa'));
    expect(search()).toHaveValue('Besart');
  });

  it.each([
    ['an edit', EDIT, 'waiting'],
    ['an edit taken back', TAKEN_BACK, 'open'],
    ['a choice of all', [''], ''],
  ])('the person closes the group after %s', (_name, steps, expected) => {
    const { view, select, expectStatus } = setup();
    render(view('open', ALL));
    fireEvent.click(screen.getByRole('button', { name: /^Filtrat/u }));
    for (const value of steps) fireEvent.change(select(), { target: { value } });
    fireEvent.click(screen.getByRole('button', { name: /^Filtrat/u }));
    expect(screen.getByRole('button', { name: /^Filtrat/u })).toHaveAttribute(
      'aria-expanded',
      'false'
    );
    expectStatus(expected);
    // The page answered with the same applied value: the choice is still there, and still named.
    expectStatus(expected);
  });

  it('takes an answer that comes in the same step as the submit', () => {
    function Page() {
      const [applied, setApplied] = useState({ q: 'Arta', status: 'open' });
      return (
        <FilterBar
          search={{ name: 'q', label: 'Kërko', value: applied.q }}
          filters={[
            {
              name: 'status',
              label: 'Statusi',
              value: applied.status,
              options: [OPTIONS.all, OPTIONS.open, OPTIONS.closed],
            },
          ]}
          filtersLabel="Filtrat"
          submitLabel="Zbatoni"
          onApply={values => setApplied({ q: values.q.trim(), status: '' })}
        />
      );
    }
    render(<Page />);
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'Besa  ' } });
    fireEvent.change(screen.getByLabelText('Statusi'), { target: { value: 'closed' } });
    fireEvent.submit(screen.getByRole('search'));
    expect(screen.getByRole('searchbox')).toHaveValue('Besa');
    expect(screen.getByLabelText('Statusi')).toHaveValue('');
    expect(screen.getByRole('button', { name: 'Filtrat' })).toBeInTheDocument();
  });
});
