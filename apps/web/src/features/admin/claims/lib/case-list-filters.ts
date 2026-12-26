import { LIFECYCLE_STAGE_STATUSES, type LifecycleStage } from '../types';
import { parseAdminDiasporaOriginFilter } from './diaspora-origin-filter';

const STATUS_TABS: ReadonlySet<string> = new Set(['active', 'draft', 'closed']);

export function parseCaseStage(value: string | null | undefined): LifecycleStage | null {
  return value && Object.hasOwn(LIFECYCLE_STAGE_STATUSES, value) ? (value as LifecycleStage) : null;
}

/** Whether the read narrowed anything: the same values that getAdminClaimsV2 acts on, no others. */
export function isCaseListFiltered(params: Pick<URLSearchParams, 'get'>): boolean {
  return (
    Boolean(params.get('search')?.trim()) ||
    STATUS_TABS.has(params.get('status') ?? '') ||
    params.get('assigned') === 'unassigned' ||
    parseAdminDiasporaOriginFilter(params.get('diaspora')) === 'diaspora' ||
    parseCaseStage(params.get('lifecycle')) !== null
  );
}
