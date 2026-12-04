import { MAX_DATA_RECORDS } from './csv';

type LookupBinding = Readonly<{
  uploadKey: string;
  scopeWitness: string;
}>;

export type PreparedPriorPaidReplay = Readonly<{
  binding: LookupBinding;
  exactFileMac: string;
  orderedListMacs: readonly string[];
}>;

type ListLookup =
  | Readonly<{ kind: 'absent' | 'refused'; contentMac: string }>
  | Readonly<{
      kind: 'admitted';
      contentMac: string;
      priorUpload: string;
      position: number;
      listCount: number;
    }>;

export type PriorPaidReplayLookup =
  | Readonly<{ kind: 'incomplete' }>
  | Readonly<{
      kind: 'occupied-key';
      binding: LookupBinding;
      exactFileMac: string;
      priorUpload: 'complete-and-admitted' | 'refused';
    }>
  | Readonly<{
      kind: 'absent-key';
      binding: LookupBinding;
      lists: readonly ListLookup[];
    }>;

export type PriorPaidReplayDecision = 'replay' | 'conflict' | 'continue-preview';

function hasTag(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function assessBusinessReplay(
  orderedMacs: readonly string[],
  lists: readonly ListLookup[]
): PriorPaidReplayDecision {
  if (
    orderedMacs.length === 0 ||
    orderedMacs.length > MAX_DATA_RECORDS ||
    lists.length !== orderedMacs.length
  ) {
    return 'conflict';
  }

  const seen = new Set<string>();
  let previousUpload: string | undefined;
  let absent = 0;
  for (const [index, mac] of orderedMacs.entries()) {
    const list = lists[index];
    if (!hasTag(mac) || seen.has(mac) || !list || list.contentMac !== mac) return 'conflict';
    seen.add(mac);

    if (list.kind === 'absent') {
      absent += 1;
      continue;
    }
    if (
      list.kind !== 'admitted' ||
      !hasTag(list.priorUpload) ||
      list.position !== index + 1 ||
      list.listCount !== orderedMacs.length ||
      (previousUpload !== undefined && list.priorUpload !== previousUpload)
    ) {
      return 'conflict';
    }
    previousUpload = list.priorUpload;
  }

  if (absent === orderedMacs.length) return 'continue-preview';
  return absent === 0 ? 'replay' : 'conflict';
}

/**
 * Classifies evidence from one trusted lookup. The producer proves current full scope for
 * the original submitter before declaring an upload admitted. It binds both inputs to the
 * same lookup of the key for the tenant, entity and actor. The result carries no authority.
 */
export function assessPriorPaidReplay(
  prepared: PreparedPriorPaidReplay,
  lookup: PriorPaidReplayLookup
): PriorPaidReplayDecision {
  if (
    lookup.kind === 'incomplete' ||
    !hasTag(prepared.binding.uploadKey) ||
    !hasTag(prepared.binding.scopeWitness) ||
    !hasTag(prepared.exactFileMac) ||
    lookup.binding.uploadKey !== prepared.binding.uploadKey ||
    lookup.binding.scopeWitness !== prepared.binding.scopeWitness
  ) {
    return 'conflict';
  }

  if (lookup.kind === 'occupied-key') {
    return lookup.priorUpload === 'complete-and-admitted' &&
      lookup.exactFileMac === prepared.exactFileMac
      ? 'replay'
      : 'conflict';
  }

  return assessBusinessReplay(prepared.orderedListMacs, lookup.lists);
}
