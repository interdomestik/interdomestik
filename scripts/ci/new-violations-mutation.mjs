// The server mutation part of new-violations-check.mjs: CHK-04 (every server mutation on the wrapper)
// and CHK-05 (no request data spread into a write). Three scans of the trusted scanner are compared:
// `before` is the base judged by itself, `after` the head judged by itself, `change` the head judged
// against the base, which alone sees a changed baseline.
//
// CHK-04 accepts a machine route that stands on the public-entry registry, and the head brings its own
// registry. So the registry is compared too: a head that registers a route, changes what an entry
// claims, or drops an entry while its route stays is refused, without any exception. How a new machine
// route gets in is not decided here (RULES.md, R-05 and R-37). A registered route or its denied test
// may change as long as CHK-26 still proves the guard, the refusal and its test.
//
// Printed but not refused: a changed implementation behind a listed action or a registered route. It
// adds no entry point; review has to read it.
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

function judgeCheck(id, { before, after, change }) {
  const tamper = beyond(change[id].tamper, before[id].tamper);
  return {
    id,
    introduced: beyond(after[id].found, before[id].found),
    stale: beyond(change[id].fixed, before[id].fixed),
    tamper: tamper.filter(item => !REBOUND.test(item)),
    changed: [
      ...tamper.filter(item => REBOUND.test(item)).map(item => item.replace(REBOUND, '')),
      // Judged against the base's registry only: a registered route whose code or test changed.
      ...beyond(change[id].found, after[id].found),
    ],
  };
}

export function judgeMutations(scans, registries) {
  const [mutations, writes] = MUTATION_CHECKS.map(id => judgeCheck(id, scans));
  mutations.introduced.push(
    ...registryProblems(registries.base, registries.head),
    ...beyond(routeFindings(scans.after), routeFindings(scans.before))
  );
  return [mutations, writes];
}
