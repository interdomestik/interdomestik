import type {
  JuristCaseSummary,
  JuristCaseDetail,
  JuristCasePage,
  JuristCorrespondenceMetadata,
  JuristProjectionResult,
} from '../../jurist-projection';
import type { JuristTransaction } from './reader.test-support';

type SummaryRow = {
  reference: string;
  phase: JuristCaseSummary['phase'];
  status_updated_at: Date | null;
};
const summary = (row: SummaryRow): JuristCaseSummary => ({
  reference: row.reference,
  phase: row.phase,
  phaseChangedAt: row.status_updated_at?.toISOString() ?? null,
});

export async function list(
  tx: JuristTransaction,
  query: { limit: number; after?: string }
): Promise<JuristProjectionResult<JuristCasePage>> {
  const rows = await tx<SummaryRow[]>`select reference, phase, status_updated_at
    from d1_case_projection where reference collate "C" > ${query.after ?? ''}
    order by reference collate "C" limit ${query.limit + 1}`;
  const [{ total }] = await tx<
    { total: number }[]
  >`select count(*)::int as total from d1_case_projection`;
  const visible = rows.slice(0, query.limit).map(summary);
  return {
    ok: true,
    value: {
      cases: visible,
      total,
      next: rows.length > query.limit ? visible.at(-1)!.reference : null,
    },
  };
}

export async function detail(
  tx: JuristTransaction,
  reference: string
): Promise<JuristProjectionResult<JuristCaseDetail>> {
  const rows = await tx<SummaryRow[]>`select reference, phase, status_updated_at
    from d1_case_projection where reference = ${reference}`;
  if (rows.length !== 1) return { ok: false, code: 'not_found' };
  const [metadata] = await tx<{ correspondence: JuristCorrespondenceMetadata[] }[]>`
    select correspondence from d1_correspondence_projection where reference = ${reference}`;
  if (!metadata) return { ok: false, code: 'unavailable' };
  const correspondence = metadata.correspondence;
  return {
    ok: true,
    value: {
      ...summary(rows[0]),
      correspondence: correspondence.slice(0, 100).map(row => ({
        direction: row.direction,
        channel: row.channel,
        partyKind: row.partyKind,
        occurredAt: row.occurredAt,
      })),
      correspondenceTruncated: correspondence.length > 100,
    },
  };
}
