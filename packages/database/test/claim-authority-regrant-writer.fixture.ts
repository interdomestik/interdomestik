import { randomUUID } from 'node:crypto';
import { actor, importDomain } from './claim-correspondence-domain.fixture';
import {
  documentInput,
  homeActor,
  homeTenant,
  insertClaim,
  insertDocument,
  past,
  type Connection,
} from './claim-correspondence.fixture';

type Outcome = { ok: true; authorityId: string } | { ok: false; code: string };
type Writer = {
  recordCaseAuthority: (session: unknown, authority: unknown, input: unknown) => Promise<Outcome>;
  revokeCaseAuthority: (session: unknown, authority: unknown, input: unknown) => Promise<Outcome>;
};

export async function regrantWriter(admin: Connection['admin']) {
  const writer = await importDomain<Writer>('/claims/case-authorities');
  const staff = actor(homeActor, 'staff', homeTenant, null);
  const grant = (claimId: string, documentId: string, extra: object = {}) =>
    writer.recordCaseAuthority(staff.session, staff.authority, {
      claimId,
      correlationId: randomUUID(),
      kind: 'recovery_agreement',
      evidenceDocumentId: documentId,
      version: 'v1',
      grantedAt: past,
      ...extra,
    });
  const revokeById = (claimId: string, authorityId: string) =>
    writer.revokeCaseAuthority(staff.session, staff.authority, { claimId, authorityId });
  const seed = async () => {
    const claim = await insertClaim(admin);
    const doc = await insertDocument(admin, documentInput(claim));
    return { claim, doc };
  };
  const rows = (claimId: string) =>
    admin<{ id: string; kind: string; revoked_at: Date | null }[]>`
      select id, kind, revoked_at from claim_authorities
      where claim_id = ${claimId} order by created_at, id`;
  const audits = (claimId: string) =>
    admin<{ entity_id: string; metadata: { claimId: string; kind: string } }[]>`
      select entity_id, metadata from audit_log
      where metadata->>'claimId' = ${claimId} and action = 'claim_authority.granted'
      order by created_at, id`;

  return { grant, revokeById, seed, rows, audits };
}
