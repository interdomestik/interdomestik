import { z } from 'zod';

import { MAX_DATA_RECORDS, physicalRecords, readCsvRecord } from '../prior-paid-import/csv';
import { normalizeRosterEmail } from '../sponsors/roster-crypto';

const columns = [
  'first_name',
  'last_name',
  'email',
  'phone',
  'preferred_language',
  'source',
  'company_agreement_reference',
  'start_date',
  'paid_through_date',
  'payment_reference',
] as const;

const header = columns.join(',');
const format = { headers: columns, phoneColumn: columns.indexOf('phone') };

export const memberImportTemplate = Object.freeze({
  version: 1,
  csv: `${header}\r\n`,
  maxRows: MAX_DATA_RECORDS,
  maxBytes: 2 * 1024 * 1024,
});

const name = z.string().normalize().min(1).max(80);
const civilDay = z.iso.date().refine(day => !day.startsWith('0000-'));
const email = z
  .string()
  .transform(value => normalizeRosterEmail(value) ?? '')
  .pipe(z.email());
const phone = z
  .string()
  .refine(value => value === '' || /[0-9]/u.test(value))
  .transform(value => value.replace(/[ ().-]/gu, ''))
  .pipe(z.union([z.literal(''), z.string().regex(/^\+?[0-9]{7,15}$/u)]));
const reference = z
  .string()
  .max(64)
  .regex(/^[A-Za-z0-9][A-Za-z0-9./_-]*$/u);

const sourceFields = {
  source: z.enum(['company', 'broker', 'direct']),
  company_agreement_reference: z.union([z.literal(''), reference]),
};
const dateFields = { start_date: civilDay, paid_through_date: civilDay };
const sourceShape = z.object(sourceFields);
const dateShape = z.object(dateFields);

const rowSchema = z
  .strictObject({
    first_name: name,
    last_name: name,
    email,
    phone,
    preferred_language: z.enum(['sq', 'mk']),
    ...sourceFields,
    ...dateFields,
    payment_reference: reference,
  })
  .refine(row => (row.source === 'company') === (row.company_agreement_reference !== ''), {
    path: ['company_agreement_reference'],
    when: payload => sourceShape.safeParse(payload.value).success,
  })
  .refine(row => row.paid_through_date >= row.start_date, {
    path: ['paid_through_date'],
    when: payload => dateShape.safeParse(payload.value).success,
  });

type PhysicalRecord = { line: number; text: string; byteLength: number };
type Field = (typeof columns)[number];
type ImportIssue =
  | {
      line: number;
      code: 'encoding' | 'header' | 'shape' | 'empty' | 'limit' | 'duplicate' | 'expired';
    }
  | {
      line: number;
      code: 'field';
      field: Field;
    };
type ImportPreview =
  | { ok: true; version: typeof memberImportTemplate.version; rows: z.output<typeof rowSchema>[] }
  | { ok: false; issues: ImportIssue[] };

function readRow(record: PhysicalRecord, issues: ImportIssue[]) {
  const { line, text, byteLength } = record;
  const { cells } = readCsvRecord(text, byteLength, columns.length, format);
  if (cells === null) {
    issues.push({ line, code: 'shape' });
    return;
  }
  const parsed = rowSchema.safeParse(
    Object.fromEntries(columns.map((field, index) => [field, cells[index].value]))
  );
  if (parsed.success) return parsed.data;
  for (const field of columns) {
    if (parsed.error.issues.some(issue => issue.path[0] === field)) {
      issues.push({ line, code: 'field', field });
    }
  }
}

function checkOpeningRow(
  row: z.output<typeof rowSchema>,
  line: number,
  openingDay: string,
  seen: Set<string>,
  issues: ImportIssue[]
) {
  if (row.paid_through_date < openingDay) issues.push({ line, code: 'expired' });
  if (seen.has(row.email)) issues.push({ line, code: 'duplicate' });
  seen.add(row.email);
}

export function validateMemberImportTemplate(
  bytes: Uint8Array,
  openingDate: string
): ImportPreview {
  const openingDay = civilDay.parse(openingDate);
  if (bytes.byteLength > memberImportTemplate.maxBytes)
    return { ok: false, issues: [{ line: 1, code: 'limit' }] };

  const records = physicalRecords(bytes);
  const first = records.next().value;
  if (first?.kind === 'invalid-encoding')
    return { ok: false, issues: [{ line: 1, code: 'encoding' }] };
  if (first?.kind !== 'record' || first.text.replace(/^\uFEFF/u, '') !== header)
    return { ok: false, issues: [{ line: 1, code: 'header' }] };

  const rows: z.output<typeof rowSchema>[] = [];
  const seen = new Set<string>();
  const issues: ImportIssue[] = [];
  for (const record of records) {
    if (record.line > memberImportTemplate.maxRows + 1) {
      issues.push({ line: record.line, code: 'limit' });
      break;
    }
    if (record.kind === 'invalid-encoding') {
      issues.push({ line: record.line, code: 'encoding' });
      break;
    }
    const row = readRow(record, issues);
    if (!row) continue;
    checkOpeningRow(row, record.line, openingDay, seen, issues);
    rows.push(row);
  }
  if (issues.length > 0) return { ok: false, issues };
  if (rows.length === 0) return { ok: false, issues: [{ line: 2, code: 'empty' }] };

  return { ok: true, version: memberImportTemplate.version, rows };
}
