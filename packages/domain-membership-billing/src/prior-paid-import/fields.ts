import { z } from 'zod';

import { normalizeRosterEmail } from '../sponsors/roster-crypto';
import { isImportLanguage, type CsvCell } from './csv';

export type PriorPaidImportFieldCode =
  | 'ROW_SHAPE_INVALID'
  | 'NAME_INVALID'
  | 'MEMBER_TYPE_UNSUPPORTED'
  | 'EMAIL_REQUIRED'
  | 'EMAIL_INVALID'
  | 'COMPANY_CODE_REQUIRED'
  | 'COMPANY_FIELDS_FOR_INDIVIDUAL'
  | 'COMPANY_NAME_MISMATCH'
  | 'COMPANY_NOT_AVAILABLE'
  | 'PAID_UNTIL_INVALID'
  | 'PAID_UNTIL_PAST'
  | 'CONTRACT_PROOF_INVALID'
  | 'LANGUAGE_UNSUPPORTED';

type CompanyFields =
  | { memberType: 'individual'; companyCode: null; companyName: null }
  | { memberType: 'collective'; companyCode: string; companyName: string };

export type PriorPaidImportRow = Readonly<
  CompanyFields & {
    line: number;
    firstName: string;
    lastName: string;
    email: string;
    contractNumber: string;
    paidUntil: string;
    language: 'mk' | 'sq';
  }
>;

const DOT_ATOM_PART = /^[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+$/u;
const DNS_LABEL = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/u;
const COMPANY_CODE = /^[A-Za-z0-9_-]{1,32}$/u;
const CONTRACT_NUMBER = /^[A-Za-z0-9./_-]{1,64}$/u;
const civilDate = z.iso.date().refine(day => !day.startsWith('0000-'));

function readName(name: string | null): string | null {
  const normalized = name?.normalize('NFC');
  return normalized && [...normalized].length <= 80 ? normalized : null;
}

function readEmail(value: string | null, codes: PriorPaidImportFieldCode[]): string | null {
  if (value === null) return null;
  if (value === '') {
    codes.push('EMAIL_REQUIRED');
    return null;
  }
  const [local, domain, extra] = value.split('@');
  const labels = domain?.split('.');
  if (
    value.length <= 254 &&
    local.length <= 64 &&
    local.split('.').every(part => DOT_ATOM_PART.test(part)) &&
    extra === undefined &&
    labels &&
    labels.length >= 2 &&
    labels.every(label => DNS_LABEL.test(label))
  ) {
    return normalizeRosterEmail(value);
  }
  codes.push('EMAIL_INVALID');
  return null;
}

function readCompanyName(name: CsvCell, codes: PriorPaidImportFieldCode[]): string | null {
  if (!name.nonblank) {
    codes.push('COMPANY_NAME_MISMATCH');
    return null;
  }
  const companyName = name.value?.normalize('NFC') ?? null;
  if (companyName && [...companyName].length > 160 && !codes.includes('ROW_SHAPE_INVALID')) {
    codes.push('ROW_SHAPE_INVALID');
  }
  return companyName;
}

function readCompany(
  memberType: string | null,
  code: CsvCell,
  name: CsvCell,
  codes: PriorPaidImportFieldCode[]
): CompanyFields | null {
  if (memberType === 'individual') {
    if (code.nonblank || name.nonblank) codes.push('COMPANY_FIELDS_FOR_INDIVIDUAL');
    return { memberType, companyCode: null, companyName: null };
  }
  if (memberType !== 'collective') {
    if (memberType !== null) codes.push('MEMBER_TYPE_UNSUPPORTED');
    return null;
  }

  const companyName = readCompanyName(name, codes);
  if (code.value === null) return null;
  if (code.value === '') {
    codes.push('COMPANY_CODE_REQUIRED');
    return null;
  }
  if (!COMPANY_CODE.test(code.value)) {
    codes.push('COMPANY_NOT_AVAILABLE');
    return null;
  }
  return companyName === null
    ? null
    : { memberType, companyCode: code.value.toUpperCase(), companyName };
}

function checkPaidUntil(
  paidUntil: string | null,
  today: string,
  codes: PriorPaidImportFieldCode[]
) {
  if (paidUntil === null) return;
  if (!civilDate.safeParse(paidUntil).success) codes.push('PAID_UNTIL_INVALID');
  else if (paidUntil < today) codes.push('PAID_UNTIL_PAST');
}

export function checkImportFields(
  line: number,
  cells: readonly CsvCell[],
  today: string,
  wrongWidth: boolean
) {
  const [first, last, mailbox, memberType, code, name, contract, paidThrough, locale] = cells;
  const paidUntil = paidThrough?.value ?? null;
  const language = locale?.value ?? null;
  // On a wrong-width row the expected date or language confirms the later columns' alignment.
  if (wrongWidth && !isImportLanguage(language) && !civilDate.safeParse(paidUntil).success) {
    const codes: PriorPaidImportFieldCode[] = ['ROW_SHAPE_INVALID'];
    return { email: readEmail(mailbox?.value ?? null, codes), row: null, codes };
  }

  const { value: contractNumber } = contract;
  const codes: PriorPaidImportFieldCode[] = [];
  if (wrongWidth || cells.some(cell => cell.value === null)) codes.push('ROW_SHAPE_INVALID');

  const firstName = readName(first.value);
  const lastName = readName(last.value);
  if ((first.value !== null && !firstName) || (last.value !== null && !lastName)) {
    codes.push('NAME_INVALID');
  }
  const email = readEmail(mailbox.value, codes);
  const company = readCompany(memberType.value, code, name, codes);
  if (contractNumber !== null && !CONTRACT_NUMBER.test(contractNumber)) {
    codes.push('CONTRACT_PROOF_INVALID');
  }
  checkPaidUntil(paidUntil, today, codes);
  if (language !== null && !isImportLanguage(language)) {
    codes.push('LANGUAGE_UNSUPPORTED');
  }

  const row: PriorPaidImportRow | null =
    codes.length === 0 &&
    firstName &&
    lastName &&
    email &&
    company &&
    contractNumber &&
    paidUntil &&
    isImportLanguage(language)
      ? { line, firstName, lastName, email, ...company, contractNumber, paidUntil, language }
      : null;
  return { email, row, codes };
}
