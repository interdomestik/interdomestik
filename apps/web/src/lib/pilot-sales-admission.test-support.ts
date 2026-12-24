// Support of pilot-sales-admission.contract.test.ts: the table of sale paths and the scan.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');

export type SalePath = {
  readonly name: string;
  readonly module: string;
  readonly closedTest: string;
  readonly closedDescribe: string;
  readonly alsoCovers?: readonly string[];
  readonly closedCase: string;
};

// One sale path per line: name | module | file of the closed case | describe | title | covered writer.
const rows: readonly string[] = [
  'lead payment start | packages/domain-leads/src/payment.ts | packages/domain-leads/src/payment.test.ts | startPayment | refuses a closed sale before updating a lead or writing an attempt',
  'lead conversion | packages/domain-leads/src/convert.ts | packages/domain-leads/src/convert.admission.test.ts | lead conversion admission | stops a new conversion at the locked lead before writing',
  'agent lead status conversion | packages/domain-leads/src/agent-status.ts | packages/domain-leads/src/agent-status.test.ts | updateScopedAgentLeadStatus | refuses status-only conversion before writing when new sales are closed',
  'cash verification approval | packages/domain-leads/src/cash-decision.ts | apps/web/src/features/admin/verification/server/mutations/verify-attempt.test.ts | verifyCashAttemptCore approval | returns CLOSED before changing the pending attempt, lead, or audit | apps/web/src/features/admin/verification/server/mutations/verify-attempt.ts',
  'cash resubmission | apps/web/src/features/admin/verification/server/mutations/resubmit-attempt.ts | apps/web/src/features/admin/verification/server/mutations/resubmit-attempt.test.ts | cash resubmission from isolated catalogue rows (mocked DB) | returns CLOSED without changing the rejected cash attempt or writing an audit',
  'agent sale of a membership | apps/web/src/lib/actions/agent/register-member.core.ts | apps/web/src/lib/actions/agent/register-member.wrapper.test.ts | registerMemberCore | uses only the authority tenant and writes nothing when sales are closed',
  'recorded individual sale | packages/domain-membership-billing/src/port/sale-claim.ts | packages/domain-membership-billing/src/port/sale-claim.test.ts | sale command database refusal | refuses a fresh sale as CLOSED through the public recordSale command without a claim or a sale | packages/domain-membership-billing/src/port/record-sale.ts',
  'office cash receipt | packages/domain-membership-billing/src/port/office-cash-collection.ts | packages/domain-membership-billing/src/port/office-payment-admission.test.ts | office payment sale admission | refuses a new cash receipt for an existing sale while sales are closed',
  'office bank invoice | packages/domain-membership-billing/src/port/office-bank-invoice.ts | packages/domain-membership-billing/src/port/office-payment-admission.test.ts | office payment sale admission | refuses a new bank invoice for an existing sale while sales are closed',
  'roster provisioning | packages/domain-membership-billing/src/sponsors/provisioning.ts | packages/domain-membership-billing/src/sponsors/provisioning.test.ts | provisionEntry case effects | refuses creation of a new account before any write while sales are closed',
  'roster account binding | packages/domain-membership-billing/src/sponsors/provisioning-identity.ts | packages/domain-membership-billing/src/sponsors/provisioning-identity.test.ts | bindEntryIdentity after an insert conflict | refuses closed sales before inserting an account or writing the binding',
  'sponsor approval decision | packages/domain-membership-billing/src/sponsors/decisions.ts | packages/domain-membership-billing/src/sponsors/decisions-audit.test.ts | decision audit | refuses approval while sales are closed before inserting the decision or audit',
  'test card activation | apps/web/src/actions/billing-test.ts | apps/web/src/actions/billing-test.test.ts | billing test admission | returns CLOSED before the upsert or revalidation when the switch is closed',
  'membership offer of the home and sign-in pages | apps/web/src/lib/tenant/public-offer.ts | apps/web/src/lib/tenant/public-offer.test.ts | public offer | offers no membership while new sales are closed',
  'pricing page checkout | apps/web/src/app/[locale]/(site)/pricing/_core.entry.tsx | apps/web/src/app/[locale]/(site)/pricing/_core.entry.checkout.test.tsx | PricingPage server shell | the parked checkout renders display-only plans and skips Paddle config when blocked by new_sales',
];

export const salePaths: readonly SalePath[] = rows.map(row => {
  const [name, module, closedTest, closedDescribe, closedCase, alsoCovers] = row.split(' | ');
  return {
    name,
    module,
    closedTest,
    closedDescribe,
    closedCase,
    ...(alsoCovers === undefined ? {} : { alsoCovers: [alsoCovers] }),
  };
});

