import { createHash } from 'node:crypto';
import { z } from 'zod';

import {
  MAX_DATA_RECORDS,
  physicalRecords,
  readCsvRecord,
  type CsvCell,
} from '../prior-paid-import/csv';
import { normalizeRosterEmail } from '../sponsors/roster-crypto';

export const columns = [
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
const sourceColumn = columns.indexOf('source');
const agreementColumn = columns.indexOf('company_agreement_reference');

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
  .refine(value => value === '' || /\d/u.test(value))
  .transform(value => value.replace(/[ ().-]/gu, ''))
  .pipe(z.union([z.literal(''), z.string().regex(/^\+?\d{7,15}$/u)]));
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

type Field = (typeof columns)[number];
type CorrectionIssue =
  | { line: number; code: 'duplicate' | 'expired' }
  | {
      line: number;
      code: 'field';
      field: Field;
    };
type ImportIssue =
  CorrectionIssue | { line: number; code: 'encoding' | 'header' | 'shape' | 'empty' | 'limit' };
type ImportPreview =
  | { ok: true; version: typeof memberImportTemplate.version; rows: z.output<typeof rowSchema>[] }
  | { ok: false; issues: ImportIssue[] };

function validateFields(cells: CsvCell[], line: number, issues: ImportIssue[]) {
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

  return scanMemberImportTemplate(bytes, openingDay);
}

function matchesCompanyScope(cells: CsvCell[] | null, companyAgreement: string): boolean {
  return (
    cells?.[sourceColumn].value === 'company' && cells[agreementColumn].value === companyAgreement
  );
}

function scanMemberImportTemplate(
  bytes: Uint8Array,
  openingDay: string,
  companyAgreement?: string
): ImportPreview {
  const records = physicalRecords(bytes);
  const first = records.next().value;
  if (first?.kind === 'invalid-encoding')
    return { ok: false, issues: [{ line: 1, code: 'encoding' }] };
  if (first?.kind !== 'record' || first.text.replace(/^\uFEFF/u, '') !== header)
    return { ok: false, issues: [{ line: 1, code: 'header' }] };

  return scanMemberImportRows(records, openingDay, companyAgreement);
}

function scanMemberImportRows(
  records: ReturnType<typeof physicalRecords>,
  openingDay: string,
  companyAgreement?: string
): ImportPreview {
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
    const { cells } = readCsvRecord(record.text, record.byteLength, columns.length, format);
    if (companyAgreement !== undefined && !matchesCompanyScope(cells, companyAgreement)) {
      return { ok: false, issues: [{ line: record.line, code: 'shape' }] };
    }
    if (cells === null) {
      issues.push({ line: record.line, code: 'shape' });
      continue;
    }
    const row = validateFields(cells, record.line, issues);
    if (!row) continue;
    checkOpeningRow(row, record.line, openingDay, seen, issues);
    rows.push(row);
  }
  if (issues.length > 0) return { ok: false, issues };
  if (rows.length === 0) return { ok: false, issues: [{ line: 2, code: 'empty' }] };

  return { ok: true, version: memberImportTemplate.version, rows };
}

// wp09a-synthetic-1 pins the approved Skopje fixture for syn-wp09-mk / syn-wp09-skopje /
// syn-wp09-company-a / syn-wp09-term-2026 / syn-wp09-year-2026.
const syntheticCompanyManifest = {
  agreementReference: 'WP09A-SKP-2026-01',
  openingDay: '2026-12-19',
  digests: new Set([
    '2371c56b41ed3eddae3ea5273fd52eb329c8680b0df557534c7e35b286b1f813', // LF
    'f168147c4e6a015c962880a72f262fe5179d15e93cc7bb4702b904688a7dba16', // CRLF
    'bb6ff46859859f2877f32dd87de02104f32d6363642b48c4f49088af810eac29', // Normalized CSV cells
    '63c119af128d6286c869bd04dcc7949ed2712a2a6a7166c3d831a51b61f009db', // Invalid email
    '7bac2517829c887052bbd0b4bb2bcdf21fe400462669731b7c0d4c6934f693b3', // Expired
    'da0b5049e0a00e661b293c76e7f55dc78bec5aaebfc68a7a17049894b7875645', // Duplicate
    '6ce39cc1091b5af72d2a11eec0f9515baadf2970a88aad0ea0df546dcc72288a', // Wrong agreement and invalid email
    '3bc198bcf9689cef726f647119bd32240b68eec0edfcb06dbb809ea465dd2e27', // Agreement reference case
    '7838358bed46f9e2dbb37b59f296408078fda68def19f7947299429c5f3841e0', // Source label case
    'cb2852a21675be941b271c43f0c93b3f5ac297c47926cb4d6f4beb8d3f71f10c', // Broker
    '10140c5adb4855e3e42227f959b0fda5beae780d7ffcd0e5d5939a4eb548a60e', // Direct
    '819d9bee37f765c7470cc76117f31de375d34d79eaa8cc85a973d26a58150b62', // Missing source
    '7187f100f8286da4ee89ec577f2e550a969bba4e3cec82f138d3b629cfb83a0a', // Missing agreement
    '89debfc299ee18acbc2fd89086fa9c6db58a2dbd0cb9a2ad338831d08b571c41', // Invalid UTF-8
    'a91c1e8d2af44c445b3ded688492d4dd950f363d74cde9b95f83776ee68695ce', // Wrong number of cells
    'a9ec6bfb273f28519eefb3b192c6e2f8bc0e1c315d46ec7a510d199f95397b9d', // Unclosed quote
    'e9883c9475b147012c33238432d355e5973ea54a68f3bf82198897ddc06e5664', // Record byte limit
    '11cc027c725d6804b20179770642ba88635763b365a9098c168924f8f5ff5fbf', // Physical row limit
  ]),
};

type CompanyScopeProof =
  | { status: 'rejected' }
  | { status: 'corrections'; issues: CorrectionIssue[] }
  | {
      status: 'valid';
      version: typeof memberImportTemplate.version;
      rowCount: number;
      crossSourceComparison: 'unchecked';
    };

/** Internal parser proof for the pinned synthetic Skopje agreement. */
export function proveSyntheticCompanyImportTemplate(bytes: Uint8Array): CompanyScopeProof {
  const rejected = { status: 'rejected' } as const;
  const size = bytes.byteLength;
  if (size > memberImportTemplate.maxBytes) return rejected;

  const snapshot = new Uint8Array(size);
  try {
    snapshot.set(bytes);
  } catch {
    return rejected;
  }
  const { digests, openingDay, agreementReference } = syntheticCompanyManifest;
  const digest = createHash('sha256').update(snapshot).digest('hex');
  if (!digests.has(digest)) return rejected;

  const result = scanMemberImportTemplate(snapshot, openingDay, agreementReference);
  if (result.ok) {
    return {
      status: 'valid',
      version: result.version,
      rowCount: result.rows.length,
      crossSourceComparison: 'unchecked',
    };
  }
  const issues: CorrectionIssue[] = [];
  for (const issue of result.issues) {
    if (issue.code !== 'field' && issue.code !== 'expired' && issue.code !== 'duplicate') {
      return rejected;
    }
    issues.push(issue);
  }
  return { status: 'corrections', issues };
}
