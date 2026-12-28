import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type postgres from 'postgres';
import type { inspectReleaseRuntimeAcl } from '../src/release-runtime-acl';
import { runSequentially } from './in-order';
import { tables as dormantWp09Tables } from './wp09-import-records.fixture';

const inventory = readFileSync(new URL('../runtime-grants.md', import.meta.url), 'utf8');
const [relations, sensitive, routines] = inventory.split(/^## .*$/mu);
const [, contactRequestsAndLater] = inventory.split(/^## 0121 office-to-agent contact requests$/mu);
const [contactRequests] = contactRequestsAndLater.split(/^## .*$/mu);
const [, renewalNoticesAndLater] = inventory.split(/^## 0124 membership renewal notices$/mu);
const [renewalNotices] = renewalNoticesAndLater.split(/^## .*$/mu);
const [, paymentFactsAndLater] = inventory.split(/^## 0125 office payment facts$/mu);
const [paymentFacts] = paymentFactsAndLater.split(/^## .*$/mu);

const [, importsAndLater] = inventory.split(/^## 0127 prior-paid import decisions$/mu);
const [imports] = importsAndLater.split(/^## .*$/mu);
const [, recipientProof, recipientRoutines] = inventory.split(/^## 0132 recipient proof .*$/mu);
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

function relationGrants(section: string) {
  return tableRows(section).map(
    ([relation, ...cells]) =>
      [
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
      ] as const
  );
}

const admittedImports = new Map(relationGrants(imports));

export const dormantMembershipRelations = [
  ...dormantWp09Tables.filter(table => !admittedImports.has(table)),
  'membership_periods',
  'membership_cash_deposits',
  'membership_cash_deposit_verifications',
  'membership_cash_close_variances',
];

export const runtimeGrantRelations = new Map(relationGrants(relations));

// The 0116/0117 immutable migrations predate the explicitly approved vehicle writer.
export const runtimeGrantRelationsAt0116 = new Map(runtimeGrantRelations);
runtimeGrantRelationsAt0116.set('claim_transition_evidence', { SELECT: '*', UPDATE: ['id'] });

export const fenceRelation = 'member_sign_in_fences';
export const recipientProofRelations = new Map(relationGrants(recipientProof));
export const currentRuntimeGrantRelations = new Map([
  ...runtimeGrantRelations,
  ...relationGrants(contactRequests),
  ...relationGrants(renewalNotices),
  ...relationGrants(paymentFacts),
  ...admittedImports,
  ...recipientProofRelations,
  [fenceRelation, {}],
  ['pilot_role_binding', {}],
  ['pilot_role_delegations', {}],
  ['pilot_role_receipts', {}],
  ['pilot_role_roster_approvals', {}],
  // 0129 private office registration relations: owner-only, no runtime grant.
  ['office_identity_approvals', {}],
  ['office_operator_role_versions', {}],
  ['office_registration_receipts', {}],
  ['office_registration_scopes', {}],
  ['office_registrations', {}],
  ['privacy_map', {}],
  ['privacy_map_links', {}],
  ['privacy_request_cases', {}],
  ['privacy_requests', {}],
  ['privacy_scope_rows', {}],
]);

export const sensitiveRuntimeRelations = tableRows(sensitive).map(([relation]) =>
  relation.slice(1, -1)
);
export const runtimeGrantRoutines = tableRows(routines).map(
  ([signature]) => `public.${signature.slice(1, -1)}`
);
export const recipientProofRoutineAccess = new Map(
  tableRows(recipientRoutines).map(([signature, execute]) => [
    `public.${signature.slice(1, -1)}`,
    execute,
  ])
);
export const lockGuardRoutines = [
  'public.exchange_rate_reject_mutation_fn()',
  'public.sponsor_reject_update_fn()',
];
export const fenceRoutines = [
  'public.member_sign_in_closed(text)',
  'public.member_sign_in_guard()',
];
export const vehicleGuardRoutines = ['public.vehicle_transition_evidence_runtime_guard_fn()'];

export async function assertFenceOwner(owner: postgres.Sql) {
  const [posture] = await owner`
    select row_security_active(oid) as active, relforcerowsecurity as forced,
      relowner = current_user::regrole as owned, public.member_sign_in_closed(null) as denied,
      public.member_sign_in_closed('absent') as closed
    from pg_class where oid = 'public.member_sign_in_fences'::regclass`;
  assert.deepEqual(
    { ...posture },
    { active: true, forced: true, owned: true, denied: true, closed: false }
  );
  await runSequentially(fenceRoutines, async routine => {
    const [access] = await owner`
      select proowner = current_user::regrole as owned, prosecdef as definer,
        has_function_privilege('public', oid, 'EXECUTE') as exposed
      from pg_proc where oid = ${routine}::regprocedure`;
    assert.deepEqual({ ...access }, { owned: true, definer: true, exposed: false }, routine);
  });

  await assert.rejects(
    owner.begin(async tx => {
      await tx`drop policy member_sign_in_owner_read on public.member_sign_in_fences`;
      await tx`select public.member_sign_in_closed('absent')`;
    }),
    { code: '42501', message: 'Member sign-in fence visibility rejected' }
  );
}

export function compareCodeUnits(a: string, b: string) {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

type InspectedRuntimeAcl = Awaited<ReturnType<typeof inspectReleaseRuntimeAcl>>;
export type RuntimeAcl = {
  relations: readonly InspectedRuntimeAcl['relations'][number][];
  routines: readonly InspectedRuntimeAcl['routines'][number][];
};
export function assertRuntimeRelationAcl(
  relation: Pick<RuntimeAcl['relations'][number], 'relation' | 'effectiveTable' | 'columns'>,
  expectedRelations = runtimeGrantRelations
) {
  const expected = expectedRelations.get(relation.relation) ?? {};
  assert.deepEqual(
    [...relation.effectiveTable].sort(compareCodeUnits),
    Object.keys(expected)
      .filter(privilege => expected[privilege] === '*')
      .sort(compareCodeUnits),
    relation.relation
  );
  for (const column of relation.columns) {
    assert.deepEqual(
      [...column.effective].sort(compareCodeUnits),
      Object.keys(expected)
        .filter(privilege => {
          const grant = expected[privilege];
          return privilege !== 'DELETE' && (grant === '*' || grant.includes(column.name));
        })
        .sort(compareCodeUnits),
      `${relation.relation}.${column.name}`
    );
  }
}

export function assertCurrentRuntimeAcl(acl: RuntimeAcl, role: string, extraRelations: string[]) {
  assertRuntimeAcl(
    acl,
    role,
    extraRelations,
    currentRuntimeGrantRelations,
    recipientProofRoutineAccess
  );
  for (const relation of acl.relations) {
    if (recipientProofRelations.has(relation.relation))
      assert.equal(relation.forcedRls, true, relation.relation);
  }
}

export function assertRuntimeAcl(
  acl: RuntimeAcl,
  role: string,
  extraRelations: string[] = [],
  expectedRelations = runtimeGrantRelations,
  recipientRoutineAccess = new Map<string, string>()
) {
  assert.deepEqual(
    acl.relations.map(row => row.relation).sort(compareCodeUnits),
    [...expectedRelations.keys(), ...extraRelations].sort(compareCodeUnits)
  );
  acl.relations.forEach(relation => assertRuntimeRelationAcl(relation, expectedRelations));
  const fence = acl.routines.filter(({ routine }) => fenceRoutines.includes(routine));
  assert.deepEqual(
    fence.map(row => row.routine).sort(compareCodeUnits),
    expectedRelations.has(fenceRelation) ? fenceRoutines : []
  );
  for (const row of fence) {
    assert.equal(row.owner, acl.relations.find(r => r.relation === 'branches')?.owner);
    assert.equal(row.prosecdef, true);
    assert.match(row.definitionSha256 ?? '', /^[a-f0-9]{64}$/u);
    assert.equal(row.effectiveExecute, false);
    assert.deepEqual(
      row.acl.filter(a => a.grantee !== row.owner),
      []
    );
  }
  const guards = [...lockGuardRoutines, ...vehicleGuardRoutines];
  const expectedGuards = expectedRelations.get('claim_transition_evidence')?.INSERT
    ? guards
    : lockGuardRoutines;
  const attestedGuards = acl.routines.filter(({ routine }) => guards.includes(routine));
  assert.deepEqual(
    attestedGuards.map(({ routine }) => routine).sort(compareCodeUnits),
    expectedGuards
  );
  const migrationOwner = acl.relations.find(({ relation }) => relation === 'branches')?.owner;
  for (const guard of attestedGuards) {
    assert.match(guard.definitionSha256 ?? '', /^[a-f0-9]{64}$/u);
    assert.equal(guard.owner, migrationOwner);
    assert.equal(guard.prosecdef, false);
  }
  const recipientRoutines = acl.routines.filter(({ routine }) =>
    recipientRoutineAccess.has(routine)
  );
  assert.deepEqual(
    recipientRoutines.map(({ routine }) => routine).sort(compareCodeUnits),
    [...recipientRoutineAccess.keys()].sort(compareCodeUnits)
  );
  const grantedRoutines = [...runtimeGrantRoutines];
  for (const routine of recipientRoutines) {
    assert.equal(routine.owner, migrationOwner, routine.routine);
    const granted = recipientRoutineAccess.get(routine.routine) === 'Yes';
    if (granted) {
      grantedRoutines.push(routine.routine);
      assert.equal(
        routine.acl.some(entry => entry.grantee === 'PUBLIC'),
        false,
        routine.routine
      );
    } else {
      assert.deepEqual(
        routine.acl.filter(entry => entry.grantee !== routine.owner),
        [],
        routine.routine
      );
      assert.match(routine.definitionSha256 ?? '', /^[a-f0-9]{64}$/u, routine.routine);
    }
  }
  const executionRoutines = acl.routines.filter(
    ({ routine }) => !guards.includes(routine) && !fenceRoutines.includes(routine)
  );
  grantedRoutines.sort(compareCodeUnits);
  assert.deepEqual(
    executionRoutines
      .filter(routine => routine.effectiveExecute)
      .map(routine => routine.routine)
      .sort(compareCodeUnits),
    grantedRoutines
  );
  assert.equal(
    executionRoutines.length,
    runtimeGrantRoutines.length + recipientRoutines.length + 8
  );
  for (const routine of acl.routines) {
    if (routine.effectiveExecute) assert.equal(routine.prosecdef, false, routine.routine);
    assert.equal(routine.effectiveGrantOption, false, routine.routine);
    assert.deepEqual(
      routine.acl.filter(grant => grant.grantee === role),
      grantedRoutines.includes(routine.routine)
        ? [{ grantee: role, grantor: routine.owner, privilege: 'EXECUTE', grantable: false }]
        : [],
      routine.routine
    );
  }
}
