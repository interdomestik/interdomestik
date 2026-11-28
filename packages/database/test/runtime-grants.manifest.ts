import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { inspectReleaseRuntimeAcl } from '../src/release-runtime-acl';

const inventory = readFileSync(new URL('../runtime-grants.md', import.meta.url), 'utf8');
const [relations, sensitive, routines] = inventory.split(/^## .*$/mu);

export const privileges = ['SELECT', 'INSERT', 'UPDATE', 'DELETE'] as const;
export type RuntimePrivilege = (typeof privileges)[number];
type Grant = '*' | string[];

function tableRows(text: string) {
  return text
    .split('\n')
    .filter(line => line.startsWith('| `'))
    .map(line =>
      line
        .split('|')
        .slice(1, -1)
        .map(cell => cell.trim())
    );
}

export const runtimeGrantRelations = new Map(
  tableRows(relations).map(([relation, ...cells]) => [
    relation.slice(1, -1),
    Object.fromEntries(
      privileges.flatMap((privilege, i): [RuntimePrivilege, Grant][] => {
        const scope = cells[i];
        if (scope === '—') return [];
        return [
          [
            privilege,
            scope === '*'
              ? '*'
              : scope
                  .slice(1, -1)
                  .split(', ')
                  .map(column => column.replaceAll('"', '')),
          ],
        ];
      })
    ),
  ])
);
export const sensitiveRuntimeRelations = tableRows(sensitive).map(([relation]) =>
  relation.slice(1, -1)
);
export const runtimeGrantRoutines = tableRows(routines).map(
  ([signature]) => `public.${signature.slice(1, -1)}`
);

type RuntimeAcl = Awaited<ReturnType<typeof inspectReleaseRuntimeAcl>>;
export function assertRuntimeRelationAcl(
  relation: Pick<RuntimeAcl['relations'][number], 'relation' | 'effectiveTable' | 'columns'>
) {
  const expected = runtimeGrantRelations.get(relation.relation) ?? {};
  assert.deepEqual(
    [...relation.effectiveTable].sort(),
    Object.keys(expected)
      .filter(privilege => expected[privilege] === '*')
      .sort(),
    relation.relation
  );
  for (const column of relation.columns) {
    assert.deepEqual(
      [...column.effective].sort(),
      Object.keys(expected)
        .filter(privilege => {
          const grant = expected[privilege];
          return privilege !== 'DELETE' && (grant === '*' || grant.includes(column.name));
        })
        .sort(),
      `${relation.relation}.${column.name}`
    );
  }
}

export function assertRuntimeAcl(acl: RuntimeAcl, role: string, extraRelations: string[] = []) {
  assert.deepEqual(
    acl.relations.map(row => row.relation).sort(),
    [...runtimeGrantRelations.keys(), ...extraRelations].sort()
  );
  acl.relations.forEach(assertRuntimeRelationAcl);
  assert.deepEqual(
    acl.routines
      .filter(routine => routine.effectiveExecute)
      .map(routine => routine.routine)
      .sort(),
    [...runtimeGrantRoutines].sort()
  );
  assert.equal(acl.routines.length, runtimeGrantRoutines.length + 8);
  for (const routine of acl.routines) {
    if (routine.effectiveExecute) assert.equal(routine.prosecdef, false, routine.routine);
    assert.equal(routine.effectiveGrantOption, false, routine.routine);
    assert.deepEqual(
      routine.acl.filter(grant => grant.grantee === role),
      routine.effectiveExecute
        ? [{ grantee: role, grantor: routine.owner, privilege: 'EXECUTE', grantable: false }]
        : [],
      routine.routine
    );
  }
}
