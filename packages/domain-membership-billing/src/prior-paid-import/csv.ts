import { Buffer } from 'node:buffer';
import { PRIOR_PAID_CSV_HEADER } from '../member-import/prior-paid-format';

export { PRIOR_PAID_CSV_HEADER } from '../member-import/prior-paid-format';

const MAX_RECORD_BYTES = 2 * 1024;
const MAX_CELL_BYTES = 1024;
const FORBIDDEN_CELL_TEXT = /[\p{Cc}\p{Bidi_Control}\u2028\u2029\uFEFF]/u;
const FORMULA_START = /^[=+@-]/u;

const headers = PRIOR_PAID_CSV_HEADER.split(',');
export const CSV_WIDTH = headers.length;
export const MAX_DATA_RECORDS = 2_000;

export function matchesPriorPaidHeader(text: string): boolean {
  return (text.startsWith('\uFEFF') ? text.slice(1) : text) === PRIOR_PAID_CSV_HEADER;
}

export type CsvCell = { value: string | null; nonblank: boolean };

/** Decode each physical line independently to report the line of an encoding failure. */
export function* physicalRecords(bytes: Uint8Array) {
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
  let start = 0;
  let line = 1;
  while (start < bytes.length) {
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
    line += 1;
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

type CsvFormat = Readonly<{ headers: readonly string[]; phoneColumn?: number }>;
const priorPaidFormat: CsvFormat = { headers };
const INTERNATIONAL_PHONE_TEXT = /^\+\d[\d ().-]*$/u;

function readCell(raw: string, phone: boolean): CsvCell {
  const trimmed = (raw.startsWith('"') ? raw.slice(1, -1) : raw).trim();
  const nonblank = trimmed.length > 0;
  if (
    Buffer.byteLength(raw) > MAX_CELL_BYTES ||
    FORBIDDEN_CELL_TEXT.test(raw) ||
    (FORMULA_START.test(trimmed) && !(phone && INTERNATIONAL_PHONE_TEXT.test(trimmed)))
  ) {
    return { value: null, nonblank };
  }
  return { value: trimmed.replaceAll('""', '"'), nonblank };
}

/** Count recognizable cells even when a record exceeds a row limit. */
export function readCsvRecord(
  record: string,
  byteLength: number,
  remainingCells: number,
  format: CsvFormat = priorPaidFormat
) {
  const width = format.headers.length;
  const withinRecordLimit = byteLength <= MAX_RECORD_BYTES;
  const cellSpans: [start: number, end: number][] = [];
  let cellCount = 0;
  for (let start = 0; start <= record.length;) {
    const end = cellEnd(record, start);
    if (end === -1) return { cellCount, cells: null };
    cellCount += 1;
    if (cellCount > remainingCells) return { cellCount, cells: null };
    if (withinRecordLimit && cellCount <= width) cellSpans.push([start, end]);
    start = end + 1;
  }

  if (!withinRecordLimit || cellCount !== width) return { cellCount, cells: null };

  const cells = cellSpans.map(([start, end], index) =>
    readCell(record.slice(start, end), index === format.phoneColumn)
  );
  if (cells.every(({ value }, index) => value === format.headers[index]))
    return { cellCount, cells: null };
  return { cellCount, cells };
}
