import { types } from 'node:util';

import { skopjeDate } from '../port/calendar';
import {
  CSV_WIDTH,
  MAX_DATA_RECORDS,
  physicalRecords,
  PRIOR_PAID_CSV_HEADER,
  readCsvRecord,
} from './csv';
import {
  checkImportFields,
  type PriorPaidImportFieldCode,
  type PriorPaidImportRow,
} from './fields';
import { priorPaidSpellingCandidateLines } from './spelling-candidates';

export type { PriorPaidImportRow } from './fields';

const MAX_FILE_BYTES = (3 * 1024 * 1024) / 2;
const MAX_DATA_CELLS = MAX_DATA_RECORDS * CSV_WIDTH;

export type PriorPaidImportRowCode = PriorPaidImportFieldCode | 'EMAIL_DUPLICATE_IN_SHEET';
export type PriorPaidImportRowRefusal = Readonly<{
  line: number;
  codes: readonly PriorPaidImportRowCode[];
}>;
export type PriorPaidImportFileRefusal = Readonly<{
  code: 'FILE_INVALID' | 'FILE_LIMIT';
  line?: number;
}>;

export type PriorPaidImportResult =
  | { readonly kind: 'parsed'; readonly rows: readonly PriorPaidImportRow[] }
  | { readonly kind: 'file-refused'; readonly refusal: PriorPaidImportFileRefusal }
  | { readonly kind: 'rows-refused'; readonly refusals: readonly PriorPaidImportRowRefusal[] };

export type PriorPaidImportPreviewResult =
  PriorPaidImportResult | { readonly kind: 'review-required'; readonly lines: readonly number[] };

/** Reviews only this file. A spelling candidate requires human review, never identity merging. */
export function previewPriorPaidImportCsv(
  bytes: Uint8Array,
  asOfEpochMs: number
): PriorPaidImportPreviewResult {
  const parsed = parsePriorPaidImportCsv(bytes, asOfEpochMs);
  if (parsed.kind !== 'parsed') return parsed;
  const lines = priorPaidSpellingCandidateLines(parsed.rows);
  return lines.length ? { kind: 'review-required', lines } : parsed;
}

type CheckedRow = {
  line: number;
  email: string | null;
  row: PriorPaidImportRow | null;
  codes: PriorPaidImportRowCode[];
};

function finishRows(checkedRows: CheckedRow[], emailCounts: ReadonlyMap<string, number>) {
  const refusals: PriorPaidImportRowRefusal[] = [];
  const rows: PriorPaidImportRow[] = [];

  for (const { line, email, row, codes } of checkedRows) {
    if (email && (emailCounts.get(email) ?? 0) > 1) codes.push('EMAIL_DUPLICATE_IN_SHEET');
    if (codes.length) refusals.push({ line, codes });
    else if (row) rows.push(row);
  }
  return refusals.length
    ? ({ kind: 'rows-refused', refusals } as const)
    : ({ kind: 'parsed', rows } as const);
}

function parseDataRecords(
  records: ReturnType<typeof physicalRecords>,
  today: string
): PriorPaidImportResult {
  const checkedRows: CheckedRow[] = [];
  const emailCounts = new Map<string, number>();
  let dataCells = 0;

  for (const record of records) {
    const { line } = record;
    if (line > MAX_DATA_RECORDS + 1) {
      return { kind: 'file-refused', refusal: { code: 'FILE_LIMIT', line } };
    }
    if (record.kind === 'invalid-encoding') {
      return { kind: 'file-refused', refusal: { code: 'FILE_INVALID', line } };
    }
    const { cells, cellCount } = readCsvRecord(
      record.text,
      record.byteLength,
      MAX_DATA_CELLS - dataCells
    );
    dataCells += cellCount;
    if (dataCells > MAX_DATA_CELLS) {
      return { kind: 'file-refused', refusal: { code: 'FILE_LIMIT', line } };
    }
    const checked = cells
      ? checkImportFields(line, cells, today)
      : { email: null, row: null, codes: ['ROW_SHAPE_INVALID'] as const };
    checkedRows.push({ line, ...checked, codes: [...checked.codes] });
    if (checked.email) emailCounts.set(checked.email, (emailCounts.get(checked.email) ?? 0) + 1);
  }

  if (checkedRows.length === 0) {
    return { kind: 'file-refused', refusal: { code: 'FILE_INVALID', line: 2 } };
  }
  return finishRows(checkedRows, emailCounts);
}

/** Canonical rows are private request data. Only the refused variants are preview diagnostics. */
export function parsePriorPaidImportCsv(
  bytes: Uint8Array,
  asOfEpochMs: number
): PriorPaidImportResult {
  if (!types.isUint8Array(bytes) || bytes.byteLength === 0) {
    return { kind: 'file-refused', refusal: { code: 'FILE_INVALID' } };
  }
  if (bytes.byteLength > MAX_FILE_BYTES) {
    return { kind: 'file-refused', refusal: { code: 'FILE_LIMIT' } };
  }

  const today = skopjeDate(new Date(asOfEpochMs));
  const records = physicalRecords(bytes);
  const headerRecord = records.next().value;
  if (headerRecord?.kind !== 'record') {
    return { kind: 'file-refused', refusal: { code: 'FILE_INVALID', line: 1 } };
  }
  const header = headerRecord.text.startsWith('\uFEFF')
    ? headerRecord.text.slice(1)
    : headerRecord.text;
  if (header !== PRIOR_PAID_CSV_HEADER) {
    return { kind: 'file-refused', refusal: { code: 'FILE_INVALID', line: 1 } };
  }
  return parseDataRecords(records, today);
}

export {
  assessPriorPaidReplay,
  type PreparedPriorPaidReplay,
  type PriorPaidReplayDecision,
  type PriorPaidReplayLookup,
} from './replay-assessment';
