import { parsePriorPaidImportCsv } from '@interdomestik/domain-membership-billing/prior-paid-import';

export const HEADER =
  'first_name,last_name,email,member_type,company_code,company_name,contract_number,paid_until,language';
export const AS_OF = Date.parse('2026-06-14T22:00:00.000Z');
export const encode = (text: string) => new TextEncoder().encode(text);

const baseline = {
  firstName: 'Synthetic',
  lastName: 'Member',
  email: 'fixture@example.test',
  memberType: 'individual',
  companyCode: '',
  companyName: '',
  contractNumber: '000A/01_2-3.4',
  paidUntil: '2026-06-15',
  language: 'mk',
};

export function record(overrides: Partial<typeof baseline> = {}): string {
  return Object.values({ ...baseline, ...overrides }).join(',');
}

export function parseRows(...rows: string[]) {
  return parsePriorPaidImportCsv(encode([HEADER, ...rows].join('\n')), AS_OF);
}
