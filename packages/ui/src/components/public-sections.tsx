import { ArrowRight, Check } from 'lucide-react';
import * as React from 'react';

import type { LinkAs, LinkTarget } from '../lib/link-target';
import { Button } from './button';
import { MembershipCard, type MembershipCardProps } from './membership-card';
import { Row, RowList } from './row';

/* The four public sections of design standard 1.0, section 7. Each stands at most once on a page,
   in this order: benefits, (how it works), membership, trust, (questions), closing. */

type TwoToFour<T> = readonly [T, T] | readonly [T, T, T] | readonly [T, T, T, T];
type ThreeOrFour<T> = readonly [T, T, T] | readonly [T, T, T, T];
type UpToFour<T> = readonly [T] | TwoToFour<T>;

export type PublicBenefit = Readonly<{ icon: React.ReactNode; title: string; text: string }>;
export type PublicFact = Readonly<{ title: string; text: string }>;

type SectionProps = Readonly<{ title: string; id?: string; className?: string }>;

function Section({
  name,
  title,
  id,
  className,
  children,
  intro,
}: SectionProps & Readonly<{ name: string; intro?: string; children: React.ReactNode }>) {
  const headingId = React.useId();
  return (
    <section id={id} aria-labelledby={headingId} data-slot={name} className={className}>
      <div data-slot="public-section-head">
        <h2 id={headingId}>{title}</h2>
        {intro ? <p>{intro}</p> : null}
      </div>
      {children}
    </section>
  );
}

export function PublicBenefits({
  intro,
  items,
  ...section
}: SectionProps & Readonly<{ intro: string; items: ThreeOrFour<PublicBenefit> }>) {
  return (
    <Section name="public-benefits" intro={intro} {...section}>
      <ul role="list" data-count={items.length}>
        {items.map(item => (
          <li key={item.title}>
            <span data-slot="tile" aria-hidden="true">
              {item.icon}
            </span>
            <h3>{item.title}</h3>
            <p>{item.text}</p>
          </li>
        ))}
      </ul>
    </Section>
  );
}

type SampleCard = Pick<MembershipCardProps, 'label' | 'title' | 'detail'> &
  Readonly<{ sampleLabel: string }>;

export function PublicMembership({
  facts,
  note,
  action,
  actionVariant = 'default',
  card,
  linkAs: LinkComponent = 'a',
  ...section
}: SectionProps &
  LinkAs &
  Readonly<{
    facts: UpToFour<string>;
    /** One muted line below the facts, for example that joining is not open yet. */
    note?: string;
    action: LinkTarget;
    /** On the soft blue panel the second choice is the line button, never the quiet one. */
    actionVariant?: 'default' | 'outline';
    card: SampleCard;
  }>) {
  return (
    <Section name="public-membership" {...section}>
      <ul role="list">
        {facts.map(fact => (
          <li key={fact}>
            <Check aria-hidden="true" />
            <span>{fact}</span>
          </li>
        ))}
      </ul>
      {note ? <p data-slot="public-membership-note">{note}</p> : null}
      <Button asChild variant={actionVariant}>
        <LinkComponent href={action.href}>
          {action.label}
          <ArrowRight aria-hidden="true" />
        </LinkComponent>
      </Button>
      <MembershipCard tone="valid" {...card} />
    </Section>
  );
}

export function PublicTrust({
  facts,
  ...section
}: SectionProps & Readonly<{ facts: TwoToFour<PublicFact> }>) {
  return (
    <Section name="public-trust" {...section}>
      <RowList>
        {facts.map(fact => (
          <Row key={fact.title} title={fact.title} detail={fact.text} />
        ))}
      </RowList>
    </Section>
  );
}

export function PublicClosing({
  action,
  contact,
  linkAs: LinkComponent = 'a',
  ...section
}: SectionProps & LinkAs & Readonly<{ action: LinkTarget; contact: LinkTarget }>) {
  return (
    <Section name="public-closing" {...section}>
      <LinkComponent href={action.href} data-slot="public-closing-action">
        {action.label}
        <ArrowRight aria-hidden="true" />
      </LinkComponent>
      <LinkComponent href={contact.href} data-slot="public-closing-contact">
        {contact.label}
      </LinkComponent>
    </Section>
  );
}
