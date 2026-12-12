import { childProof } from '../../../scripts/ci/pool-proof/supervisor.mjs';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import type postgres from 'postgres';
import { assertDisposableUrl } from '../src/disposable-client';
import {
  documentInput,
  homeActor,
  homeTenant,
  insertClaim,
  insertDocument,
  seedActors,
} from './claim-correspondence.fixture';
import { runtime } from './runtime-grants-fixture';
import { runSequentially } from './in-order';

export type CommandCase = { claimId: string; documentId: string };
export type CommandCases = Record<
  | 'accepted'
  | 'revoked'
  | 'auditRecord'
  | 'auditRevoke'
  | 'scoped'
  | 'noncanonical'
  | 'changed'
  | 'restored'
  | 'padded'
  | 'unicodePadded'
  | 'raceFirst'
  | 'raceSecond',
  CommandCase
>;
export type ChangedPhase = 'record' | 'verify';
export type RacePhase = 'race-first' | 'race-second';
export type ChildPhase = ChangedPhase | RacePhase | 'legacy';
export type CommandReceipt = {
  role: string;
  passed: string[];
  evidence: Record<'accepted' | 'revoked' | 'auditRevoke' | 'padded', [string, string]> & {
    scoped: string;
  };
};

export const scopedAssignee = 'vehicle-command-assignee';
export const scopedNonAssignee = 'vehicle-command-non-assignee';
export const scopedBranch = 'vehicle-command-branch';

// A vehicle case in evaluation with the accepted escalation agreement negotiation needs.
export async function makeVehicleCase(
  admin: postgres.Sql,
  canonical = true,
  category = 'vehicle'
): Promise<CommandCase> {
  const claim = await insertClaim(admin, { category });
  await admin`update claim set case_lifecycle_state = 'evaluation' where id = ${claim.id}`;
  const input = documentInput(claim);
  if (!canonical) input.file_path = `legacy/${input.id}.pdf`;
  const document = await insertDocument(admin, input);
  const [provenance] = await admin`select public.claim_document_provenance_ok(
    tenant_id, claim_id, id) as valid from claim_documents where id = ${document.id}`;
  assert.equal(provenance.valid, canonical, 'fixture document provenance matches its case');
  await admin`insert into claim_escalation_agreements (
    id, tenant_id, claim_id, accepted_by_id, accepted_at, signed_at,
    decision_type, decision_next_status, payment_authorization_state,
    legal_action_cap_percentage, fee_percentage, minimum_fee, terms_version
  ) values (${randomUUID()}, ${homeTenant}, ${claim.id}, ${homeActor}, now(), now(),
    'accepted', 'negotiation', 'authorized', 25, 15, '10.00', 'fixture-v1')`;
  return { claimId: claim.id, documentId: document.id };
}

// Rows that the pre-0122 schema allowed: a reviewed valuation and a signed consent that name no
// document, and a pair that names a document but carries no recorded digest. Written by the owner
// before the vehicle writer exists, as an earlier build or a manual correction could have.
export async function seedLegacyVehicleCases(admin: postgres.Sql) {
  await seedActors(admin);
  const documentless = await makeVehicleCase(admin);
  const mismatched = await makeVehicleCase(admin);
  await runSequentially(
    [
      [documentless, null],
      [mismatched, mismatched.documentId],
    ] as const,
    async ([fixture, documentId]) => {
      await runSequentially(
        [
          ['vehicle_valuation_delta', 'reviewed'],
          ['service_consent', 'signed'],
        ],
        async ([type, status]) => {
          await admin`insert into claim_transition_evidence
        (id, tenant_id, claim_id, evidence_type, evidence_status, recorded_by_id, source_document_id)
        values (${randomUUID()}, ${homeTenant}, ${fixture.claimId}, ${type}, ${status}, ${homeActor},
          ${documentId})`;
        }
      );
    }
  );
  return { documentless, mismatched };
}

