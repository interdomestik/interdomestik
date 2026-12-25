// The server mutation part of new-violations-check.mjs: CHK-04 (every server mutation on the wrapper)
// and CHK-05 (no request data spread into a write). Three scans of the trusted scanner are compared:
// `before` is the base judged by itself, `after` the head judged by itself, `change` the head judged
// against the base, which alone sees a changed baseline.
//
// CHK-04 accepts a machine route that stands on the public-entry registry, and the head brings its own
// registry. So the registry is compared too: a head that registers a route, changes what an entry
// claims, or drops an entry while its route stays is refused, without any exception. How a new machine
// route gets in is not decided here (RULES.md, R-05 and R-37). A registered route or its denied test
// may change only while CHK-26 proves the whole route: the pinned authenticator runs before the named
// effect, a refusal stands between them, and the denied test, with the real authenticator, asserts it.
//
// What this does not prove. It stops honest mistakes and cheap ways around the wrapper, not a hostile
// author. Printed as a notice and left to review: a changed implementation behind an old finding or a
// registered route. Review reads there the authenticator's own code, the effect that an entry names
// (is it the first and only one?), other branches of the method, what the denied test replaces below the
// authenticator, and the name under which a barrel hands the authenticator on.
import { ONLY_REFUSES } from './server-mutation/chk04.mjs';

export const MUTATION_CHECKS = Object.freeze(['CHK-04', 'CHK-05']);
export const REGISTRY = 'apps/web/src/lib/public-entry-points.json';
const REBOUND = /^CHK-0[45]#(?:inventory|parent)-rebound:/u;

// Multiset difference: what `left` has beyond `right`.
export function beyond(left, right) {
  const counts = new Map();
  for (const item of right) counts.set(item, (counts.get(item) ?? 0) + 1);
  return left.filter(item => {
    const n = counts.get(item) ?? 0;
    if (n > 0) counts.set(item, n - 1);
    return n === 0;
  });
}

const keyOf = entry => `${entry.module}#${entry.method}`;
// What an entry claims. The place of its denied test may move: CHK-26 proves the test where it is.
const claimOf = ({ deniedTest: _deniedTest, ...claim }) =>
  JSON.stringify(Object.entries(claim).sort(([a], [b]) => (a < b ? -1 : 1)));

// `base` and `head` are { routes, exists }: the registered routes and whether a file is there.
export function registryProblems(base, head) {
  const added = beyond(head.routes.map(claimOf), base.routes.map(claimOf));
  const removed = beyond(base.routes.map(claimOf), head.routes.map(claimOf));
  const entries = texts => texts.map(text => Object.fromEntries(JSON.parse(text)));
  const known = new Set(base.routes.map(keyOf));
  const named = new Set(entries(added).map(keyOf));
  return [
    ...entries(added).map(
      entry =>
        `machine route ${known.has(keyOf(entry)) ? 'changes its registry entry' : 'registers itself'}: ${keyOf(entry)}`
    ),
    ...entries(removed)
      .filter(entry => !named.has(keyOf(entry)) && head.exists(entry.module))
      .map(entry => `machine route leaves the registry but stays: ${keyOf(entry)}`),
  ];
}

export function registryOf(text) {
  const entries = JSON.parse(text)?.entries;
  if (!Array.isArray(entries)) throw new TypeError('the public-entry registry has no entries');
  return entries.filter(entry => entry.kind === 'route');
}

const routeFindings = checks => checks['CHK-26'].found.filter(id => id.includes('#route:'));

// The finding with its problem class, so that an old finding cannot turn into another problem. Names and
// quoted source inside the message do not count.
const classOf = message =>
  String(message)
    .replace(/expression [^]*? has no provenance/gu, 'expression')
    .replace(/call [^]*? is not a parse/gu, 'call')
    .replace(/\b(parameter|unbound) \w+/gu, '$1');
const problemsOf = check => check.findings.map(({ id, message }) => `${id} (${classOf(message)})`);
const bindingsOf = check => check.findings.map(({ id, binding }) => JSON.stringify([id, binding]));

function judgeCheck(id, { before, after, change }) {
  const isOld = item => before[id].found.includes(item);
  // An old route method that now only refuses is a repair on the way, not another problem.
  const closed = after[id].findings
    .filter(finding => finding.message === ONLY_REFUSES && isOld(finding.id))
    .map(finding => `${finding.id} (${ONLY_REFUSES})`);
  const introduced = beyond(problemsOf(after[id]), [...problemsOf(before[id]), ...closed]);
  return {
    id,
    introduced,
    stale: beyond(change[id].fixed, before[id].fixed),
    tamper: beyond(change[id].tamper, before[id].tamper).filter(item => !REBOUND.test(item)),
    changed: beyond(bindingsOf(after[id]), bindingsOf(before[id]))
      .map(text => JSON.parse(text)[0])
      .filter(isOld),
  };
}

export function judgeMutations(scans, registries) {
  const [mutations, writes] = MUTATION_CHECKS.map(id => judgeCheck(id, scans));
  const open = routeFindings(scans.after);
  // Against the base's registry, a registered route whose code or denied test changed is a finding.
  const routes = beyond(scans.change['CHK-04'].found, scans.after['CHK-04'].found);
  mutations.changed.push(...routes);
  mutations.introduced.push(
    ...registryProblems(registries.base, registries.head),
    ...beyond(open, routeFindings(scans.before)),
    ...routes
      .filter(route => open.some(id => id.includes(`@${route}#route:`)))
      .map(route => `registered route changed while its guard is not proven: ${route}`)
  );
  return [mutations, writes];
}
