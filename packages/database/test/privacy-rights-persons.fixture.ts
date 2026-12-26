// The persons seeded from here are synthetic (R-26). Both have rows in several tables that the
// procedure erases; a case compares the neighbour's rows before and after.
import type postgres from 'postgres';

import { runSequentially } from './in-order';

export const tenant = 'privacy-test-tenant';
export const otherTenant = 'privacy-test-other';
export const branch = 'privacy-test-branch';
export const staff = 'privacy-test-staff';
export const agent = 'privacy-test-agent';

export type Person = Readonly<{
  user: string;
  name: string;
  email: string;
  phone: string;
  case: string;
}>;
export const subject: Person = {
  user: 'privacy-test-subject',
  name: 'Synthetic Subjectperson',
  email: 'subject.person@example.invalid',
  phone: '+38970555001',
  case: 'privacy-test-case-subject',
};
export const neighbour: Person = {
  user: 'privacy-test-neighbour',
  name: 'Synthetic Neighbourperson',
  // The subject's address is a part of this one.
  email: 'othersubject.person@example.invalid',
  phone: '+38970555002',
  case: 'privacy-test-case-neighbour',
};

export type Row = Record<string, unknown>;

/** The provider's own table, with the columns that this fixture creates. */
export async function createStorage(admin: postgres.Sql) {
  await admin`create schema if not exists storage`;
  await admin`create table storage.objects (bucket_id text, name text)`;
}

export const insertRows = (
  admin: postgres.Sql | postgres.TransactionSql,
  rows: readonly [string, Row][]
) =>
  runSequentially(rows, async ([table, row]) => {
    await admin`insert into ${admin(table)} ${admin(row as never)}`;
  });
