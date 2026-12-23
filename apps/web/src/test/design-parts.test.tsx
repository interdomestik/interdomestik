import {
  Button,
  FilterBar,
  MembershipCard,
  PageHead,
  PublicBenefits,
  PublicClosing,
  PublicMembership,
  PublicTrust,
  Row,
  RowList,
  Sheet,
  SheetContent,
  StateBlock,
  Status,
  type FilterSelect,
} from '@interdomestik/ui';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

const UI = path.resolve(__dirname, '../../../../packages/ui/src');
const AppLink = ({ children, ...props }: { href: string; children?: ReactNode }) => (
  <a data-app-link="" {...props}>
    {children}
  </a>
);

describe('the parts of design standard 1.0', () => {
  it('styles only slots that a component renders', () => {
    const css = readdirSync(path.join(UI, 'styles'))
      .filter(file => file.startsWith('wp18-'))
      .map(file => readFileSync(path.join(UI, 'styles', file), 'utf8'))
      .join('\n');
    const source = readdirSync(path.join(UI, 'components'))
      .filter(file => file.endsWith('.tsx') && !file.includes('.stories.'))
      .map(file => readFileSync(path.join(UI, 'components', file), 'utf8'))
      .join('\n');
    const slots = new Set([...css.matchAll(/\[data-slot='([a-z-]+)'\]/gu)].map(match => match[1]));
    expect(slots.size).toBeGreaterThan(30);
    const unknown = [...slots].filter(
      slot => !new RegExp(`(?:data-slot['"]?[=:] ?|name=)['"]${slot}['"]`, 'u').test(source)
    );
    expect(unknown).toEqual([]);
  });

  it('gives a status its word and hides the mark', () => {
    render(<Status tone="failed">Dështoi</Status>);
    const status = screen.getByText('Dështoi').parentElement;
    expect(status).toHaveAttribute('data-tone', 'failed');
    expect(status?.querySelector('[data-slot="status-mark"]')).toHaveAttribute(
      'aria-hidden',
      'true'
    );
  });

  it('heads a page with one h1, a named way back through the app link and one action', () => {
    render(
      <PageHead
        title="Aksident rrugor"
        titleId="case-title"
        back={{ href: '/staff/claims?page=2', label: 'Rastet' }}
        status={<Status tone="turn">Radha juaj</Status>}
        description="Kontrolloni dokumentet."
        action={<Button>Hapni detyrën</Button>}
        linkAs={AppLink}
      />
    );
    expect(screen.getByRole('heading', { level: 1, name: 'Aksident rrugor' })).toHaveAttribute(
      'id',
      'case-title'
    );
    const back = screen.getByRole('link', { name: 'Rastet' });
    expect(back).toHaveAttribute('href', '/staff/claims?page=2');
    expect(back).toHaveAttribute('data-app-link');
    expect(screen.getByRole('button', { name: 'Hapni detyrën' })).toBeVisible();
  });

  it('announces an error and a wait, but not an empty list', () => {
    const { rerender } = render(
      <StateBlock kind="error" title="Nuk u ngarkua" description="Asgjë nuk humbi." />
    );
    expect(within(screen.getByRole('alert')).getByRole('heading', { level: 2 })).toHaveTextContent(
      'Nuk u ngarkua'
    );
    rerender(<StateBlock kind="waiting" title="Po ngarkohen rastet" />);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('status')).toHaveTextContent(/^Po ngarkohen rastet$/u);
    expect(document.querySelectorAll('[aria-hidden="true"] [data-slot="skeleton"]')).toHaveLength(
      3
    );
    rerender(<StateBlock kind="empty" title="Asnjë rast" description="Nisni një rast." />);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('makes the whole row the target, and only when it leads somewhere', async () => {
    const onSelect = vi.fn();
    render(
      <RowList>
        <Row title="Rasti" detail="Verifikim" href="/member/claims/1" linkAs={AppLink} />
        <Row title="Filtro" onSelect={onSelect} />
        <Row title="Kush jemi" detail="Fakt" />
      </RowList>
    );
    const rows = within(screen.getByRole('list')).getAllByRole('listitem');
    const link = within(rows[0]).getByRole('link', { name: /Rasti.*Verifikim/u });
    expect(link.parentElement).toBe(rows[0]);
    expect(link).toHaveAttribute('data-app-link');
    expect(link).toHaveAttribute('data-lines', '2');
    await userEvent.click(within(rows[1]).getByRole('button', { name: 'Filtro' }));
    expect(onSelect).toHaveBeenCalledOnce();
    expect(within(rows[2]).queryByRole('link')).toBeNull();
    expect(rows[2].querySelector('[data-slot="row-arrow"]')).toBeNull();
  });
});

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
  const bar = (onApply?: (values: Readonly<Record<string, string>>) => void) => (
    <FilterBar
      search={{ name: 'q', label: 'Kërkoni një rast', value: 'Arta' }}
      filters={[STATUS_FILTER, ORIGIN_FILTER]}
      filtersLabel="Filtrat"
      submitLabel="Zbatoni"
      keep={{ tab: 'mine' }}
      onApply={onApply}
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
});

