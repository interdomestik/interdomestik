import { timingSafeEqual } from 'node:crypto';
import { requireFact, type PortalCheck, type PortalGroup, type Scope } from './protocol.server';

export const PROOF_LIFETIME_MS = 10 * 60_000;
export const intentPattern = /^[0-9a-f]{64}\.[0-9a-f]{64}$/u;
export const freshnessPattern = /^\d{1,16}\.[0-9a-f]{64}$/u;

/** The browser-held request. `file` is the keyed fingerprint of the exact original bytes. */
export type OriginalRequest = Readonly<{
  key: string;
  file: string;
  predecessor: string | null;
}>;
export type BoundGroup = Readonly<{
  digest: string;
  previous: string | null;
  assignmentId: string;
}>;
/** What the preview displayed for one group. */
export type ShownGroup = BoundGroup & Readonly<{ capacity: number | null }>;

function sameTag(left: string, right: string) {
  const [a, b] = [Buffer.from(left), Buffer.from(right)];
  return a.byteLength === b.byteLength && timingSafeEqual(a, b);
}

const requestTag = (s: Scope, session: string, q: OriginalRequest) =>
  s.mac('intent', 'submit', session, s.actor, s.role, s.entity, q.key, q.file, q.predecessor);

const bindingTag = (s: Scope, request: string, groups: readonly BoundGroup[]) =>
  s.mac(
    'intent-binding',
    request,
    groups.length,
    ...groups.flatMap(group => [group.digest, group.previous, group.assignmentId])
  );

export function issueIntent(
  s: Scope,
  session: string,
  q: OriginalRequest,
  groups: readonly BoundGroup[]
) {
  const request = requestTag(s, session, q);
  return `${request}.${bindingTag(s, request, groups)}`;
}

/**
 * Verifies the original request before any receipt is read. A changed key, file, predecessor, actor
 * or session is refused here whether or not a receipt exists. `binds` then checks the ordered
 * groups, either recorded in receipts or recomputed from current evidence.
 */
export function readIntent(s: Scope, session: string, q: OriginalRequest, token: string) {
  const [request = '', binding = ''] = token.split('.');
  requireFact(sameTag(request, requestTag(s, session, q)));
  return {
    token,
    binds: (groups: readonly BoundGroup[]) => sameTag(binding, bindingTag(s, request, groups)),
  };
}

const freshnessTag = (s: Scope, intent: string, expiresAt: number, shown: readonly ShownGroup[]) =>
  s.mac(
    'freshness',
    intent,
    expiresAt,
    shown.length,
    ...shown.flatMap(item => [item.digest, item.previous, item.assignmentId, item.capacity])
  );

export function issueFreshness(s: Scope, intent: string, shown: readonly ShownGroup[], at: Date) {
  const expiresAt = at.getTime() + PROOF_LIFETIME_MS;
  return { proof: `${expiresAt}.${freshnessTag(s, intent, expiresAt, shown)}`, expiresAt };
}

/** Allows a new effect. `at` is the database instant of the current principal transaction. */
export function requireFreshness(
  s: Scope,
  intent: string,
  shown: readonly ShownGroup[],
  proof: string,
  at: Date
) {
  const [expiry = '', tag = ''] = proof.split('.');
  const expiresAt = Number(expiry);
  requireFact(
    sameTag(tag, freshnessTag(s, intent, expiresAt, shown)) && at.getTime() < expiresAt,
    'stale'
  );
}

/** True when the vector names exactly the selected predecessor, or none when none was selected. */
export function selects(previous: readonly (string | null)[], predecessor: string | null) {
  const named = previous.filter(id => id !== null);
  return predecessor === null ? named.length === 0 : named.length === 1 && named[0] === predecessor;
}

function predecessors(
  portal: PortalCheck,
  groups: readonly PortalGroup[],
  grants: readonly string[]
): (string | null)[] {
  if (portal.predecessor === null) return groups.map(() => null);
  const prior = portal.population?.predecessor;
  // A missing, foreign, replaced or undecided selector reads like one that never existed.
  requireFact(prior, 'forbidden');
  const vector = groups.map(({ target }, i) =>
    target.origin === prior.origin &&
    target.source === prior.source &&
    target.sponsor === prior.sponsor &&
    target.term === prior.term &&
    target.year === prior.year &&
    grants[i] === prior.assignmentId
      ? prior.id
      : null
  );
  requireFact(selects(vector, prior.id));
  return vector;
}

/** What the current population lets the browser see and the proof bind, for groups in order. */
export function shownGroups(
  entity: string,
  portal: PortalCheck,
  groups: readonly PortalGroup[]
): ShownGroup[] {
  const { population } = portal;
  requireFact(population, 'import_unavailable');
  const grants = groups.map(({ target }) => {
    const live = population.assignments.filter(
      item =>
        item.entity === entity && item.source === target.source && item.sponsor === target.sponsor
    );
    requireFact(live.length === 1, 'forbidden');
    return live[0].id;
  });
  const previous = predecessors(portal, groups, grants);
  return groups.map(({ target, digest }, i) => ({
    digest,
    previous: previous[i],
    assignmentId: grants[i],
    capacity: population.years.find(year => year.id === target.year)?.limit ?? null,
  }));
}
