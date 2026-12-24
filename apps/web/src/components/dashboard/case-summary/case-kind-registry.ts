import { createElement, type ComponentType } from 'react';

import type { CaseSummaryKind } from '@interdomestik/domain-member';

import { CaseSummaryCard, type CaseSummaryCardProps } from './accident-case-summary';
import { GenericCaseSummary } from './generic-case-summary';

type CaseKindDescriptor = { component: ComponentType<CaseSummaryCardProps> };

export const caseKindRegistry = {
  accident: { component: CaseSummaryCard },
  generic: { component: GenericCaseSummary },
} satisfies Record<CaseSummaryKind, CaseKindDescriptor>;

export function renderCaseSummary(props: CaseSummaryCardProps) {
  const { caseKind, id } = props.summary;
  return createElement(caseKindRegistry[caseKind].component, { ...props, key: id });
}