describe('Button while it waits', () => {
  it('says so in the given words and keeps both texts in one cell for a steady width', () => {
    const { rerender } = render(<Button loadingLabel="Po ruhet">Ruani</Button>);
    const button = screen.getByRole('button', { name: 'Ruani' });
    expect(button.querySelectorAll('[class*="[grid-area:1/1]"]')).toHaveLength(2);
    rerender(
      <Button loading loadingLabel="Po ruhet">
        Ruani
      </Button>
    );
    expect(screen.getByRole('button', { name: 'Po ruhet' })).toBe(button);
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute('aria-busy', 'true');
    expect(button.querySelectorAll('[class*="[grid-area:1/1]"]')).toHaveLength(2);
  });

  it('stays as it was without the new label', () => {
    render(<Button>Ruani</Button>);
    expect(screen.getByRole('button').innerHTML).toBe('Ruani');
  });
});

describe('the scope in a portal', () => {
  it.each([['member'], [undefined]])('gives the overlay the scope of its sheet: %s', scope => {
    render(
      <Sheet open>
        <SheetContent titleText="Menyja" data-wp18-theme={scope}>
          Përmbajtja
        </SheetContent>
      </Sheet>
    );
    const overlay = document.querySelector('[data-slot="overlay"]');
    expect(overlay?.getAttribute('data-wp18-theme') ?? undefined).toBe(scope);
  });
});

describe('the public sections', () => {
  const benefit = (title: string) => ({ icon: <svg />, title, text: 'Një rresht.' });

  it('names each section by its heading and marks the card as a sample', () => {
    render(
      <>
        <PublicBenefits
          title="Përfitimet"
          intro="Një fjali."
          items={[benefit('Një'), benefit('Dy'), benefit('Tre')]}
        />
        <PublicMembership
          title="Anëtarësia"
          facts={['Fakti i parë', 'Fakti i dytë']}
          action={{ href: '/pricing', label: 'Shikoni anëtarësinë' }}
          card={{ label: 'Karta', title: 'Emri i anëtarit', sampleLabel: 'Shembull' }}
          linkAs={AppLink}
        />
        <PublicTrust
          title="Besimi"
          facts={[
            { title: 'Kush jemi', text: 'Fakt.' },
            { title: 'Çfarë nuk bëjmë', text: 'Fakt.' },
          ]}
        />
        <PublicClosing
          title="Tregoni çfarë ndodhi."
          action={{ href: '/start', label: 'Nisni një rast' }}
          contact={{ href: 'tel:+38349900600', label: 'Na telefononi' }}
          linkAs={AppLink}
        />
      </>
    );
    expect(screen.getAllByRole('region').map(region => region.getAttribute('data-slot'))).toEqual([
      'public-benefits',
      'public-membership',
      'public-trust',
      'public-closing',
    ]);
    const membership = screen.getByRole('region', { name: 'Anëtarësia' });
    expect(within(membership).getByText('Shembull')).toBeVisible();
    expect(within(membership).getByRole('link', { name: 'Shikoni anëtarësinë' })).toHaveAttribute(
      'data-slot',
      'button'
    );
    expect(
      within(screen.getByRole('region', { name: 'Përfitimet' })).getAllByRole('heading', {
        level: 3,
      })
    ).toHaveLength(3);
    expect(
      within(screen.getByRole('region', { name: 'Tregoni çfarë ndodhi.' }))
        .getAllByRole('link')
        .map(link => link.getAttribute('href'))
    ).toEqual(['/start', 'tel:+38349900600']);
  });

  it('makes the membership card one link when it leads somewhere', () => {
    render(
      <MembershipCard tone="valid" label="Anëtarësia" title="Aktive" href="/member/membership" />
    );
    expect(screen.getByRole('link', { name: /Anëtarësia.*Aktive/u })).toHaveAttribute(
      'data-tone',
      'valid'
    );
  });
});
