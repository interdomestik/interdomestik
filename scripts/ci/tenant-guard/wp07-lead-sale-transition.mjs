// The reviewed WP-07 link from a lead payment attempt to its sale (migration 0136).
import { sha256 } from './rules-digest.mjs';
import { SCHEMA_DIR } from './schema-builder-imports.mjs';
import { schemaTreeFromBlobs } from './sources.mjs';

const DRIZZLE = [
  ['drizzle-orm', [], 'drizzle-orm', false],
  ['drizzle-orm/pg-core', [], 'drizzle-orm/pg-core', false],
];
const edge = name => [`./${name}`, [`${SCHEMA_DIR}${name}.ts`], null, false];

/** Each retained file: path, sha256 before, sha256 after, and its resolved edges after. */
export const WP07_LEAD_SALE_TRANSITION = [
  [
    `${SCHEMA_DIR}leads.ts`,
    '5a480416e522ef68fba2cf2bb3afecf64e0fd1fe2156ee5e5d8b3cfa00847a44',
    '899a8533ca19cfbaa40a2bc6267b060da3130bc79a3a7c625ffbaeeaf720d6d5',
    [...DRIZZLE, edge('auth'), edge('membership-sales'), edge('rbac'), edge('tenants')],
  ],
  [
    `${SCHEMA_DIR}membership-sales.ts`,
    '6176836ed66965b67aee494a1ae711052e8e27da9b71a89d789a3761c5e0dbad',
    '727e12a34a046bb696cbbdde8290a969f6f8457f9a3776bfda60e701d10a1f31',
    [
      ...DRIZZLE,
      edge('auth'),
      edge('exchange-rates'),
      edge('leads'),
      edge('rbac'),
      edge('sponsors'),
      edge('tenants'),
    ],
  ],
];

const same = (left, right) => JSON.stringify(left) === JSON.stringify(right);

function matches(tree, record, side) {
  const resolutions = tree.walks.values().next().value.resolutions;
  return record.every(
    ([file, before, after, edges]) =>
      tree.sources.has(file) &&
      sha256(tree.sources.get(file)) === [before, after][side] &&
      (side === 0 || same(resolutions.get(file), edges))
  );
}

/**
 * Project the exact reviewed pair back to its anchor bytes, so every ordinary schema rule still
 * judges the rest of the kernel. Any other image is returned as it is, and the retained-kernel
 * rule refuses it. A landed pair may not go back.
 */
export function projectLeadSale(anchor, base, candidate, record = WP07_LEAD_SALE_TRANSITION) {
  if (!matches(anchor, record, 0)) return { base, candidate };
  const landed = matches(base, record, 1);
  if (landed && matches(candidate, record, 0))
    return { reason: 'candidate: reviewed lead sale schema went back' };
  const project = tree => {
    const blobs = new Map(tree.blobs);
    for (const [file] of record) blobs.set(file, anchor.sources.get(file));
    return schemaTreeFromBlobs(blobs, tree.files);
  };
  return {
    base: landed ? project(base) : base,
    candidate: matches(candidate, record, 1) ? project(candidate) : candidate,
  };
}
