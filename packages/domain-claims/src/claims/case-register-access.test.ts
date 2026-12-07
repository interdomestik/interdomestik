import {
  actorId,
  admitted,
  authority,
  branchId,
  caller,
  caseFieldsInput,
  claimId,
  db,
  followUpInput,
  grantInput,
  ids,
  inboundInput,
  occurredAt,
  outboundInput,
  queryJoin,
  queryWhere,
  tenantId,
} from './case-register.test-support';
import { describe, expect, it } from 'vitest';
import { listCaseAuthorities, recordCaseAuthority, revokeCaseAuthority } from './case-authorities';
import {
  recordInboundCorrespondence,
  recordOutboundCorrespondence,
  setCorrespondenceFollowUp,
} from './correspondence';
import {
  getClaimCorrespondenceSummary,
  listClaimCorrespondence,
  listRegisterCitationNames,
} from './correspondence-read';
import { getGreenCardCaseFields, updateGreenCardCaseFields } from './green-card-case-fields';
import { normalizeRegisterInput } from './case-register-access';
import { listReceivedDocumentOptions } from './received-document-picker';

const writes = [
  [recordCaseAuthority, grantInput],
  [revokeCaseAuthority, { claimId, authorityId: ids.recovery }],
  [recordOutboundCorrespondence, outboundInput],
  [recordInboundCorrespondence, inboundInput],
  [setCorrespondenceFollowUp, followUpInput],
  [updateGreenCardCaseFields, caseFieldsInput],
] as const;
const fullReads = [listCaseAuthorities, listClaimCorrespondence, getGreenCardCaseFields] as const;
const listPage = { claimId, page: 1, perPage: 20 };
const readInput = (read: (typeof fullReads)[number]) =>
  read === listClaimCorrespondence ? listPage : { claimId };
const commands = [...writes, ...fullReads.map(read => [read, readInput(read)] as const)] as const;
const forbidden = { ok: false, code: 'forbidden' };

it('normalizes only UUIDs and editable display text while preserving opaque IDs', () => {
  const input = {
    claimId: ' case-1 ',
    documentId: ' document-1 ',
    evidenceDocumentId: ' document-1 ',
    sharedDocumentIds: ['document-1', ' document-1 '],
    correlationId: 'ABCDEF12-1234-4234-8234-ABCDEFABCDEF',
    partyOrganisation: ' Example insurer ',
    insuranceProofReference: ' Reference ',
  };
  expect(normalizeRegisterInput(input)).toEqual({
    ...input,
    correlationId: input.correlationId.toLowerCase(),
    partyOrganisation: 'Example insurer',
    insuranceProofReference: 'Reference',
  });
});

it('pushes durable-grant activity filters into SQL and checks each returned grant', async () => {
  const claim = { caseLifecycleState: 'submitted', staffId: 'assigned-staff', userId: 'member' };
  const grant = { accessTenantId: tenantId, actorId, caseId: claimId };
  db.results = [
    admitted,
    [
      { id: 'evidence', name: 'Evidence.pdf', uploadedBy: 'member', category: 'evidence', claim },
      { id: 'legal', name: 'Legal.pdf', uploadedBy: 'member', category: 'legal', claim },
    ],
    [
      { ...grant, documentClasses: ['evidence'], revokedAt: null, expiresAt: null },
      {
        ...grant,
        documentClasses: ['legal'],
        revokedAt: null,
        expiresAt: new Date('2000-01-01T00:00:00Z'),
      },
    ],
  ];

  expect(
    await listRegisterCitationNames(caller(), authority, {
      claimId,
      documentIds: ['evidence', 'legal'],
    })
  ).toEqual({ ok: true, documents: [{ id: 'evidence', name: 'Evidence.pdf' }] });

  const { sql } = queryWhere(2);
  expect(sql).toContain('"case_scoped_access_grants"."revoked_at" is null');
  expect(sql).toContain(
    '("case_scoped_access_grants"."expires_at" is null or "case_scoped_access_grants"."expires_at" > $4)'
  );
});

