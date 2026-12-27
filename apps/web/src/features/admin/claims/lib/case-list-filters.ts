import { LIFECYCLE_STAGE_STATUSES, type LifecycleStage } from '../types';
import { parseAdminDiasporaOriginFilter } from './diaspora-origin-filter';

const STATUS_TABS: ReadonlySet<string> = new Set(['active', 'draft', 'closed']);

export function parseCaseStage(value: string | null | undefined): LifecycleStage | null {
  return value && Object.hasOwn(LIFECYCLE_STAGE_STATUSES, value) ? (value as LifecycleStage) : null;
}

const CASE_LIST_FILTERS = new Map<string, (value: string) => boolean>([
  ['search', value => Boolean(value.trim())],
  ['status', value => STATUS_TABS.has(value)],
  ['assigned', value => value === 'unassigned'],
  ['diaspora', value => parseAdminDiasporaOriginFilter(value) === 'diaspora'],
  ['lifecycle', value => parseCaseStage(value) !== null],
]);

/** Whether the read narrowed anything: the same values that getAdminClaimsV2 acts on, no others. */
export function isCaseListFiltered(params: Pick<URLSearchParams, 'get'>): boolean {
  return [...CASE_LIST_FILTERS].some(([name, isActive]) => isActive(params.get(name) ?? ''));
}

/** Counts ignore the selected stage. Treat new address filters as active until their parser is known. */
export function isOtherCaseListFilter([name, value]: [string, string | null | undefined]): boolean {
  if (value == null || name === 'page' || name === 'lifecycle') return false;
  if (name === 'view') return Boolean(value) && value !== 'list';
  return CASE_LIST_FILTERS.get(name)?.(value) ?? true;
}
