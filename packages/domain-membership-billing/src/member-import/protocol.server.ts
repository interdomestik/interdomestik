import { z } from 'zod';
import type { TenantTransaction } from '@interdomestik/database';
import type { TenantAuthority } from '@interdomestik/database/tenant-authority';
import type {
  PriorPaidDesignation,
  PriorPaidFinanceSource,
  PriorPaidPrincipal,
  PriorPaidRowSubject,
} from '../prior-paid-import/command-types';
import type {
  ComparisonEvidence,
  PreparedComparison,
} from '../prior-paid-import/cross-source-evidence';
import type { PreparedPriorPaidReplay } from '../prior-paid-import/replay-assessment';
import { memberImportTemplate, type validateMemberImportTemplate } from './template';
import type { ImportMac } from './mac.server';

export const id = z
  .string()
  .max(255)
  .regex(/^[A-Za-z0-9][A-Za-z0-9:._-]*$/u);
export const rejectionReason = z.enum(['proof_invalid', 'agreement_ended', 'duplicate']);
const base = { key: id, entity: id };
const decision = {
  ...base,
  operation: z.literal('decide'),
  listId: id,
  digest: z.string().regex(/^[a-f0-9]{64}$/u),
};
export const requestSchema = z.union([
  z.strictObject({
    ...base,
    operation: z.literal('submit'),
    bytes: z
      .instanceof(Uint8Array)
      .refine(b => b.byteLength <= memberImportTemplate.maxBytes)
      .transform(b => new Uint8Array(b)),
    predecessors: z.array(id.nullable()).max(memberImportTemplate.maxRows).optional(),
  }),
  z.strictObject({ ...decision, choice: z.literal('approved') }),
  z.strictObject({
    ...decision,
    choice: z.literal('rejected'),
    reason: rejectionReason,
  }),
]);
export type Request = z.output<typeof requestSchema>;
export type Submit = Extract<Request, { operation: 'submit' }>;
export type Decide = Exclude<Request, Submit>;
export type SheetRow = Extract<
  ReturnType<typeof validateMemberImportTemplate>,
  { ok: true }
>['rows'][number];

export type Target = {
  origin: 'prior_paid_company' | 'prior_paid_individual';
  source: string | null;
  sponsor: string | null;
  term: string | null;
  year: string | null;
  revision: number | null;
};
export type Source = {
  target: Target;
  agreement: string;
  active: boolean;
  normalizedEmail: string;
  paymentReference: string;
  principal: PriorPaidPrincipal;
  designation: PriorPaidDesignation;
  subject: PriorPaidRowSubject;
  evidence: PriorPaidFinanceSource;
  sourceVersionHandle: string;
};
export type SyntheticEvidence = {
  kind: 'synthetic';
  // The runtime has no tenant-directory or session grants. Bind both live facts to the token.
  live(
    authority: TenantAuthority
  ): Promise<{ tenantId: string; tenantActive: boolean; sessionActive: boolean } | null>;
  source(tenant: string, entity: string, row: Readonly<SheetRow>): Promise<Source | null>;
  review(tenant: string, entity: string, listId: string): Promise<Uint8Array | null>;
  comparison(
    tenant: string,
    entity: string,
    replay: PreparedPriorPaidReplay,
    excludingList: string | null
  ): Promise<{
    expected: Pick<PreparedComparison, 'observation' | 'sourcePopulation'>;
    observed: ComparisonEvidence;
  }>;
  /** Set only by the synthetic review portal for one confirmed decision. */
  readonly decision?: DecisionCheck;
};
/** Runs inside the decide transaction. It can only refuse; it grants nothing. */
export type DecisionCheck = Readonly<{
  /** At the locked list and before any write. */
  confirm(tx: TenantTransaction, s: Scope, at: Date): Promise<void>;
  /** After an approval is written, for its final evidence check. */
  refresh(tx: TenantTransaction, s: Scope, at: Date): Promise<void>;
}>;

/** Facts of one principal transaction, read after its waits. Plain data; it carries no authority. */
export type Population = Readonly<{
  at: Date;
  complete: boolean;
  assignments: readonly Readonly<{
    id: string;
    entity: string;
    source: string | null;
    sponsor: string | null;
  }>[];
  reservations: readonly Readonly<{
    entity: string;
    origin: string;
    source: string | null;
    sponsor: string | null;
    year: string | null;
    alias: string | null;
    member: string | null;
    submitter: string;
    released: boolean;
    slot: number | null;
  }>[];
  years: readonly Readonly<{ id: string; entity: string; sponsor: string; limit: number }>[];
  predecessor:
    | (Readonly<Omit<Target, 'origin' | 'revision'>> &
        Readonly<{ id: string; origin: string; assignmentId: string }>)
    | null;
}>;
export type PortalGroup = Readonly<{
  target: Target;
  digest: string;
  rows: readonly Readonly<{ alias: string }>[];
}>;
/** Set only by the synthetic portal. `principal` refreshes the population; no transaction is held. */
export type PortalCheck = {
  readonly predecessor: string | null;
  population: Population | null;
  compare(
    replay: PreparedPriorPaidReplay,
    groups: readonly PortalGroup[]
  ): Awaited<ReturnType<SyntheticEvidence['comparison']>>;
};
export type Scope = {
  tenant: string;
  actor: string;
  role: 'staff' | 'tenant_admin';
  entity: string;
  authority: TenantAuthority;
  provider: SyntheticEvidence;
  mac: ImportMac;
  portal?: PortalCheck;
};
export async function liveSession(
  authority: TenantAuthority,
  provider: SyntheticEvidence,
  tenant: string
) {
  const fact = await provider.live(authority);
  return fact?.tenantId === tenant && fact.tenantActive === true && fact.sessionActive === true;
}

export class Refusal extends Error {
  constructor(
    readonly code: 'conflict' | 'forbidden' | 'invalid' | 'import_unavailable' | 'stale' | 'unknown'
  ) {
    super(code);
  }
}
export function requireFact(value: unknown, code: Refusal['code'] = 'conflict'): asserts value {
  if (!value) throw new Refusal(code);
}

export function decisionMac(scope: Scope, q: Decide) {
  return scope.mac(
    'decide',
    q.key,
    scope.actor,
    q.entity,
    q.listId,
    q.digest,
    q.choice,
    q.choice === 'rejected' ? q.reason : null
  );
}
