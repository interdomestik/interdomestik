import {
  Badge,
  Button,
  PageHead,
  Row,
  RowList,
  Sheet,
  SheetContent,
  StateBlock,
  Status,
  Table,
} from '@interdomestik/ui';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import postcss from 'postcss';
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
    const forms = ['data-slot="X"', "'data-slot': 'X'", 'name="X"'];
    const unknown = [...slots].filter(
      slot => !forms.some(form => source.includes(form.replace('X', slot)))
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
    const title = screen.getByRole('heading', { level: 1, name: 'Aksident rrugor' });
    document.getElementById('case-title')?.focus();
    expect(title).toHaveFocus();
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
    // Where the block is the whole page it carries the title of the page.
    rerender(
      <StateBlock kind="empty" title="Nuk u gjet" description="Kthehuni." headingLevel={1} />
    );
    expect(screen.getByRole('heading', { level: 1, name: 'Nuk u gjet' })).toBeVisible();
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

describe('Table in a narrow place', () => {
  it('lets the keyboard reach a named scroll area, and changes nothing without the name', () => {
    const { rerender } = render(<Table scrollLabel="Rastet" />);
    const area = screen.getByRole('region', { name: 'Rastet' });
    expect(area).toHaveAttribute('tabindex', '0');
    expect(area).toContainElement(screen.getByRole('table'));
    rerender(<Table />);
    const plain = screen.getByRole('table').parentElement;
    expect(plain?.getAttributeNames()).toEqual(['class']);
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

  it.each([['Po ruhet'], [undefined]])('keeps a link a link while it waits: %s', loadingLabel => {
    render(
      <Button asChild loading loadingLabel={loadingLabel}>
        <a href="#next">Ruani</a>
      </Button>
    );
    const link = screen.getByRole('link', { name: loadingLabel ?? 'Loading...' });
    expect(link).toHaveAttribute('href', '#next');
    expect(link).toHaveAttribute('aria-busy', 'true');
    expect(link).toHaveAttribute('data-slot', 'button');
  });

  it('does not let a waiting link lead away or run its handlers', () => {
    const onClick = vi.fn();
    const onOuterClick = vi.fn();
    const onCapture = vi.fn();
    const parts = (loading: boolean) => (
      <Button
        asChild
        loading={loading}
        loadingLabel="Po ruhet"
        onClick={onOuterClick}
        onClickCapture={onCapture}
      >
        <a href="#next" onClick={onClick} onClickCapture={onCapture} onPointerDown={onCapture}>
          Ruani
        </a>
      </Button>
    );
    const { rerender } = render(parts(true));
    const link = screen.getByRole('link', { name: 'Po ruhet' });
    expect(link).toHaveAttribute('aria-disabled', 'true');
    fireEvent.pointerDown(link);
    expect(fireEvent.click(link)).toBe(false);
    // The middle button opens a new tab.
    expect(fireEvent(link, new MouseEvent('auxclick', { bubbles: true, cancelable: true }))).toBe(
      false
    );
    expect(onCapture).not.toHaveBeenCalled();
    expect(onClick).not.toHaveBeenCalled();
    expect(onOuterClick).not.toHaveBeenCalled();
    rerender(parts(false));
    expect(link).not.toHaveAttribute('aria-disabled');
    expect(fireEvent.click(link)).toBe(true);
    expect(onClick).toHaveBeenCalledOnce();
    expect(onOuterClick).toHaveBeenCalledOnce();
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

describe('the type that wins inside the scope', () => {
  const styles = postcss.parse(
    ['wp18-theme.css', 'wp18-components.css']
      .map(file => readFileSync(path.join(UI, 'styles', file), 'utf8'))
      .join('\n')
  );
  // jsdom applies no media query and no clamp(): show the computer rules and the largest display size.
  styles.walkAtRules('media', media => {
    if (media.params === '(min-width: 900px)' && media.nodes) media.replaceWith(media.nodes);
  });
  styles.walkDecls('font-size', declaration => {
    declaration.value = declaration.value.replace(/^min\(clamp\(.*, ([\d.]+rem)\), .*\)$/u, '$1');
  });
  const inScope = (children: ReactNode) =>
    render(
      <>
        <style>{styles.toString()}</style>
        <div data-wp18-theme="member" data-density="work">
          {children}
        </div>
      </>
    );

  it('gives a button and a link in its form the same height and line', () => {
    inScope(
      <>
        <Button>Ruani</Button>
        <Button asChild>
          <a href="#next">Hapni</a>
        </Button>
      </>
    );
    for (const part of [screen.getByRole('button'), screen.getByRole('link')]) {
      expect(getComputedStyle(part).lineHeight).toBe('1.25');
      expect(getComputedStyle(part).minHeight).toBe('3.125rem');
    }
  });

  it('makes a label a target of 44 px when it can be pressed', () => {
    inScope(
      <>
        <Badge>Hapur</Badge>
        <Badge role="button" tabIndex={0}>
          Filtro
        </Badge>
        <Badge onClick={() => undefined}>Mbyllur</Badge>
        <Badge onClickCapture={() => undefined}>Në pritje</Badge>
      </>
    );
    expect(getComputedStyle(screen.getByText('Hapur')).minHeight).toBe('1.875rem');
    for (const word of ['Filtro', 'Mbyllur', 'Në pritje']) {
      expect(getComputedStyle(screen.getByText(word)).minHeight).toBe('2.75rem');
    }
  });

  it('leaves the display headline its size in work density', () => {
    inScope(
      <>
        <h1>Rastet</h1>
        <h1 className="type-display">Mirë se vini</h1>
      </>
    );
    const [title, display] = screen.getAllByRole('heading', { level: 1 });
    expect(getComputedStyle(title).fontSize).toBe('2rem');
    expect(getComputedStyle(display).fontSize).toBe('4.75rem');
  });
});
