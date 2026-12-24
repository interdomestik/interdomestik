import { readFileSync } from 'node:fs';
import type { CaseSummary } from '@interdomestik/domain-member';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { CaseSummaryCard } from './accident-case-summary';
import { caseKindRegistry, renderCaseSummary } from './case-kind-registry';
import { GenericCaseSummary } from './generic-case-summary';

const summary: CaseSummary = {
  caseKind: 'accident',
  id: 'claim-1',
  reference: null,
  status: 'submitted',
  documentCount: 0,
  nextStep: 'team_review',
  occurredAt: null,
};

describe('caseKindRegistry', () => {
  it('registers the accident renderer exhaustively', () => {
    expect(caseKindRegistry.accident.component).toBe(CaseSummaryCard);
    expect(caseKindRegistry.generic.component).toBe(GenericCaseSummary);
  });

  it.each(['accident', 'generic'] as const)('renders %s as one row with one target', caseKind => {
    const row = {
      detail: 'Submitted',
      linkAs: 'a' as const,
      summary: { ...summary, caseKind },
      title: 'A',
    };
    const view = render(<ul>{renderCaseSummary({ ...row, href: '/case' })}</ul>);
    const item = screen.getByRole('listitem');
    expect(item).toHaveTextContent('Submitted');
    expect(screen.getByRole('link', { name: /^A/u })).toHaveAttribute('href', '/case');
    expect(item).not.toHaveTextContent('team_review');
    expect(item).not.toHaveTextContent('claim-1');
    view.rerender(<ul>{renderCaseSummary({ ...row, href: undefined })}</ul>);
    expect(screen.getByRole('listitem')).toHaveTextContent('Submitted');
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('keeps the unmounted leaf server-safe and boundary-clean', () => {
    const source = [
      'accident-case-summary.tsx',
      'case-kind-registry.ts',
      'generic-case-summary.tsx',
    ]
      .map(file => readFileSync(new URL(file, import.meta.url), 'utf8'))
      .join('\n');
    expect(source).not.toMatch(
      /['"]use client['"]|useState|useEffect|fetch\(|onClick|<button|backdrop|filter|glass|motion|w-\[|next-intl|@interdomestik\/(?:database|shared-auth|domain-(?!member))|next\//u
    );
    expect(source).toMatch(/import type .*@interdomestik\/domain-member/u);
  });
});
