import {
  MembershipCard,
  PublicBenefits,
  PublicClosing,
  PublicMembership,
  PublicTrust,
} from '@interdomestik/ui';
import { render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';

const AppLink = ({ children, ...props }: { href: string; children?: ReactNode }) => (
  <a data-app-link="" {...props}>
    {children}
  </a>
);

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

  it('says that joining is closed and then offers the line button', () => {
    render(
      <PublicMembership
        title="Anëtarësia"
        facts={['Fakti i parë']}
        note="Anëtarësimi i ri online ende nuk është hapur."
        action={{ href: '/login', label: 'Jeni anëtar? Hyni' }}
        actionVariant="outline"
        card={{ label: 'Karta', title: 'Emri', sampleLabel: 'Shembull' }}
      />
    );
    const button = screen.getByRole('link', { name: 'Jeni anëtar? Hyni' });
    expect(button).toHaveAttribute('data-variant', 'outline');
    expect(button.previousElementSibling).toHaveTextContent(/ende nuk është hapur/u);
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
