import { describe, expect, it } from 'vitest';
import { prepareGroups, submissionMac } from './evidence.server';
import { fixtureSheet } from './fixture.server';
import {
  installStore,
  listId,
  recordUpload,
  replaceAssignment,
  reset,
  schedule,
  setClock,
  setContent,
} from './portal-store.test-support';
import {
  at,
  context,
  DIRECT,
  entity,
  fixture,
  peer,
  scope,
  staff,
} from './portal-unit.test-support';
import { openStaffImportPortal } from './staff.server';

installStore();
const bytes = fixtureSheet(fixture, DIRECT);
const upload = { entity, bytes, predecessor: null };
const portal = () => openStaffImportPortal(context())!;

/** A verified request, previewed through the portal before anything was recorded. */
async function prepared() {
  const [group] = await prepareGroups(scope(), bytes, at);
  const file = scope().mac('file', bytes);
  setContent({ digest: group.digest, file });
  const preview = await portal().preview({ mode: 'new', ...upload });
  if (!preview.ok || preview.value.status !== 'eligible') throw new Error(JSON.stringify(preview));
  const { key, intent, proof } = preview.value;
  const retained = { ...upload, key, intent };
  /** The same file, committed by another call of `actor`. */
  const commit = (actor = staff, uploadKey = key) => {
    const mac = submissionMac({ ...scope(), actor }, uploadKey, file, [group], [null]);
    recordUpload({ by: actor, key: uploadKey, mac, outcome: 'submitted', reason: null });
  };
  return { retained, attempt: { ...retained, proof, verified: true }, commit };
}
const unknown = { ok: false, code: 'unknown' };
const recorded = {
  ok: true,
  value: {
    status: 'recorded',
    lists: [{ listId, recorded: 'submitted', current: 'pending' }],
    viewer: expect.any(String),
  },
};

describe('an assignment replaced between the reads of one staff request', () => {
  it('leaves a submission unknown that an identical request committed', async () => {
    const { attempt, commit } = await prepared();
    // The receipt read and the preflight pass; the other request commits before the command.
    schedule({
      3: () => {
        commit();
        replaceAssignment();
      },
    });
    expect(await portal().submit(attempt)).toEqual(unknown);
    expect(await portal().submit(attempt)).toEqual(unknown);
  });

  it('answers with the receipt while the same assignment still shows it', async () => {
    const { retained, attempt, commit } = await prepared();
    schedule({ 3: () => commit() });
    expect(await portal().submit(attempt)).toEqual(recorded);
    reset();
    schedule({ 2: () => commit() });
    expect(await portal().preview({ mode: 'renew', ...retained })).toEqual(recorded);
  });

  it('renews into unknown, not into the receipt of an earlier read', async () => {
    const { retained, commit } = await prepared();
    schedule({ 2: () => commit(), 3: replaceAssignment });
    expect(await portal().preview({ mode: 'renew', ...retained })).toEqual(unknown);
    expect(await portal().preview({ mode: 'renew', ...retained })).toEqual(unknown);
  });

  it.each([
    ['while the sheet is valid', at],
    ['after the sheet expired', new Date('2041-01-02T09:00:00Z')],
  ])(
    'answers a peer upload and an own hidden one identically in every operation %s',
    async (_name, now) => {
      const { retained, attempt, commit } = await prepared();
      const answers = async (recorder: string) => {
        reset();
        commit(recorder, recorder === peer ? 'another-key' : retained.key);
        replaceAssignment();
        setClock(now);
        return {
          list: JSON.stringify(await portal().list({ page: 1 })),
          preview: JSON.stringify(await portal().preview({ mode: 'new', ...upload })),
          renew: JSON.stringify(await portal().preview({ mode: 'renew', ...retained })),
          submit: JSON.stringify(await portal().submit(attempt)),
          outcome: JSON.stringify(await portal().outcome(retained)),
        };
      };
      const theirs = await answers(peer);
      expect(await answers(staff)).toEqual(theirs);
      expect([theirs.renew, theirs.submit]).toEqual(
        [unknown, unknown].map(item => JSON.stringify(item))
      );
    }
  );

  it('keeps the refusal while nothing is recorded', async () => {
    const { retained, attempt } = await prepared();
    replaceAssignment();
    const conflict = { ok: false, code: 'conflict' };
    expect(await portal().submit(attempt)).toEqual(conflict);
    expect(await portal().preview({ mode: 'renew', ...retained })).toEqual(conflict);
  });
});
