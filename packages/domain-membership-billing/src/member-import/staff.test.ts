import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fixtureSheet } from './fixture.server';
import {
  at,
  authorityOf,
  code,
  context,
  DIRECT,
  entity,
  fixture,
  installPortalEnvironment,
  live,
  peer,
  request,
  staff,
  tenant,
} from './portal-unit.test-support';
import { Refusal } from './protocol.server';
import { openStaffImportPortal } from './staff.server';

const mocks = vi.hoisted(() => ({
  readRecorded: vi.fn(),
  evaluateUpload: vi.fn(),
  readStaffImports: vi.fn(),
  execute: vi.fn(),
}));
vi.mock('./portal-reads.server', () => ({
  readRecorded: mocks.readRecorded,
  evaluateUpload: mocks.evaluateUpload,
  readStaffImports: mocks.readStaffImports,
}));
vi.mock('./commands.server', async importOriginal => ({
  ...(await importOriginal<typeof import('./commands.server')>()),
  executeImport: mocks.execute,
}));

installPortalEnvironment();
beforeEach(() => {
  mocks.readRecorded.mockResolvedValue(null);
});

describe('staff portal operations', () => {
  const bytes = fixtureSheet(fixture, DIRECT);
  const shown = [{ digest: 'd', previous: null, assignmentId: 'assignment-0', capacity: null }];
  const list = {
    listId: 'list-1',
    digest: 'secret-digest',
    recorded: 'submitted',
    current: 'pending',
  };
  const group = { position: 1, rowCount: 1, label: { kind: 'direct' } };
  const evaluated = (patch = {}) => ({ status: 'eligible', at, shown, groups: [group], ...patch });
  const portal = (session?: string, authority = authorityOf()) =>
    openStaffImportPortal(context(session, authority))!;

  async function issued() {
    mocks.evaluateUpload.mockResolvedValueOnce(evaluated());
    const result = await portal().preview({ mode: 'new', entity, bytes, predecessor: null });
    if (!result.ok || result.value.status !== 'eligible') throw new Error('expected eligible');
    const { key, intent, proof } = result.value;
    return { retained: { entity, bytes, predecessor: null, key, intent }, proof };
  }

  it('issues a key only for a complete eligible preview and returns no server-side fact', async () => {
    const { retained, proof } = await issued();
    expect(retained.key).toMatch(/^[0-9a-f-]{36}$/u);
    expect(JSON.stringify([retained.intent, proof])).not.toMatch(/assignment|session|secret/u);
    mocks.evaluateUpload.mockRejectedValueOnce(new Refusal('import_unavailable'));
    expect(await portal().preview({ mode: 'new', entity, bytes, predecessor: null })).toEqual({
      ok: false,
      code: 'import_unavailable',
    });
    const format = { status: 'format', preview: { ok: false, lines: [] } };
    mocks.evaluateUpload.mockResolvedValueOnce(format);
    expect(await portal().preview({ mode: 'new', entity, bytes, predecessor: null })).toEqual({
      ok: true,
      value: format,
    });
    expect(mocks.execute).not.toHaveBeenCalled();
  });

  it('recovers an exact receipt for all three callers without evidence, proof or a write', async () => {
    const { retained } = await issued();
    mocks.evaluateUpload.mockClear();
    mocks.readRecorded.mockResolvedValue([{ ...list, current: 'approved' }]);
    const expired = `1.${'a'.repeat(64)}`;
    const answers = [
      await portal().outcome(retained),
      await portal().preview({ mode: 'renew', ...retained }),
      await portal().submit({ ...retained, proof: expired, verified: true }),
    ];
    for (const answer of answers)
      expect(answer).toEqual({
        ok: true,
        value: {
          status: 'recorded',
          lists: [{ listId: 'list-1', recorded: 'submitted', current: 'approved' }],
        },
      });
    expect(mocks.evaluateUpload).not.toHaveBeenCalled();
    expect(mocks.execute).not.toHaveBeenCalled();
  });

  it('refuses a changed request, another session and another actor before any receipt read', async () => {
    const { retained } = await issued();
    const changed = { ...retained, bytes: fixtureSheet(fixture, DIRECT + 1) };
    expect(await portal().outcome(changed)).toEqual({ ok: false, code: 'conflict' });
    expect(await portal().outcome({ ...retained, predecessor: 'list-9' })).toMatchObject({
      code: 'conflict',
    });
    expect(await portal('session-b').outcome(retained)).toMatchObject({ code: 'conflict' });
    expect(await portal('session-a', authorityOf(peer)).outcome(retained)).toMatchObject({
      code: 'conflict',
    });
    expect(mocks.readRecorded).not.toHaveBeenCalled();
  });

  it('never reads an absent, incomplete or failed lookup as a rollback', async () => {
    const { retained } = await issued();
    expect(await portal().outcome(retained)).toEqual({ ok: true, value: { status: 'unknown' } });
    for (const failure of [new Error('connection lost'), new Refusal('conflict')]) {
      mocks.readRecorded.mockRejectedValueOnce(failure);
      expect(await portal().outcome(retained)).toEqual({ ok: false, code: 'unknown' });
    }
    mocks.readRecorded.mockRejectedValueOnce(new Refusal('forbidden'));
    expect(await portal().outcome(retained)).toEqual({ ok: false, code: 'forbidden' });
  });

  it('returns exactly the browser projection of an eligible preview', async () => {
    // Server-side facts of the evaluation sit next to every projected field.
    mocks.evaluateUpload.mockResolvedValueOnce(
      evaluated({
        tenant,
        actor: staff,
        shown: [{ ...shown[0], capacity: 7 }],
        groups: [{ ...group, digest: 'secret-digest', assignmentId: 'assignment-0' }],
      })
    );
    const answer = await portal().preview({ mode: 'new', entity, bytes, predecessor: null });
    expect(answer).toStrictEqual({
      ok: true,
      value: {
        status: 'eligible',
        key: expect.stringMatching(/^[0-9a-f-]{36}$/u),
        intent: expect.stringMatching(/^[0-9a-f]{64}\.[0-9a-f]{64}$/u),
        proof: expect.stringMatching(/^\d+\.[0-9a-f]{64}$/u),
        expiresAt: at.getTime() + 10 * 60_000,
        groups: [group],
      },
    });
  });

  it('requires a fresh proof for a new effect and renews it under the original key', async () => {
    const { retained } = await issued();
    const expired = `1.${'a'.repeat(64)}`;
    mocks.evaluateUpload.mockResolvedValue(evaluated());
    expect(await portal().submit({ ...retained, proof: expired, verified: true })).toEqual({
      ok: false,
      code: 'stale',
    });
    expect(mocks.execute).not.toHaveBeenCalled();

    const renewed = await portal().preview({ mode: 'renew', ...retained });
    if (!renewed.ok || renewed.value.status !== 'eligible') throw new Error('expected eligible');
    expect(renewed.value).toMatchObject({ key: retained.key, intent: retained.intent });
    mocks.execute.mockResolvedValue({ ok: true, lists: [list] });
    mocks.readRecorded.mockResolvedValueOnce(null).mockResolvedValueOnce([list]);
    expect(
      await portal().submit({ ...retained, proof: renewed.value.proof, verified: true })
    ).toMatchObject({ ok: true, value: { status: 'recorded' } });
    expect(mocks.execute).toHaveBeenCalledOnce();
    expect(mocks.execute.mock.calls[0][2]).toMatchObject({
      operation: 'submit',
      key: retained.key,
      predecessors: [null],
    });
  });

  it('prefers a receipt that lands while renewal finds the sheet expired', async () => {
    const { retained } = await issued();
    mocks.evaluateUpload.mockResolvedValue({ status: 'format', preview: { ok: false, lines: [] } });
    mocks.readRecorded.mockResolvedValueOnce(null).mockResolvedValueOnce([list]);
    expect(await portal().preview({ mode: 'renew', ...retained })).toMatchObject({
      value: { status: 'recorded' },
    });
  });

  it('refuses renewal when current evidence no longer matches the immutable intent', async () => {
    const { retained } = await issued();
    mocks.evaluateUpload.mockResolvedValue(
      evaluated({ shown: [{ ...shown[0], assignmentId: 'replacement' }] })
    );
    expect(await portal().preview({ mode: 'renew', ...retained })).toEqual({
      ok: false,
      code: 'conflict',
    });
  });

  it('reports an ambiguous attempt as unknown, and a receipt found afterwards as recorded', async () => {
    const { retained, proof } = await issued();
    mocks.evaluateUpload.mockResolvedValue(evaluated());
    mocks.execute.mockResolvedValue({ ok: false, code: 'import_unavailable' });
    const attempt = { ...retained, proof, verified: true };
    expect(await portal().submit(attempt)).toEqual({ ok: false, code: 'unknown' });
    mocks.readRecorded.mockResolvedValueOnce(null).mockResolvedValueOnce([list]);
    expect(await portal().submit(attempt)).toMatchObject({ value: { status: 'recorded' } });
    mocks.readRecorded.mockReset();
    mocks.readRecorded.mockResolvedValueOnce(null).mockRejectedValueOnce(new Error('lost'));
    mocks.execute.mockResolvedValue({ ok: false, code: 'conflict' });
    expect(await portal().submit(attempt)).toEqual({ ok: false, code: 'unknown' });
  });

  const earlier = (own: boolean) => ({
    status: 'existing_upload',
    own,
    lists: own ? [] : [list],
  });

  it('reports a committed attempt with a hidden receipt as unknown, never as an earlier upload', async () => {
    const { retained, proof } = await issued();
    const attempt = { ...retained, proof, verified: true };
    const unknown = { ok: false, code: 'unknown' };
    mocks.execute.mockResolvedValue({ ok: true, lists: [list] });
    // S2a committed, then the assignment ended before the receipt was read. Afterwards the list is
    // this key's own, the content reads as new, or the check itself is refused.
    for (const afterwards of [
      () => Promise.resolve(earlier(true)),
      () => Promise.resolve(evaluated()),
      () => Promise.reject(new Refusal('forbidden')),
    ]) {
      mocks.evaluateUpload.mockResolvedValueOnce(evaluated()).mockImplementationOnce(afterwards);
      expect(await portal().submit(attempt)).toEqual(unknown);
    }
    mocks.evaluateUpload.mockResolvedValueOnce(evaluated());
    mocks.readRecorded.mockResolvedValueOnce(null).mockRejectedValueOnce(new Refusal('forbidden'));
    expect(await portal().submit(attempt)).toEqual(unknown);
    // The same refused read after an ambiguous write.
    mocks.execute.mockResolvedValueOnce({ ok: false, code: 'import_unavailable' });
    mocks.evaluateUpload.mockResolvedValueOnce(evaluated());
    mocks.readRecorded.mockResolvedValueOnce(null).mockRejectedValueOnce(new Refusal('forbidden'));
    expect(await portal().submit(attempt)).toEqual(unknown);
    expect(mocks.execute).toHaveBeenCalledTimes(5);

    // The next submit and the renewal meet the committed list before any new write.
    mocks.evaluateUpload.mockResolvedValue(earlier(true));
    expect(await portal().submit(attempt)).toEqual(unknown);
    expect(await portal().preview({ mode: 'renew', ...retained })).toEqual(unknown);
    expect(mocks.execute).toHaveBeenCalledTimes(5);
  });

  it('separates an earlier upload under another key from the attempted key', async () => {
    const { retained, proof } = await issued();
    mocks.evaluateUpload.mockResolvedValueOnce(evaluated()).mockResolvedValueOnce(earlier(false));
    mocks.execute.mockResolvedValue({ ok: true, lists: [list] });
    expect(await portal().submit({ ...retained, proof, verified: true })).toEqual({
      ok: true,
      value: {
        status: 'existing_upload',
        lists: [{ listId: 'list-1', recorded: 'submitted', current: 'pending' }],
      },
    });
  });

  it('requires explicit self-verification and rejects injected fields', async () => {
    const { retained, proof } = await issued();
    for (const input of [
      { ...retained, proof },
      { ...retained, proof, verified: false },
      { ...retained, proof, verified: true, actor: peer },
      { ...retained, proof, verified: true, tenant },
      { ...retained, proof, verified: true, assignmentId: 'a' },
    ])
      expect(await portal().submit(input)).toEqual({ ok: false, code: 'invalid' });
    expect(mocks.execute).not.toHaveBeenCalled();
  });

  it.each([
    ['another role', () => portal('session-a', authorityOf(staff, 'tenant_admin'))],
    ['no live session identifier', () => portal(' ')],
  ])('refuses %s before any database read', async (_name, build) => {
    const input = { mode: 'new', entity, bytes, predecessor: null };
    expect(await build().preview(input)).toEqual({ ok: false, code: 'forbidden' });
    expect(await build().list({ page: 1 })).toEqual({ ok: false, code: 'forbidden' });
    expect(mocks.evaluateUpload).not.toHaveBeenCalled();
    expect(mocks.readStaffImports).not.toHaveBeenCalled();
  });

  it('refuses a dead session, an inactive tenant and an entity outside the fixture', async () => {
    const input = { mode: 'new', entity, bytes, predecessor: null };
    for (const fact of [
      null,
      { tenantId: tenant, tenantActive: false, sessionActive: true },
      { tenantId: tenant, tenantActive: true, sessionActive: false },
      { tenantId: 'tenant_mk', tenantActive: true, sessionActive: true },
    ]) {
      live.mockResolvedValue(fact);
      expect(await portal().preview(input)).toEqual({ ok: false, code: 'forbidden' });
    }
    expect(await portal().preview({ ...input, entity: 'other' })).toEqual({
      ok: false,
      code: 'forbidden',
    });
    expect(mocks.evaluateUpload).not.toHaveBeenCalled();
  });
});
