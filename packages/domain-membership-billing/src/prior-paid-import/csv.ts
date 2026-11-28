import { Buffer } from 'node:buffer';

const MAX_RECORD_BYTES = 2 * 1024;
const MAX_CELL_BYTES = 1024;
const FORBIDDEN_CELL_TEXT = /[\p{Cc}\p{Bidi_Control}\u2028\u2029\uFEFF]/u;
const FORMULA_START = /^[=+@-]/u;

export const PRIOR_PAID_CSV_HEADER =
  'first_name,last_name,email,member_type,company_code,company_name,contract_number,paid_until,language';
const headers = PRIOR_PAID_CSV_HEADER.split(',');
export const CSV_WIDTH = headers.length;

export type CsvCell = { value: string | null; nonblank: boolean };

export function isImportLanguage(value: string | null | undefined): value is 'mk' | 'sq' {
  return value === 'mk' || value === 'sq';
}

/** Decode each physical line independently to report the line of an encoding failure. */
export function* physicalRecords(bytes: Uint8Array) {
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
  let start = 0;
  for (let line = 1; start < bytes.length; line += 1) {
    const lf = bytes.indexOf(0x0a, start);
    const end = lf === -1 ? bytes.length : lf;
    const recordEnd = lf !== -1 && bytes[end - 1] === 0x0d ? end - 1 : end;
    const record = bytes.subarray(start, recordEnd);
    let text: string;
    try {
      text = decoder.decode(record);
    } catch {
      yield { line, kind: 'invalid-encoding' } as const;
      return;
    }
    yield {
      line,
      kind: 'record',
      text,
      byteLength: record.byteLength,
    } as const;
    start = end + 1;
  }
}

function cellEnd(record: string, start: number): number {
  if (record[start] !== '"') {
    const comma = record.indexOf(',', start);
    const end = comma === -1 ? record.length : comma;
    return record.slice(start, end).includes('"') ? -1 : end;
  }

  for (let index = start + 1; index < record.length; index += 1) {
    if (record[index] !== '"') continue;
    const next = record[index + 1];
    if (next === '"') {
      index += 1;
      continue;
    }
    return next === ',' || next === undefined ? index + 1 : -1;
  }
  return -1;
}

function readCell(raw: string): CsvCell {
  const trimmed = (raw.startsWith('"') ? raw.slice(1, -1) : raw).trim();
  const nonblank = trimmed.length > 0;
  if (
    Buffer.byteLength(raw) > MAX_CELL_BYTES ||
    FORBIDDEN_CELL_TEXT.test(raw) ||
    FORMULA_START.test(trimmed)
  ) {
    return { value: null, nonblank };
  }
  return { value: trimmed.replaceAll('""', '"'), nonblank };
}

function hasRecognizableColumns(cells: CsvCell[], cellCount: number) {
  if (cellCount === CSV_WIDTH) return !cells.every(({ value }, index) => value === headers[index]);
  // The exact member type directly after the mailbox anchors its position on a wrong-width row.
  const memberType = cells[3]?.value;
  return memberType === 'individual' || memberType === 'collective';
}

/** Count recognizable cells even when a record exceeds a row limit. */
export function readCsvRecord(record: string, byteLength: number, remainingCells: number) {
  const withinRecordLimit = byteLength <= MAX_RECORD_BYTES;
  const cells: CsvCell[] = [];
  let cellCount = 0;
  for (let start = 0; start <= record.length;) {
    const end = cellEnd(record, start);
    if (end === -1) return { cellCount, cells: null };
    cellCount += 1;
    if (cellCount > remainingCells) return { cellCount, cells: null };
    if (withinRecordLimit && cellCount <= CSV_WIDTH) cells.push(readCell(record.slice(start, end)));
    start = end + 1;
  }

  if (!withinRecordLimit || !hasRecognizableColumns(cells, cellCount)) {
    return { cellCount, cells: null };
  }
  return { cellCount, cells };
}
