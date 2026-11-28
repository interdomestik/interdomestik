import { z } from 'zod';

import { normalizeRosterEmail } from '../sponsors/roster-crypto';

export type PriorPaidImportFieldCode =
  | 'ROW_SHAPE_INVALID'
  | 'NAME_INVALID'
  | 'MEMBER_TYPE_UNSUPPORTED'
  | 'EMAIL_REQUIRED'
  | 'EMAIL_INVALID'
  | 'COMPANY_CODE_REQUIRED'
  | 'COMPANY_FIELDS_FOR_INDIVIDUAL'
  | 'COMPANY_NOT_AVAILABLE'
  | 'PAID_UNTIL_INVALID'
  | 'PAID_UNTIL_PAST'
  | 'CONTRACT_PROOF_INVALID'
  | 'LANGUAGE_UNSUPPORTED';

type CompanyFields =
  | { memberType: 'individual'; companyCode: null; companyName: null }
  | { memberType: 'collective'; companyCode: string; companyName: string | null };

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

function readCompany(
  memberType: string | null,
  code: string | null,
  name: string | null,
  codes: PriorPaidImportFieldCode[]
): CompanyFields | null {
  if (memberType === 'individual') {
    if (code || name) codes.push('COMPANY_FIELDS_FOR_INDIVIDUAL');
    return { memberType, companyCode: null, companyName: null };
  }
  if (memberType !== 'collective') {
    if (memberType !== null) codes.push('MEMBER_TYPE_UNSUPPORTED');
    return null;
  }

  const companyName = name?.normalize('NFC') || null;
  if (companyName && [...companyName].length > 160 && !codes.includes('ROW_SHAPE_INVALID')) {
    codes.push('ROW_SHAPE_INVALID');
  }
  if (code === null) return null;
  if (code === '') {
    codes.push('COMPANY_CODE_REQUIRED');
    return null;
  }
  if (!COMPANY_CODE.test(code)) {
    codes.push('COMPANY_NOT_AVAILABLE');
    return null;
  }
  return { memberType, companyCode: code.toUpperCase(), companyName };
}

export function checkImportFields(line: number, cells: readonly (string | null)[], today: string) {
  const [first, last, mailbox, memberType, code, name, contractNumber, paidUntil, language] = cells;
  const codes: PriorPaidImportFieldCode[] = [];
  if (cells.includes(null)) codes.push('ROW_SHAPE_INVALID');

  const firstName = readName(first);
  const lastName = readName(last);
  if ((first !== null && !firstName) || (last !== null && !lastName)) codes.push('NAME_INVALID');
  const email = readEmail(mailbox, codes);
  const company = readCompany(memberType, code, name, codes);
  if (contractNumber !== null && !CONTRACT_NUMBER.test(contractNumber)) {
    codes.push('CONTRACT_PROOF_INVALID');
  }
  if (paidUntil !== null) {
    if (!civilDate.safeParse(paidUntil).success) codes.push('PAID_UNTIL_INVALID');
    else if (paidUntil < today) codes.push('PAID_UNTIL_PAST');
  }
  if (language !== null && language !== 'mk' && language !== 'sq') {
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
    (language === 'mk' || language === 'sq')
      ? { line, firstName, lastName, email, ...company, contractNumber, paidUntil, language }
      : null;
  return { email, row, codes };
}
