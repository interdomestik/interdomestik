import { skopjeDate } from '../port/calendar';
import { validatePriorPaidFinanceProof } from '../prior-paid-import/command-contract';
import { classifyCrossSourcePreview } from '../prior-paid-import/cross-source-preview';
import { canonicalVersion } from './mac.server';
import {
  Refusal,
  requireFact,
  type Scope,
  type SheetRow,
  type Source,
  type Target,
} from './protocol.server';
import { columns, memberImportTemplate, validateMemberImportTemplate } from './template';

export const groupSheet = (bytes: Uint8Array, now: Date) => groupsOn(bytes, skopjeDate(now));
function groupsOn(bytes: Uint8Array, day: string) {
  const sheet = validateMemberImportTemplate(bytes, day);
  requireFact(sheet.ok, 'invalid');
  const groups = new Map<string, { row: SheetRow; line: number }[]>();
  for (const [index, row] of sheet.rows.entries()) {
    const key = JSON.stringify([row.source, row.company_agreement_reference]);
    const group = groups.get(key) ?? [];
    group.push({ row, line: index + 2 });
    groups.set(key, group);
  }
  return [...groups.values()];
}

export const targetFields = (target: Target) => [
  target.origin,
  target.source,
  target.sponsor,
  target.term,
  target.year,
  target.revision,
];
export function sameTarget(a: Target, b: Target) {
  const fields = targetFields(b);
  return targetFields(a).every((field, i) => field === fields[i]);
}

function checkSource(scope: Scope, row: SheetRow, source: Source, at: Date) {
  const { target, principal, designation, subject, evidence, sourceVersionHandle } = source;
  const company = row.source === 'company';
  requireFact(
    source.active === true &&
      source.normalizedEmail === row.email &&
      source.paymentReference === row.payment_reference &&
      source.agreement === row.company_agreement_reference &&
      subject.tenantId === scope.tenant &&
      subject.legalEntityId === scope.entity &&
      subject.sourcePaidThrough === row.paid_through_date &&
      subject.origin === target.origin &&
      evidence.objectVersion.trim() &&
      sourceVersionHandle.trim()
  );
  if (company) {
    requireFact(
      target.origin === 'prior_paid_company' &&
        target.source === null &&
        target.sponsor &&
        target.term &&
        target.year
    );
  } else {
    requireFact(
      target.origin === 'prior_paid_individual' &&
        target.source === row.source &&
        target.year === null &&
        target.term === null &&
        target.sponsor === null &&
        target.revision === null
    );
  }
  // These are the provider's Finance verification facts. They grant no import authority.
  const proof = validatePriorPaidFinanceProof({
    principal,
    designation,
    subject,
    evidence,
    sourceVersionHandle,
    at,
    scope: {
      kind: company ? 'company_year' : 'individual_source',
      id: target.year ?? target.source,
    },
  });
  requireFact(proof.ok);
}

/** Checks the source of one row. Its fields never depend on the time of the check. */
type RowCheck = (row: SheetRow, source: Source) => void;
async function prepareRow(
  scope: Scope,
  item: { row: SheetRow; line: number },
  check: RowCheck | null
) {
  const { row, line } = item;
  const source = await scope.provider.source(scope.tenant, scope.entity, Object.freeze(row));
  requireFact(source, 'import_unavailable');
  check?.(row, source);
  const { target, evidence } = source;
  const alias = scope.mac('alias', row.email);
  const spelling = { email: row.email, firstName: row.first_name, lastName: row.last_name };
  return {
    target: { ...target },
    agreement: source.agreement,
    alias,
    evidenceClass: evidence.evidenceClass,
    ref: evidence.evidenceRef,
    through: evidence.sourcePaidThrough,
    comparison: {
      line,
      mailboxKey: alias,
      memberKey: evidence.memberUserId,
      companyYear: target.year,
      spelling,
    },
    fields: [
      ...columns.map(header => row[header]),
      alias,
      evidence.evidenceClass,
      evidence.evidenceRef,
      evidence.handle,
      evidence.objectVersion,
      evidence.contentDigest,
      evidence.recorderAuthorityVersion,
      evidence.sourcePaidThrough,
    ],
  };
}
export type Group = Awaited<ReturnType<typeof prepareGroups>>[number];

type Review = { position: number; total: number };
export async function prepareGroups(scope: Scope, bytes: Uint8Array, at: Date, review?: Review) {
  const check: RowCheck = (row, source) => checkSource(scope, row, source, at);
  return readGroups(scope, groupSheet(bytes, at), check, review);
}

/**
 * The digests a sheet would be recorded under, also after the sheet or its proof expired. They only
 * find recorded content and admit nothing. A sheet that can never be recorded has none.
 */
export async function contentDigests(scope: Scope, bytes: Uint8Array) {
  try {
    const groups = await readGroups(scope, groupsOn(bytes, '0001-01-01'), null);
    return groups.map(group => group.digest);
  } catch (error) {
    if (error instanceof Refusal) return [];
    throw error;
  }
}

async function readGroups(
  scope: Scope,
  sheet: ReturnType<typeof groupsOn>,
  check: RowCheck | null,
  review?: Review
) {
  if (review) requireFact(sheet.length === 1);
  return Promise.all(
    sheet.map(async (group, index) => {
      const rows = await Promise.all(group.map(item => prepareRow(scope, item, check)));
      const { target, agreement } = rows[0];
      requireFact(rows.every(r => sameTarget(target, r.target)));
      const position = review?.position ?? index + 1;
      const total = review?.total ?? sheet.length;
      const digest = scope.mac(
        'list',
        scope.entity,
        ...targetFields(target),
        memberImportTemplate.version,
        canonicalVersion,
        position,
        total,
        rows.length,
        ...rows.flatMap((r, i) => [i + 1, ...r.fields])
      );
      return { target, agreement, position, total, digest, rows };
    })
  );
}

export async function comparePopulation(
  scope: Scope,
  groups: Group[],
  key: string,
  file: string,
  excludingList: string | null
) {
  const replay = {
    binding: { uploadKey: key, scopeWitness: scope.entity },
    exactFileMac: file,
    orderedListMacs: groups.map(g => g.digest),
  };
  // The portal compares the population its own principal transaction read after every wait.
  const { expected, observed } = scope.portal
    ? scope.portal.compare(replay, groups)
    : await scope.provider.comparison(scope.tenant, scope.entity, replay, excludingList);
  const rows = groups.flatMap(group => group.rows.map(row => row.comparison));
  const result = classifyCrossSourcePreview(
    {
      ...expected,
      replay,
      rows,
      parsedRows: rows.map(({ line, spelling }) => ({ line, ...spelling })),
    },
    {
      observation: expected.observation,
      lookup: {
        kind: 'absent-key',
        binding: replay.binding,
        lists: replay.orderedListMacs.map(contentMac => ({ kind: 'absent', contentMac })),
      },
    },
    observed
  );
  requireFact(result.kind === 'clear');
}

export function submissionMac(
  scope: Scope,
  key: string,
  file: string,
  groups: readonly Pick<Group, 'digest'>[],
  previous: readonly (string | null)[]
) {
  requireFact(previous.length === groups.length, 'invalid');
  return scope.mac(
    'submit',
    key,
    scope.actor,
    scope.entity,
    file,
    groups.length,
    ...groups.flatMap((g, i) => [g.digest, previous[i]])
  );
}
