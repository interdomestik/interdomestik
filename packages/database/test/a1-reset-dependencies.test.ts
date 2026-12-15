import assert from 'node:assert/strict';
import test from 'node:test';
import {
  classifyResetDependencies,
  type Address,
  type CatalogEdge,
  type CatalogObject,
} from '../src/staging-pg17-reset/dependency-plan';
import type { Root } from '../src/staging-pg17-reset/inventory';

const root = (oid: string, kind: Root['kind'], name: string, classid = '1259'): Root => ({
  classid,
  oid,
  kind,
  name,
  schema: 'public',
  args: '',
  identity: '',
  owner: 'postgres',
});
const node = (classid: string, oid: string, parent: Address | null = null): CatalogObject => ({
  classid,
  oid,
  schema: 'public',
  ledgerMember: false,
  parent,
  implicit: parent !== null,
  detach: null,
});
const edge = (
  dependent: Address,
  referenced: Address,
  kind: CatalogEdge['kind'],
  refobjsubid = 0
): CatalogEdge => ({
  dependent: { classid: dependent.classid, oid: dependent.oid, subid: 0 },
  referenced: { classid: referenced.classid, oid: referenced.oid, subid: refobjsubid },
  kind,
});

const table = root('100', 'r', 'tenants');
const view = root('101', 'v', 'tenant_entity_boundaries');
const rewrite = node('2618', '102', view);
const routine = root('103', 'f', 'claim_document_provenance_ok', '1255');
const preserved = { classid: '1259', oid: '200' };
const policy = node('3256', '201', preserved);
const foreignKey = node('2606', '202', preserved);
const refusal = { message: 'A1_RESET_DEPENDENCY_REFUSED' };

test('orders a reviewed view and SQL routine before the table columns they reference', () => {
  const steps = classifyResetDependencies(
    [table, view, routine],
    [
      node(table.classid, table.oid),
      node(view.classid, view.oid),
      rewrite,
      node(routine.classid, routine.oid),
    ],
    [edge(rewrite, view, 'i'), edge(rewrite, table, 'n', 1), edge(routine, table, 'n', 2)]
  );
  assert.deepEqual(steps, [{ roots: [view] }, { roots: [routine] }, { roots: [table] }]);
});

test('refuses a policy whose expression reaches a reset table from a preserved relation', () => {
  assert.throws(
    () =>
      classifyResetDependencies(
        [table],
        [node(table.classid, table.oid), policy],
        [edge(policy, preserved, 'a'), edge(policy, table, 'n', 2)]
      ),
    refusal
  );
});

test('refuses a foreign key attached to a preserved table', () => {
  const targetIndex = { ...node('1259', '104'), implicit: true };
  assert.throws(
    () =>
      classifyResetDependencies(
        [table],
        [node(table.classid, table.oid), targetIndex, foreignKey],
        [
          edge(targetIndex, table, 'a', 1),
          edge(foreignKey, targetIndex, 'n'),
          edge(foreignKey, preserved, 'a', 1),
        ]
      ),
    refusal
  );
});

test('refuses a rewrite that belongs to an unreviewed view', () => {
  assert.throws(
    () =>
      classifyResetDependencies(
        [table],
        [node(table.classid, table.oid), rewrite],
        [edge(rewrite, view, 'i'), edge(rewrite, table, 'n', 1)]
      ),
    refusal
  );
});

test('refuses publication membership even when PostgreSQL would remove it automatically', () => {
  const membership = node('6106', '203');
  assert.throws(
    () =>
      classifyResetDependencies(
        [table],
        [node(table.classid, table.oid), membership],
        [edge(membership, table, 'a')]
      ),
    refusal
  );
});

test('refuses automatic or internal dependents in protected namespaces', () => {
  const counter = root('105', 'r', 'claim_counters');
  const statistics = { ...node('3381', '204', counter), schema: 'storage' };
  const rowType = { ...node('1247', '205'), schema: 'storage', implicit: true };
  for (const [dependent, kind] of [
    [statistics, 'a'],
    [rowType, 'i'],
  ] as const) {
    assert.throws(
      () =>
        classifyResetDependencies(
          [counter],
          [node(counter.classid, counter.oid), dependent],
          [edge(dependent, counter, kind, kind === 'a' ? 2 : 0)]
        ),
      refusal
    );
  }
});

test('admits the Drizzle ID sequence and refuses an extra sequence owned by the ledger', () => {
  const namespace = { ...root('300', 'n', 'drizzle', '2615'), schema: 'drizzle' } as const;
  const ledger = { ...root('301', 'r', '__drizzle_migrations'), schema: 'drizzle' } as const;
  const resident = (address: Address) => ({
    ...node(address.classid, address.oid),
    schema: 'drizzle',
    ledgerMember: true,
  });
  const sequence = { ...resident({ classid: '1259', oid: '302' }), implicit: true };
  const extra = { ...sequence, oid: '303', ledgerMember: false };
  const roots = [namespace, ledger];
  const objects = [resident(namespace), resident(ledger), sequence];
  const edges = [
    edge(ledger, namespace, 'n'),
    edge(sequence, namespace, 'n'),
    edge(sequence, ledger, 'a', 1),
  ];

  assert.deepEqual(classifyResetDependencies(roots, objects, edges), [
    { roots: [ledger] },
    { roots: [namespace] },
  ]);
  assert.throws(
    () =>
      classifyResetDependencies(
        roots,
        [...objects, extra],
        [...edges, edge(extra, namespace, 'n'), edge(extra, ledger, 'a', 3)]
      ),
    refusal
  );
});

test('orders a reviewed table default before the sequence it references', () => {
  const sequence = root('105', 'S', 'test_sequence');
  const defaultExpression = node('2604', '106', table);
  const steps = classifyResetDependencies(
    [sequence, table],
    [node(sequence.classid, sequence.oid), node(table.classid, table.oid), defaultExpression],
    [edge(defaultExpression, table, 'a', 2), edge(defaultExpression, sequence, 'n')]
  );
  assert.deepEqual(steps, [{ roots: [table] }, { roots: [sequence] }]);
});

test('detaches a reviewed policy before dropping its routine and table', () => {
  const managedPolicy = {
    ...policy,
    parent: table,
    detach: 'DROP POLICY p ON public.tenants RESTRICT',
  };
  const steps = classifyResetDependencies(
    [table, routine],
    [node(table.classid, table.oid), node(routine.classid, routine.oid), managedPolicy],
    [
      edge(managedPolicy, table, 'a'),
      edge(managedPolicy, routine, 'n'),
      edge(routine, table, 'n', 1),
    ]
  );
  assert.deepEqual(steps, [
    { detach: managedPolicy.detach },
    { roots: [routine] },
    { roots: [table] },
  ]);
});
