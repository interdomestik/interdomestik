import { randomBytes, randomUUID } from 'node:crypto';
import { withDisposableClient } from '../disposable-client';
import legalVersionRows from '../legal-document-versions.json';
import { assertSeedTargetAllowed, importSeedDatabase } from '../seed-target-guard';
import { inArray, sql } from 'drizzle-orm';
import {
  decideGoldenNoReset,
  firstBuildTargetRefusal,
  getGitSha,
  isClaimContention,
  ledgerSql,
  legalAcceptanceSeedIdentities,
  type AcceptanceSeedIdentity,
  lockFirstBuildClaim,
  SeedRunFailure,
  type FirstBuildClaim,
  type FirstBuildOutcome,
  type SeedTransaction,
} from '../seed-first-build';
import { CLAIM_VERSION, type BlockedDecision } from '../seed-first-build/codes';
import { buildReceipt, logReceipt, type SeedReceipt } from '../seed-receipt';
import type { SeedConfig } from '../seed-types';
import { cleanupSeededRows } from '../seed-utils/lead-sales';
import { seedAgentAssignments } from './agent-assignments';
import { seedAgentSettings, insertAgentSettings } from './agent-settings';
import { seedClaims } from './claims';
import { TENANTS } from './constants';
import { seedLeads } from './leads';
import { seedMemberCounters } from './member-counters';
import { seedMemberships } from './memberships';
import {
  seedTenants,
  seedBranches,
  seedTenantFixtures,
  buildTenantsToSeed,
} from './tenants-branches';
import { seedTrackingTokens } from './tracking-tokens';
import type { SeedGoldenContext, SeedGoldenDb, SeedGoldenModules } from './types';
import { UNACCEPTED_MEMBER_ID, seedUsers } from './users';
export { SEED_GOLDEN_STEP_ORDER } from './constants';
export { buildSeededMembershipCardIdentifiers } from './membership-cards';
export type { SeedGoldenModules } from './types';

export const seedGoldenModules: SeedGoldenModules = {
  cleanup: async ({ db, schema }) => {
    await cleanupSeededRows(db, schema, ['golden_', 'pack_ks_', 'member_']);
    await db
      .delete(schema.claims)
      .where(inArray(schema.claims.claimNumber, ['CLM-MK-2026-000001', 'CLM-XK-2026-800001']));
  },
  tenants: async (context, claim) => {
    if (!claim) return seedTenants(context);
    assertClaimContext(claim, context);
    const rows = buildTenantsToSeed().filter(
      tenant => tenant.id !== TENANTS.MK && tenant.id !== TENANTS.KS
    );
    await seedTenantFixtures(context, rows);
  },
  branches: seedBranches,
  users: seedUsers,
  agentAssignments: seedAgentAssignments,
  memberships: seedMemberships,
  agentSettings: async (context, claim) => {
    if (!claim) return seedAgentSettings(context);
    assertClaimContext(claim, context);
    console.log('⚙️ Seeding Agent Settings...');
    await insertAgentSettings(context);
  },
  claims: seedClaims,
  leads: seedLeads,
  trackingTokens: seedTrackingTokens,
  memberCounters: seedMemberCounters,
};

export async function runSeedGoldenSteps(
  context: SeedGoldenContext,
  modules: SeedGoldenModules = seedGoldenModules,
  options?: { claim: FirstBuildClaim }
) {
  const claim = options?.claim;
  if (options !== undefined) {
    if (!claim) throw new Error('Missing first-build claim');
    assertIssuedClaim(claim, context);
  } else {
    await modules.cleanup(context);
  }
  await modules.tenants(context, claim);
  await modules.branches(context);
  await modules.users(context);
  await modules.agentAssignments(context);
  await modules.memberships(context);
  console.log('📝 Seeding Claims Pack (Ops Verification)...');
  await modules.agentSettings(context, claim);
  await modules.claims(context);
  await modules.leads(context);
  await modules.trackingTokens(context);
  await modules.memberCounters(context);
  console.log('Golden steps finished');
}

export async function seedGolden(config: SeedConfig) {
  assertSeedTargetAllowed(process.env);
  console.log('🌱 Starting Golden Seed (Baseline)...');

  const { db } = await importSeedDatabase();
  const schema = await import('../schema');

  await runSeedGoldenSteps({ at: config.at, mode: config.mode, db, schema, sql });
}

