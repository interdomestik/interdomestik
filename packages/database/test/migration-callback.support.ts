import assert from 'node:assert/strict';

import type { MigrationCorpusCapability } from '../src/migration-corpus-capability';
import type { CallbackSourceOps, MigrationReader } from '../src/migration-callback-plan-contracts';
import {
  CALLBACK_SOURCE_OPS,
  verifyMigrationCallbackSources,
} from '../src/migration-callback-source-verifier';
import { frozenMigrationModules } from './migration-frozen-corpus.support';

export type ReaderEntry = {
  bps: boolean;
  folderMillis: number;
  hash: string;
  sql: string[];
  [key: symbol]: unknown;
};

export async function authenticCorpus(): Promise<MigrationCorpusCapability> {
  const { corpus } = await frozenMigrationModules();
  const result = await corpus.verifyCanonicalMigrationCorpus();
  assert.equal(result.ok, true);
  if (!result.ok) throw new Error('canonical corpus unavailable');
  return result.capability;
}

export async function canonicalReader(): Promise<MigrationReader> {
  const binding = await verifyMigrationCallbackSources();
  assert.ok(binding.reader);
  return binding.reader;
}

export async function canonicalReaderResult(): Promise<ReaderEntry[]> {
  const { root } = await frozenMigrationModules();
  const reader = await canonicalReader();
  return reader({ migrationsFolder: root }) as ReaderEntry[];
}

export function copyReaderResult(entries: ReaderEntry[]): ReaderEntry[] {
  return entries.map(entry => ({
    bps: entry.bps,
    folderMillis: entry.folderMillis,
    hash: entry.hash,
    sql: [...entry.sql],
  }));
}

export function sourceOps(overrides: Partial<CallbackSourceOps>): Readonly<CallbackSourceOps> {
  return Object.freeze({ ...CALLBACK_SOURCE_OPS, ...overrides });
}

export async function callbackCode<T>(task: () => T | Promise<T>): Promise<string> {
  try {
    await task();
  } catch (error) {
    return (error as { code?: string }).code ?? 'UNKNOWN';
  }
  return 'NO_ERROR';
}