export async function seedVehicleCommandCases(admin: postgres.Sql): Promise<CommandCases> {
  await seedActors(admin);
  const make = (canonical = true, category = 'vehicle') =>
    makeVehicleCase(admin, canonical, category);
  const cases = {
    accepted: await make(),
    revoked: await make(),
    auditRecord: await make(),
    auditRevoke: await make(),
    scoped: await seedScopedCase(admin),
    noncanonical: await make(false),
    changed: await make(),
    restored: await make(),
    // Intake and the evaluator trim and lowercase the category; the SQL writer must agree.
    padded: await make(true, 'Vehicle '),
    // Intake trims the JavaScript whitespace set: no-break space and vertical tab included.
    unicodePadded: await make(true, '\u00A0Vehicle\u000B'),
    raceFirst: await make(),
    raceSecond: await make(),
  };
  // Isolated scratch-only fault: real audit INSERT is rejected after evidence persistence.
  // This constraint grants nothing and is never installed outside this disposable database.
  await admin.unsafe(`alter table public.audit_log add constraint vehicle_command_audit_fault
    check (not (
      (entity_id = '${cases.auditRecord.claimId}' and action = 'claim.vehicle_transition_evidence_recorded')
      or (entity_id = '${cases.auditRevoke.claimId}' and action = 'claim.vehicle_transition_evidence_revoked')
    )) not valid`);
  return cases;
}

async function seedScopedCase(admin: postgres.Sql): Promise<CommandCase> {
  await admin`insert into branches (id, tenant_id, name, slug)
    values (${scopedBranch}, ${homeTenant}, 'Synthetic scope branch', ${scopedBranch})`;
  await runSequentially([scopedAssignee, scopedNonAssignee], async id => {
    await admin`insert into "user" (id, tenant_id, name, email, "emailVerified", role, branch_id, "createdAt", "updatedAt")
      values (${id}, ${homeTenant}, 'Synthetic scope staff', ${`${id}@example.invalid`}, true, 'staff',
        ${scopedBranch}, now(), now())`;
  });
  const claim = await insertClaim(admin, { branch: scopedBranch });
  await admin`update claim set "staffId" = ${scopedAssignee} where id = ${claim.id}`;
  const document = await insertDocument(admin, documentInput(claim));
  return { claimId: claim.id, documentId: document.id };
}

type Shown = { name: string; version: string } | undefined;
export type PhaseReceipt = {
  phase: ChangedPhase;
  evidence: string[];
  shown: { changed: Shown; restored: Shown };
};

export function vehicleChildEnv(runtimeUrl: string, cases: unknown, phase?: ChildPhase) {
  assertDisposableUrl(runtimeUrl);
  return {
    PATH: process.env.PATH,
    NODE_ENV: 'test' as const,
    REQUIRE_RLS_INTEGRATION: '1',
    DB_RLS_ROLE: runtime,
    DB_MAX_CONNECTIONS: '1',
    SEED_TARGET_CONFIRM: process.env.SEED_TARGET_CONFIRM,
    DATABASE_URL: runtimeUrl,
    DATABASE_URL_RLS: runtimeUrl,
    OFFICE_VEHICLE_COMMAND_PROOF: JSON.stringify(cases),
    ...(phase ? { OFFICE_VEHICLE_PHASE: phase } : {}),
  };
}

export const vehicleChildModule = () =>
  fileURLToPath(new URL('./vehicle-transition-evidence-command.test-support.ts', import.meta.url));
export const vehicleChildCwd = () => fileURLToPath(new URL('..', import.meta.url));

export async function runVehicleCommandChild<T = CommandReceipt>(
  runtimeUrl: string,
  cases: unknown,
  phase?: ChildPhase
) {
  const proof = childProof(
    vehicleChildModule(),
    phase ?? 'command',
    vehicleChildEnv(runtimeUrl, cases, phase)
  );
  let pid: number | undefined;
  const result = await new Promise<{ code: number | string; stdout: string; stderr: string }>(
    resolve => {
      const child = execFile(
        process.execPath,
        [...proof.args, '--import', 'tsx', vehicleChildModule()],
        {
          cwd: vehicleChildCwd(),
          timeout: 60_000,
          maxBuffer: 256 * 1024,
          env: proof.env,
        },
        (error, stdout, stderr) => resolve({ code: error?.code ?? 0, stdout, stderr })
      );
      pid = child.pid;
    }
  );
  if (result.code !== 0) {
    const refusal =
      /pool-proof: (?:missing proof envelope|aliased pools|queryClient(?:Admin|Rls) observed max [0-9]+, expected [0-9]+|disposable target refused)/u.exec(
        result.stderr
      );
    if (refusal) console.error(refusal[0]);
  }
  proof.accept(pid);
  assert.equal(result.code, 0, `${result.stdout}\n${result.stderr}`);
  const lines = result.stdout
    .split('\n')
    .filter(line => line.startsWith('VEHICLE_COMMAND_RESULT '));
  assert.equal(lines.length, 1, 'child returns exactly one proof receipt');
  return JSON.parse(lines[0].slice('VEHICLE_COMMAND_RESULT '.length)) as T;
}