const repeatableRead = { isolationLevel: 'repeatable read', accessMode: 'read write' } as const;
const readCommitted = { isolationLevel: 'read committed', accessMode: 'read write' } as const;
const issued = new WeakSet<FirstBuildClaim>();
const consumed = new WeakSet<FirstBuildClaim>();

function assertIssuedClaim(claim: FirstBuildClaim, context: SeedGoldenContext) {
  if (!issued.has(claim) || consumed.has(claim) || !Object.is(claim.tx, context.db)) {
    throw new SeedRunFailure('seed');
  }
  consumed.add(claim);
}

function assertClaimContext(claim: FirstBuildClaim, context: SeedGoldenContext) {
  if (!issued.has(claim) || !consumed.has(claim) || !Object.is(claim.tx, context.db)) {
    throw new SeedRunFailure('seed');
  }
}

async function finalizeReceipt(tx: SeedTransaction, claim: FirstBuildClaim, receipt: SeedReceipt) {
  const rows = await tx.execute(sql`
    update public.seed_meta set version = ${receipt.version}, mode = ${receipt.mode},
      git_sha = ${receipt.gitSha}, seed_base_time = ${receipt.seedBaseTime.toISOString()}::timestamp,
      run_at = ${receipt.runAt.toISOString()}::timestamp, run_by = ${receipt.runBy}
    where id = 1 and version = ${CLAIM_VERSION} and run_by = ${claim.token} returning id
  `);
  if (rows.length !== 1) throw new SeedRunFailure('receipt');
}

class BlockedFirstBuild extends Error {
  constructor(readonly decision: BlockedDecision) {
    super('First build blocked');
  }
}

async function claimBaseline(db: SeedGoldenDb, config: SeedConfig, token: string) {
  try {
    return await db.transaction(async tx => {
      const decision = await decideGoldenNoReset(tx);
      // A rejected catalog query can have aborted this transaction. Roll back a refusal.
      if (decision.action === 'block') throw new BlockedFirstBuild(decision);
      if (decision.action !== 'first-build') return decision;
      const [inserted] = await tx.execute<{ claimed_at: string }>(sql`
        insert into public.seed_meta (id, version, mode, seed_base_time, run_by)
        values (1, ${CLAIM_VERSION}, 'golden', ${config.seedBaseTime.toISOString()}::timestamp, ${token})
        on conflict (id) do nothing returning id, run_at::text as claimed_at
      `);
      return inserted
        ? { ...decision, claimedAt: inserted.claimed_at }
        : ({ action: 'block', reason: 'first-build-contended' } as const);
    }, repeatableRead);
  } catch (error) {
    if (error instanceof BlockedFirstBuild) return error.decision;
    const code = isClaimContention(error);
    if (code) return { action: 'block', reason: 'first-build-contended', detail: code } as const;
    throw new SeedRunFailure('classify', error);
  }
}

export async function runGoldenFirstBuild(config: SeedConfig): Promise<FirstBuildOutcome> {
  const target = assertSeedTargetAllowed(process.env);
  const refused = firstBuildTargetRefusal(process.env, target);
  if (refused) return { action: 'refuse', reason: refused };
  if (config.mode !== 'golden') throw new SeedRunFailure('classify');
  const { db } = await importSeedDatabase();
  const token = randomBytes(16).toString('hex');
  const decision = await claimBaseline(db, config, token);
  if (decision.action !== 'first-build') return decision;

  let stage: 'seed' | 'receipt' = 'seed';
  try {
    const receipt = buildReceipt('golden', config.seedBaseTime, getGitSha());
    if (target !== 'confirmed-non-local') logReceipt(receipt);
    const schema = await import('../schema');
    return await db.transaction(async tx => {
      const reason = await lockFirstBuildClaim(tx, token, config.seedBaseTime, decision.claimedAt);
      if (reason) return { action: 'block', reason };
      const claim = Object.freeze({ token, tx });
      issued.add(claim);
      try {
        // Golden steps use the Drizzle query surface shared by the writer and its transaction.
        const context = {
          at: config.at,
          db: tx as unknown as SeedGoldenContext['db'],
          schema,
          sql,
        };
        await runSeedGoldenSteps(context, undefined, { claim });
        if (target !== 'confirmed-non-local') await seedFirstBuildLegalAcceptance(context, claim);
        stage = 'receipt';
        await finalizeReceipt(tx, claim, receipt);
        return { action: 'first-build' };
      } finally {
        issued.delete(claim);
      }
    }, readCommitted);
  } catch (error) {
    throw new SeedRunFailure(stage, error);
  }
}

