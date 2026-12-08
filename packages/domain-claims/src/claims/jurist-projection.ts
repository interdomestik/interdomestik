import type { TenantAuthority } from '@interdomestik/database/tenant-authority';
import type { ClaimStatus } from '@interdomestik/database/constants';

/** Dormant D1 contract. Its assignment source and implementation exist only in test support. */
export type JuristCaseSummary = Readonly<{
  reference: string;
  phase: Exclude<ClaimStatus, 'draft'>;
  phaseChangedAt: string | null;
}>;

export type JuristCorrespondenceMetadata = Readonly<{
  direction: 'inbound' | 'outbound';
  channel: 'email' | 'post' | 'phone' | 'portal' | 'other';
  partyKind: 'insurer' | 'bureau' | 'other';
  occurredAt: string;
}>;

export type JuristCaseDetail = JuristCaseSummary &
  Readonly<{
    correspondence: readonly JuristCorrespondenceMetadata[];
    correspondenceTruncated: boolean;
  }>;

export type JuristProjectionResult<T> =
  | Readonly<{ ok: true; value: T }>
  | Readonly<{ ok: false; code: 'forbidden' | 'invalid' | 'not_found' | 'unavailable' }>;

export type JuristCasePage = Readonly<{
  cases: readonly JuristCaseSummary[];
  total: number;
  next: string | null;
}>;

export interface JuristCaseReader {
  list(
    authority: TenantAuthority,
    query: Readonly<{ limit: number; after?: string }>
  ): Promise<JuristProjectionResult<JuristCasePage>>;
  detail(
    authority: TenantAuthority,
    query: Readonly<{ reference: string }>
  ): Promise<JuristProjectionResult<JuristCaseDetail>>;
}
