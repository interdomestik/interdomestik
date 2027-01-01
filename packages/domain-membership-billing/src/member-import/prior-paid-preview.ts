import { matchesPriorPaidHeader, physicalRecords } from '../prior-paid-import/csv';
import { parsePriorPaidImportCsv, type PriorPaidImportRowCode } from '../prior-paid-import';
import { PRIOR_PAID_PREVIEW_VERSION, type PriorPaidColumn } from './prior-paid-format';

const COLUMNS: Record<PriorPaidImportRowCode, readonly PriorPaidColumn[]> = {
  ROW_SHAPE_INVALID: [],
  NAME_INVALID: ['first_name', 'last_name'],
  MEMBER_TYPE_UNSUPPORTED: ['member_type'],
  EMAIL_REQUIRED: ['email'],
  EMAIL_INVALID: ['email'],
  EMAIL_DUPLICATE_IN_SHEET: ['email'],
  COMPANY_CODE_REQUIRED: ['company_code'],
  COMPANY_FIELDS_FOR_INDIVIDUAL: ['company_code', 'company_name'],
  COMPANY_NAME_MISMATCH: ['company_name'],
  COMPANY_NOT_AVAILABLE: ['company_code'],
  PAID_UNTIL_INVALID: ['paid_until'],
  PAID_UNTIL_PAST: ['paid_until'],
  CONTRACT_PROOF_INVALID: ['contract_number'],
  LANGUAGE_UNSUPPORTED: ['language'],
};

export type PriorPaidFormatPreview = { version: typeof PRIOR_PAID_PREVIEW_VERSION } & (
  | { ok: true; rowCount: number }
  | { ok: false; file: 'FILE_INVALID' | 'FILE_LIMIT' | 'FILE_EMPTY' }
  | {
      ok: false;
      lines: {
        line: number;
        issues: { code: PriorPaidImportRowCode; columns: readonly PriorPaidColumn[] }[];
      }[];
    }
);

/** Null delegates other headers to the existing validator. Parsed cells stay inside Billing. */
export function previewPriorPaidFormat(bytes: Uint8Array, at: Date): PriorPaidFormatPreview | null {
  const records = physicalRecords(bytes);
  const header = records.next().value;
  if (header?.kind !== 'record' || !matchesPriorPaidHeader(header.text)) return null;

  const version = PRIOR_PAID_PREVIEW_VERSION;
  const parsed = parsePriorPaidImportCsv(bytes, at.getTime());
  switch (parsed.kind) {
    case 'parsed':
      return { ok: true, version, rowCount: parsed.rows.length };
    case 'rows-refused':
      return {
        ok: false,
        version,
        lines: parsed.refusals.map(({ line, codes }) => ({
          line,
          issues: codes.map(code => ({ code, columns: COLUMNS[code] })),
        })),
      };
    case 'file-refused': {
      const { code } = parsed.refusal;
      const file = code === 'FILE_INVALID' && records.next().done ? 'FILE_EMPTY' : code;
      return { ok: false, version, file };
    }
  }
}
