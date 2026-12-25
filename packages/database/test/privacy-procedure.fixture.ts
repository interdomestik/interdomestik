import assert from 'node:assert/strict';
import type postgres from 'postgres';

import { procedureBlock, subject, tenant } from './privacy-rights.fixture';

type Tx = postgres.TransactionSql;
type Leftover = Readonly<{ table_name: string; column_name: string }>;

const undo = new Error('Undo this rehearsal');

export const request = {
  REQUEST_ID: 'synthetic-request-1',
  TENANT_ID: tenant,
  USER_ID: subject.user,
  EMAIL: subject.email,
};
export type RequestValues = Partial<typeof request>;

/** The document opens its own transaction; here the test's transaction takes its place. */
export const open = (values: RequestValues = {}) =>
  procedureBlock('open', { ...request, ...values }).replace(/^begin;\n/u, '');

export async function erase(tx: Tx, cases: string, values: RequestValues = {}) {
  await tx.unsafe(open(values));
  await tx.unsafe(procedureBlock('stop', { CASE_IDS: cases }));
  await tx.unsafe(procedureBlock('erase-account'));
  await tx.unsafe(procedureBlock('erase-cases'));
  await tx.unsafe(procedureBlock('record'));
}

export async function search(tx: Tx) {
  await tx.unsafe(procedureBlock('search'));
  const rows = await tx<
    Leftover[]
  >`select table_name, column_name from privacy_leftover order by 1, 2`;
  return rows.map(({ table_name, column_name }) => `${table_name}.${column_name}`);
}

export async function undone(admin: postgres.Sql, work: (tx: Tx) => Promise<void>) {
  await assert.rejects(
    admin.begin(async tx => {
      await work(tx);
      throw undo;
    }),
    error => error === undo
  );
}