describe('register admission', () => {
  it.each(commands)(
    '%s denies missing sessions, foreign cases and injected context',
    async (command, input) => {
      const session = caller();
      expect(await command(null, authority, input)).toEqual(forbidden);
      expect(await command(session, null, input)).toEqual(forbidden);
      for (const injected of [
        { tenantId },
        { recordedByStaffId: actorId },
        { sharingAttestedAt: occurredAt },
      ]) {
        expect(await command(session, authority, { ...input, ...injected })).toEqual({
          ok: false,
          code: 'invalid',
        });
      }
      expect(db.transaction).not.toHaveBeenCalled();
      db.results = [[]];
      expect(await command(session, authority, input)).toEqual(forbidden);
      const where = queryWhere(0);
      expect(where.params).toEqual(expect.arrayContaining([tenantId, claimId, branchId, 'draft']));
      expect(db.statements).toHaveLength(1);
    }
  );

  it.each(writes)(
    '%s allows writes only for in-scope assigned staff and home administrators',
    async (command, input) => {
      for (const role of [
        'member',
        'agent',
        'branch_manager',
        'auditor',
        'global_support',
        'super_admin',
      ]) {
        expect(await command(caller(role), authority, input)).toEqual(forbidden);
      }
      expect(db.transaction).not.toHaveBeenCalled();
      db.results = [[]];
      expect(await command(caller(), authority, input)).toEqual(forbidden);
      expect(db.statements[0].lock).toBe('update');
      expect(queryWhere(0).sql).toContain('"claim"."staffId" =');
      expect(queryWhere(0).params).toContain(actorId);
    }
  );

  it.each(fullReads)(
    '%s exposes full content only to scoped staff and home administrators',
    async read => {
      for (const role of ['member', 'agent', 'branch_manager', 'auditor', 'global_support']) {
        expect(await read(caller(role), authority, readInput(read) as never)).toEqual(forbidden);
      }
      expect(db.transaction).not.toHaveBeenCalled();
      expect(
        await read(
          caller('super_admin', null, { tenantId: 'foreign', accessTenantId: 'foreign' }),
          authority,
          { claimId }
        )
      ).toEqual(forbidden);
      expect(
        await read(caller('staff', branchId, { accessTenantId: 'foreign' }), authority, { claimId })
      ).toEqual(forbidden);
      expect(db.transaction).not.toHaveBeenCalled();
    }
  );

  // Mirrors the full-content subset of admin claim visibility and exercises the staff query scope.
  it.each(['admin', 'tenant_admin', 'super_admin', 'staff'])(
    'admits a home %s to an empty register',
    async role => {
      db.results = [admitted, [{ total: 0 }], []];
      expect(await listClaimCorrespondence(caller(role), authority, listPage)).toEqual({
        ok: true,
        page: 1,
        perPage: 20,
        total: 0,
        entries: [],
        replyParents: [],
      });
      const where = queryWhere(0);
      expect(where.params).toEqual(expect.arrayContaining([tenantId, claimId, 'draft']));
      expect(where.params.includes(branchId)).toBe(role === 'staff');
    }
  );

  it('checks the session principal and authority purpose before entering the register', async () => {
    const nonSession = caller('staff', branchId, { purpose: 'claim-home-read' });
    expect(await listClaimCorrespondence(nonSession, authority, listPage)).toEqual(forbidden);
    const stale = caller();
    expect(
      await listClaimCorrespondence(
        { user: { ...stale.user, branchId: 'foreign' } },
        authority,
        listPage
      )
    ).toEqual(forbidden);
    expect(db.transaction).not.toHaveBeenCalled();
  });

  it('denies citation names before reading documents from a case outside the staff scope', async () => {
    db.results = [[]];

    await expect(
      listRegisterCitationNames(caller(), authority, { claimId, documentIds: ['cited-document'] })
    ).resolves.toEqual(forbidden);

    expect(db.statements).toHaveLength(1);
    expect(queryWhere(0).params).toEqual(expect.arrayContaining([tenantId, claimId, branchId]));
  });

  it.each(['tenant_admin', 'super_admin'])(
    'refuses a home %s at the staff-only received document picker',
    async role => {
      await expect(
        listReceivedDocumentOptions(caller(role), authority, { claimId })
      ).resolves.toEqual(forbidden);
      expect(db.transaction).not.toHaveBeenCalled();
    }
  );

  it('refuses received document lookups with foreign access authority or injected scope', async () => {
    const foreign = caller('staff', branchId, { accessTenantId: 'foreign' });
    expect(await listReceivedDocumentOptions(foreign, authority, { claimId })).toEqual(forbidden);
    expect(
      await listReceivedDocumentOptions(caller(), authority, { claimId, tenantId: 'foreign' })
    ).toEqual({ ok: false, code: 'invalid' });
    expect(db.transaction).not.toHaveBeenCalled();
  });

  it('stops before the document query when the case is out of staff scope', async () => {
    db.results = [[]];

    expect(await listReceivedDocumentOptions(caller(), authority, { claimId })).toEqual(forbidden);
    expect(db.statements).toHaveLength(1);
    expect(queryWhere(0).params).toEqual(
      expect.arrayContaining([tenantId, claimId, branchId, actorId])
    );
  });

  it('binds the received document page to the case, tenant, and stored provenance', async () => {
    const documents = [{ id: 'doc-b', name: 'Receipt.pdf' }];
    db.results = [admitted, documents];

    expect(
      await listReceivedDocumentOptions(caller(), authority, { claimId, after: 'doc-a' })
    ).toEqual({ ok: true, documents, nextCursor: undefined });
    expect(db.transaction).toHaveBeenCalledExactlyOnceWith(authority, expect.any(Function));
    expect(db.statements).toHaveLength(2);
    expect(queryWhere(1).params).toEqual([tenantId, claimId, 'doc-a']);
    expect(queryWhere(1).sql).toContain('public.claim_document_provenance_ok(');
    const { sql } = queryJoin(1);
    for (const column of ['tenant_id', 'claim_id', 'bucket', 'file_path']) {
      expect(sql).toContain(
        `"claim_documents"."${column}" = "claim_inbound_upload_decisions"."${column}"`
      );
    }
    expect(sql).toContain(
      '"claim_documents"."id" = "claim_inbound_upload_decisions"."document_id"'
    );
  });

  it('branch summary checks scope before reading dates and serializes only the permitted keys', async () => {
    expect(
      await getClaimCorrespondenceSummary(caller('branch_manager', null), authority, { claimId })
    ).toEqual(forbidden);
    expect(await getClaimCorrespondenceSummary(caller(), authority, { claimId })).toEqual(
      forbidden
    );
    expect(db.transaction).not.toHaveBeenCalled();
    const manager = caller('branch_manager');
    db.results = [[]];
    expect(await getClaimCorrespondenceSummary(manager, authority, { claimId })).toEqual(forbidden);
    expect(queryWhere(0).params).toEqual(
      expect.arrayContaining([tenantId, claimId, branchId, 'draft'])
    );
    expect(db.statements).toHaveLength(1);
    db.results = [admitted, [{ total: 1 }], [{ occurredAt: new Date(occurredAt) }]];
    expect(await getClaimCorrespondenceSummary(manager, authority, { claimId })).toEqual({
      ok: true,
      summary: { total: 1, dates: [occurredAt] },
    });
  });
});
