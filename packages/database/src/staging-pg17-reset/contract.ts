import { sha256 } from '../release-migration-journal';

export const runtimeRole = 'interdomestik_runtime_rls';
export const executor = 'postgres';
export const scratchPrefix = 'interdomestik_a1_pg17';
export const markerPattern = /^[0-9a-f]{48}$/u;
export const shaPattern = /^[0-9a-f]{40}$/u;

export type ResetCode =
  | 'ABORTED'
  | 'BINDING_REFUSED'
  | 'DISPOSABLE_REFUSED'
  | 'SESSION_REFUSED'
  | 'LOCK_REFUSED'
  | 'CATALOG_DRIFT'
  | 'DEPENDENCY_REFUSED'
  | 'DATA_DRIFT'
  | 'VISIBILITY_REFUSED'
  | 'PROVENANCE_PRIVILEGE_DENIED'
  | 'PROVENANCE_READ_FAILED'
  | 'AUTHORITY_REFUSED'
  | 'LEDGER_DRIFT'
  | 'PRESERVATION_DRIFT'
  | 'EXECUTION_FAILED'
  | 'COMMIT_UNCERTAIN'
  | 'CLEANUP_FAILED';

export class ResetFault extends Error {
  constructor(readonly code: ResetCode) {
    super('A1_RESET_' + code);
  }
}

export function refuse(code: ResetCode): never {
  throw new ResetFault(code);
}

export function checkAbort(signal: AbortSignal) {
  if (signal.aborted) refuse('ABORTED');
}

export const seal = (value: unknown) => sha256(JSON.stringify(value));

export type ResetBinding = Readonly<{ ref: string; sha: string }>;
export type ResetEvidence = Readonly<{
  tables: string;
  catalog: string;
  closure: string;
  authority: string;
  preserved: string;
  data: string;
  ledger: string;
}>;

export type ResetApproval = Readonly<{
  binding: ResetBinding;
  marker: string;
  databaseOid: string;
  ledgerCount: number;
  evidence: ResetEvidence;
}>;

export type ResetPhase = 'dropped' | 'replaying' | 'verified';