export async function cleanSeededLegalAcceptance(
  identities: AcceptanceSeedIdentity[] = legalAcceptanceSeedIdentities()
) {
  return withDisposableClient(
    process.env.DATABASE_URL ?? '',
    { applicationName: 'wp13_seed_acceptance_cleanup' },
    client =>
      client.begin(async tx => {
        const [lookup] = await tx<{ needed: boolean }[]>`
        select exists (
          select 1 from public.legal_acceptances a
          join public."user" u on u.id = a.subject_user_id and u.tenant_id = a.tenant_id
          join jsonb_to_recordset(${tx.json(identities)}::jsonb)
            as fixture(id text, "tenantId" text, email text, "legacyEmail" text)
            on u.id = fixture.id and u.tenant_id = fixture."tenantId"
            and u.email in (fixture.email, fixture."legacyEmail")
        ) as needed
      `;
        if (!lookup.needed) return;

        // Cleanup can run in parallel Playwright workers. Serialize the shared role DDL.
        await tx`select pg_advisory_xact_lock(hashtext('interdomestik_seed_cleanup'))`;
        // Use the guarded disposable connection's owner rights for RLS, with the trigger's
        // independent role opt-in confined to this transaction.
        await tx`
        do $$ begin
          if not exists (select 1 from pg_roles where rolname = 'interdomestik_seed_cleanup') then
            create role interdomestik_seed_cleanup nologin;
          end if;
        end $$
      `;
        const [membership] = await tx<{ member: boolean }[]>`
        select pg_has_role(current_user, 'interdomestik_seed_cleanup', 'MEMBER') as member
      `;
        if (!membership.member) await tx`grant interdomestik_seed_cleanup to current_user`;
        await tx`
        delete from public.legal_acceptances a
        using public."user" u, jsonb_to_recordset(${tx.json(identities)}::jsonb)
          as fixture(id text, "tenantId" text, email text, "legacyEmail" text)
        where u.id = a.subject_user_id and u.tenant_id = a.tenant_id
          and u.id = fixture.id and u.tenant_id = fixture."tenantId"
          and u.email in (fixture.email, fixture."legacyEmail")
      `;
        if (!membership.member) await tx`revoke interdomestik_seed_cleanup from current_user`;
      })
  );
}

function legalAcceptanceInsert<T>(
  query: (strings: TemplateStringsArray, ...values: string[]) => T,
  identities: AcceptanceSeedIdentity[]
) {
  const versions = legalVersionRows.filter(row => row.locale === 'en');
  // Bind the serialized arrays as text so postgres.js does not JSON-encode them again.
  return query`
        insert into public.legal_acceptances
          (id, tenant_id, subject_user_id, document_kind, document_version, locale, text_sha256, source_surface)
        select ${randomUUID()} || ':' || u.id || ':' || version.kind,
          u.tenant_id, u.id, version.kind, version.version, version.locale, version."textSha256", 'member_activation'
        from public."user" u
        cross join jsonb_to_recordset(${JSON.stringify(versions)}::text::jsonb)
          as version(kind text, version text, locale text, "textSha256" text)
        where u.role in ('member', 'user') and u.id <> ${UNACCEPTED_MEMBER_ID}
          and exists (
            select 1 from jsonb_to_recordset(${JSON.stringify(identities)}::text::jsonb)
              as fixture(id text, "tenantId" text, email text, "legacyEmail" text)
            where u.id = fixture.id and u.tenant_id = fixture."tenantId"
              and u.email in (fixture.email, fixture."legacyEmail")
          )
        on conflict (tenant_id, subject_user_id, document_kind, document_version) do nothing
  `;
}

export async function seedLegalAcceptance(
  identities: AcceptanceSeedIdentity[] = legalAcceptanceSeedIdentities()
) {
  return withDisposableClient(
    process.env.DATABASE_URL ?? '',
    { applicationName: 'wp13_seed_acceptance' },
    client => legalAcceptanceInsert(client, identities)
  );
}

export async function seedFirstBuildLegalAcceptance(
  context: SeedGoldenContext,
  claim: FirstBuildClaim
) {
  assertClaimContext(claim, context);
  await legalAcceptanceInsert(ledgerSql(claim.tx), legalAcceptanceSeedIdentities());
}