// Independent inventory: sources that ask a sales switch, or write a sale effect (including the
// database function behind the recorded sale). The guards themselves and writers reached only
// through a guarded entry are reviewed exclusions.
export const guardCall =
  /\b(?:assertNewSalesOpen|assertLeadSalesOpen|assertSponsorSalesOpen|isPublicCheckoutOpen)\(/u;
const saleEffect =
  /\.insert\((?:subscriptions|membershipCards|leadPaymentAttempts|membershipSaleClaims|userTable|user)\)|membership_try_insert_individual_sale/u;
export const guardDefinitions = new Set([
  'packages/database/src/pilot-switch.ts',
  'packages/domain-leads/src/sales-admission.ts',
  'packages/domain-membership-billing/src/sponsors/sales-admission.ts',
  'apps/web/src/lib/tenant/public-intake-admission.ts',
]);
const reviewedNotNewSale = new Map<string, string>([
  [
    'packages/database/src/release-runtime-acl.ts',
    'grant list that names the sale function; it writes no sale',
  ],
  [
    'packages/domain-membership-billing/src/sponsors/provisioning-effects.ts',
    'subscription write reached only from the guarded roster provisioning',
  ],
  [
    'packages/domain-membership-billing/src/paddle-webhooks/handlers/subscription-upsert.ts',
    'provider event for a checkout already paid; not a new-sale entry (owner decision, WP-10 inventory)',
  ],
  [
    'packages/domain-membership-billing/src/paddle-webhooks/handlers/utils/reconcile-checkout-user.ts',
    'account for a provider checkout already paid; not a new-sale entry (owner decision, WP-10 inventory)',
  ],
  [
    'packages/domain-membership-billing/src/paddle-webhooks/handlers/dunning.ts',
    'provider dunning event on an existing membership',
  ],
]);

function covered(table: readonly SalePath[]): Set<string> {
  return new Set(table.flatMap(entry => [entry.module, ...(entry.alsoCovers ?? [])]));
}

/** Files of `sources` (path -> text) that ask a switch or write a sale effect but are not listed. */
export function unlistedSaleFiles(
  sources: ReadonlyMap<string, string>,
  table: readonly SalePath[]
): string[] {
  const listed = covered(table);
  const unlisted: string[] = [];
  for (const [file, text] of sources) {
    const asksSwitch = guardCall.test(text) && !guardDefinitions.has(file);
    const writesSale = saleEffect.test(text) && !reviewedNotNewSale.has(file);
    if ((asksSwitch || writesSale) && !listed.has(file)) unlisted.push(file);
  }
  return unlisted;
}

/** A product source file: TypeScript, neither a test, a fixture, test support nor a declaration. */
export function isProductSourceFile(name: string, full: string): boolean {
  return (
    /\.tsx?$/u.test(name) &&
    !/(?:\.test\.|test-support|\.fixture\.|\.d\.ts$)/u.test(name) &&
    !/[\\/](?:__tests__|test|testing)[\\/]/u.test(full)
  );
}

function sourceFiles(directory: string): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(directory)) {
    if (entry === 'node_modules' || entry === '.next') continue;
    const full = path.join(directory, entry);
    if (statSync(full).isDirectory()) {
      found.push(...sourceFiles(full));
    } else if (isProductSourceFile(entry, full)) {
      found.push(path.relative(root, full).replaceAll(path.sep, '/'));
    }
  }
  return found;
}

export function readSources(): Map<string, string> {
  const roots = [
    'apps/web/src',
    ...readdirSync(path.join(root, 'packages')).map(name => `packages/${name}/src`),
  ];
  const sources = new Map<string, string>();
  for (const base of roots) {
    const directory = path.join(root, base);
    if (!existsSync(directory)) continue;
    for (const file of sourceFiles(directory)) {
      sources.set(file, readFileSync(path.join(root, file), 'utf8'));
    }
  }
  return sources;
}

export function escapeRegExp(value: string): string {
  return value.replaceAll(/[.*+?^${}()|[\]\\]/gu, String.raw`\$&`);
}

export type VitestReport = {
  testResults?: {
    name?: string;
    assertionResults?: { status: string; fullName: string }[];
  }[];
};

/** Exact-title passes inside the report entry of one file; a sibling file never counts. */
export function countExactPasses(report: VitestReport, file: string, fullName: string): number {
  const expected = path.normalize(file);
  return (report.testResults ?? [])
    .filter(entry => entry.name !== undefined && path.normalize(entry.name) === expected)
    .flatMap(entry => entry.assertionResults ?? [])
    .filter(result => result.status === 'passed' && result.fullName === fullName).length;
}

export function countFailures(report: VitestReport): number {
  return (report.testResults ?? [])
    .flatMap(entry => entry.assertionResults ?? [])
    .filter(result => result.status === 'failed').length;
}
