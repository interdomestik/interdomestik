import assert from 'node:assert/strict';
import test from 'node:test';
import { recordFor } from './tenant-guard-schema-test-support.mjs';
import { bundlerClosure } from './tenant-guard/bundler-closure.mjs';
import { ADMISSION_FLOOR, KERNEL_ANCHOR, LEGACY, LEGACY_PINS } from './tenant-guard/manifest.mjs';
import { sha256 } from './tenant-guard/rules-digest.mjs';
import { proveSchemaAdmission } from './tenant-guard/rules-schema-admission.mjs';
import { kernelWalk } from './tenant-guard/rules-trust.mjs';
import { gitIdentity, readSchemaTree, schemaTreeFromBlobs } from './tenant-guard/sources.mjs';
import { MIGRATION_JOURNAL, RECEIPT_SQL } from './tenant-guard/storage-receipt-prerequisite.mjs';
import { WP07_LEAD_SALE_TRANSITION } from './tenant-guard/wp07-lead-sale-transition.mjs';

const ROOT = new URL('../../', import.meta.url);
// Protected main when the link was reviewed.
const MAIN = '49fa1314b7d55b29e1db0432dfbe042d969d3289';
const SCHEMA = 'packages/database/src/schema';
const BARREL = `${SCHEMA}/index.ts`;
const LEADS = `${SCHEMA}/leads.ts`;
const SALES = `${SCHEMA}/membership-sales.ts`;
const AUTH = `${SCHEMA}/auth.ts`;

// The real kernel, resolver and bundler closures; the rehearsal of the workflow scans every file.
function focused(identity, role) {
  const tree = readSchemaTree(ROOT, identity, role);
  const files = new Set([...tree.inputs.keys(), RECEIPT_SQL, MIGRATION_JOURNAL]);
  for (const key of LEGACY.keys())
    for (const file of kernelWalk(tree.graph, key).seen) files.add(file);
  for (const [file] of bundlerClosure(tree).value.files) files.add(file);
  return schemaTreeFromBlobs(new Map([...tree.blobs].filter(([file]) => files.has(file))));
}

const anchor = focused(KERNEL_ANCHOR, 'anchor');
const floor = focused(ADMISSION_FLOOR, 'floor');
const before = focused(gitIdentity(ROOT, MAIN), 'base');
const resolverRecord = recordFor(before);

function edit(tree, changes) {
  const blobs = new Map(tree.blobs);
  const files = new Map(tree.files);
  for (const [file, text] of Object.entries(changes)) {
    blobs.set(file, text);
    files.set(file, { mode: '100644', kind: 'blob' });
  }
  return schemaTreeFromBlobs(blobs, files);
}

function insert(text, additions) {
  for (const [line, added] of additions) {
    assert.equal(text.split(line).length, 2, line);
    text = text.replace(line, () => added + line);
  }
  return text;
}

const leads = insert(before.sources.get(LEADS), [
  ['  index,\n', '  foreignKey,\n'],
  ['  uniqueIndex,\n', '  unique,\n'],
  [
    "import { branches } from './rbac';\n",
    "import { membershipSales } from './membership-sales';\n",
  ],
  ["\n    method: text('method'", "    saleId: text('sale_id'),\n"],
  [
    "    index('idx_lead_payments_lead')",
    `    unique('lead_payment_attempts_tenant_sale_uq').on(table.tenantId, table.saleId),
    foreignKey({
      name: 'lead_payment_attempts_sale_fk',
      columns: [table.tenantId, table.leadId, table.saleId],
      foreignColumns: [membershipSales.tenantId, membershipSales.leadId, membershipSales.id],
    }),
`,
  ],
]);
const sales = insert(before.sources.get(SALES), [
  [
    "    foreignKey({\n      name: 'membership_sales_channel_fk'",
    "    unique('membership_sales_tenant_lead_id_uq').on(table.tenantId, table.leadId, table.id),\n",
  ],
]);
const after = edit(before, { [LEADS]: leads, [SALES]: sales });

function prove(base, candidate, { checkout = candidate, leadSaleRecord } = {}) {
  return proveSchemaAdmission(
    { anchor, floor, base, candidate },
    LEGACY_PINS,
    checkout.graph,
    checkout.sources,
    resolverRecord,
    { leadSaleRecord }
  );
}
const refused = (result, reason) => {
  assert.equal(result.ok, false);
  assert.match(result.reason, reason);
};
const CHANGED = /^candidate: (?:changed kernel module|WP-08 schema transition does not match)/u;
const withTable = tree =>
  edit(tree, {
    [`${SCHEMA}/later-table.ts`]:
      "import { pgTable, text } from 'drizzle-orm/pg-core';\n" +
      "export const laterTable = pgTable('later_table', { id: text('id').primaryKey() }).enableRLS();\n",
    [BARREL]: `${tree.sources.get(BARREL)}export * from './later-table';\n`,
  });

test('the record holds the reviewed bytes of exactly two files', () => {
  assert.deepEqual(
    WP07_LEAD_SALE_TRANSITION.map(([file, prior, next]) => [file, prior, next]),
    [
      [LEADS, sha256(before.sources.get(LEADS)), sha256(leads)],
      [SALES, sha256(before.sources.get(SALES)), sha256(sales)],
    ]
  );
});

test('the reviewed pair passes, serves as the next base and keeps the ordinary append', () => {
  for (const [base, candidate] of [
    [before, before],
    [before, after],
    [after, after],
    [after, withTable(after)],
  ]) {
    const result = prove(base, candidate);
    assert.equal(result.ok, true, result.reason);
  }
});

test('a landed pair does not go back', () => {
  refused(prove(after, before), /went back$/u);
});

for (const [label, changes] of [
  ['one later byte in leads.ts', { [LEADS]: `${leads} ` }],
  ['one later byte in membership-sales.ts', { [SALES]: `${sales} ` }],
  ['leads.ts without its pair', { [SALES]: before.sources.get(SALES) }],
  ['membership-sales.ts without its pair', { [LEADS]: before.sources.get(LEADS) }],
  ['another schema file beside the pair', { [AUTH]: `${before.sources.get(AUTH)} ` }],
  [
    'another kernel file beside the pair',
    { 'packages/database/src/db.ts': `${before.sources.get('packages/database/src/db.ts')} ` },
  ],
]) {
  test(`refuses ${label}`, () => {
    refused(prove(before, edit(after, changes)), CHANGED);
    refused(prove(after, edit(after, changes)), CHANGED);
  });
}

test('refuses a changed digest and a changed edge of the record', () => {
  for (const index of [0, 1]) {
    const digest = structuredClone(WP07_LEAD_SALE_TRANSITION);
    digest[index][2] = sha256('another image');
    refused(prove(before, after, { leadSaleRecord: digest }), CHANGED);
    const edges = structuredClone(WP07_LEAD_SALE_TRANSITION);
    edges[index][3].pop();
    refused(prove(before, after, { leadSaleRecord: edges }), CHANGED);
  }
});

test('the scanned checkout must still be the real merge, not its projection', () => {
  refused(
    prove(before, after, { checkout: before }),
    /^candidate: checkout differs from merge blob/u
  );
});
