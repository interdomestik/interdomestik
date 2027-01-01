import type { SQL } from 'drizzle-orm';
import type { FirstBuildClaim } from '../seed-first-build';
import type { SeedConfig } from '../seed-types';

export type SeedGoldenSchema = typeof import('../schema');
export type SeedGoldenDb = (typeof import('../db'))['db'];
export type ClaimEscalationAgreementInsert =
  SeedGoldenSchema['claimEscalationAgreements']['$inferInsert'];

export type SeedGoldenSql = (typeof import('drizzle-orm'))['sql'];

export interface SeedGoldenContext {
  at: SeedConfig['at'];
  /** Named only where a mode writes something of its own. */
  mode?: SeedConfig['mode'];
  db: SeedGoldenDb;
  schema: SeedGoldenSchema;
  sql: SeedGoldenSql;
}

export interface SeedGoldenModules {
  cleanup(context: SeedGoldenContext): Promise<void>;
  tenants(context: SeedGoldenContext, claim?: FirstBuildClaim): Promise<void>;
  branches(context: SeedGoldenContext): Promise<void>;
  users(context: SeedGoldenContext): Promise<void>;
  agentAssignments(context: SeedGoldenContext): Promise<void>;
  memberships(context: SeedGoldenContext): Promise<void>;
  agentSettings(context: SeedGoldenContext, claim?: FirstBuildClaim): Promise<void>;
  claims(context: SeedGoldenContext): Promise<void>;
  leads(context: SeedGoldenContext): Promise<void>;
  trackingTokens(context: SeedGoldenContext): Promise<void>;
  memberCounters(context: SeedGoldenContext): Promise<void>;
}

export type GoldenTenantKey = 'MK' | 'KS' | 'PILOT';

export type GoldenTenants = Record<GoldenTenantKey, string>;

export type SeedGoldenStepName =
  | 'cleanup'
  | 'tenants'
  | 'branches'
  | 'users'
  | 'agent-assignments'
  | 'memberships'
  | 'agent-settings'
  | 'claims'
  | 'leads'
  | 'tracking-tokens'
  | 'member-counters';

export type ClaimInsert = SeedGoldenSchema['claims']['$inferInsert'];
export type SqlExpression = SQL<unknown>;
