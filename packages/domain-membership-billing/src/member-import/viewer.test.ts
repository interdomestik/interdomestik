// @vitest-environment node
import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  admin,
  approve,
  decided,
  effect,
  installReviewMocks,
  issued,
  locked,
  mocks,
  portal as reviewPortal,
  target,
  view,
} from './review-unit.test-support';
import { fixtureSheet } from './fixture.server';
import {
  at,
  authorityOf,
  context,
  DIRECT,
  entity,
  fixture,
  live,
  mac,
  peer,
  staff,
} from './portal-unit.test-support';
import type { StaffImportResult } from './staff-contract.server';
import { openStaffImportPortal } from './staff.server';

// The viewer tag of every successful portal answer. Database reads and the S2a command are mocked.
const reads = vi.hoisted(() => ({
  evaluateUpload: vi.fn(),
  readRecorded: vi.fn(),
  readStaffImports: vi.fn(),
}));
vi.mock('./portal-reads.server', () => ({
  evaluateUpload: reads.evaluateUpload,
  readRecorded: reads.readRecorded,
}));
vi.mock('./staff-lists.server', () => ({ readStaffImports: reads.readStaffImports }));

installReviewMocks();

const history = { entities: fixture.entities, submissions: [], hasMore: false };
const shown = [{ digest: 'd', previous: null, assignmentId: 'assignment-0', capacity: null }];
const eligible = {
  status: 'eligible',
  at,
  shown,
  groups: [{ position: 1, rowCount: 1, label: { kind: 'direct' } }],
};
const format = { status: 'format', preview: { ok: false, lines: [] } };
const list = { listId: 'list-1', digest: 'd', recorded: 'submitted', current: 'pending' };
const existing = { status: 'existing_upload', own: false, lists: [list] };
const queues = { assigned: true, pending: [], morePending: false, history: [], moreHistory: false };
const bytes = fixtureSheet(fixture, DIRECT);
const upload = { mode: 'new', entity, bytes, predecessor: null };
const pages = { pendingPage: 1, historyPage: 1 };

const staffPortal = (session = 'session-a', authority = authorityOf()) =>
  openStaffImportPortal(context(session, authority))!;

beforeEach(() => {
  reads.evaluateUpload.mockResolvedValue(eligible);
  reads.readRecorded.mockResolvedValue(null);
  reads.readStaffImports.mockResolvedValue(history);
  mocks.readReviewLists.mockResolvedValue(queues);
});

async function attempt() {
  const result = await staffPortal().preview(upload);
  if (!result.ok || result.value.status !== 'eligible') throw new Error('expected eligible');
  const { key, intent, proof } = result.value;
  return { retained: { entity, bytes, predecessor: null, key, intent }, proof };
}
async function submission() {
  const { retained, proof } = await attempt();
  return { ...retained, proof, verified: true };
}
async function decision() {
  const { retained, proof } = await issued();
  return { ...retained, proof, confirmed: true };
}
function tagOf(result: StaffImportResult<object>): unknown {
  if (!result.ok) throw new Error(result.code);
  return 'viewer' in result.value ? result.value.viewer : undefined;
}

type Case = [string, unknown, () => Promise<StaffImportResult<object>>];
const staffAnswers: Case[] = [
  ['list', history, () => staffPortal().list({ page: 1 })],
  ['new preview', { status: 'eligible' }, () => staffPortal().preview(upload)],
  [
    'format preview',
    format,
    () => {
      reads.evaluateUpload.mockResolvedValue(format);
      return staffPortal().preview(upload);
    },
  ],
  [
    'preview of an earlier upload',
    { status: 'existing_upload' },
    () => {
      reads.evaluateUpload.mockResolvedValue(existing);
      return staffPortal().preview(upload);
    },
  ],
  [
    'renewal',
    { status: 'eligible' },
    async () => staffPortal().preview({ mode: 'renew', ...(await attempt()).retained }),
  ],
  [
    'renewal of a recorded attempt',
    { status: 'recorded' },
    async () => {
      const { retained } = await attempt();
      reads.readRecorded.mockResolvedValue([list]);
      return staffPortal().preview({ mode: 'renew', ...retained });
    },
  ],
  [
    'submission',
    { status: 'recorded' },
    async () => {
      const input = await submission();
      mocks.execute.mockResolvedValue({ ok: true, lists: [list] });
      reads.readRecorded.mockResolvedValueOnce(null).mockResolvedValueOnce([list]);
      return staffPortal().submit(input);
    },
  ],
  [
    'submission of an earlier upload',
    { status: 'existing_upload' },
    async () => {
      const input = await submission();
      reads.evaluateUpload.mockResolvedValue(existing);
      return staffPortal().submit(input);
    },
  ],
  [
    'recorded outcome',
    { status: 'recorded' },
    async () => {
      const { retained } = await attempt();
      reads.readRecorded.mockResolvedValue([list]);
      return staffPortal().outcome(retained);
    },
  ],
  [
    'unknown outcome',
    { status: 'unknown' },
    async () => staffPortal().outcome((await attempt()).retained),
  ],
];
const reviewAnswers: Case[] = [
  ['list', queues, () => reviewPortal().list(pages)],
  [
    'pending review',
    { status: 'pending' },
    () => reviewPortal().review({ mode: 'load', ...target }),
  ],
  [
    'decided review',
    decided,
    () => {
      mocks.readReview.mockResolvedValue(decided);
      return reviewPortal().review({ mode: 'load', ...target });
    },
  ],
  [
    'preparation',
    { status: 'ready' },
    async () => {
      const { view: token } = await view();
      return reviewPortal().review({ mode: 'prepare', ...target, ...approve, view: token });
    },
  ],
  [
    'renewal',
    { status: 'ready' },
    async () => reviewPortal().review({ mode: 'renew', ...(await issued()).retained }),
  ],
  [
    'renewal of a recorded decision',
    { status: 'recorded' },
    async () => {
      const { retained } = await issued();
      mocks.readRecordedDecision.mockResolvedValue(effect);
      return reviewPortal().review({ mode: 'renew', ...retained });
    },
  ],
  [
    'decision',
    { status: 'recorded' },
    async () => {
      const input = await decision();
      locked();
      return reviewPortal().decide(input);
    },
  ],
  [
    'recorded outcome',
    { status: 'recorded' },
    async () => {
      const { retained } = await issued();
      mocks.readRecordedDecision.mockResolvedValue(effect);
      return reviewPortal().outcome(retained);
    },
  ],
  [
    'unknown outcome',
    { status: 'unknown' },
    async () => reviewPortal().outcome((await issued()).retained),
  ],
];

describe('viewer tag on every success', () => {
  it.each(staffAnswers)('staff: %s', async (_name, kind, run) => {
    const result = await run();
    expect(result).toMatchObject({ ok: true, value: kind });
    expect(tagOf(result)).toMatch(/^[0-9a-f]{64}$/u);
    expect(tagOf(result)).toBe(tagOf(await staffPortal().list({ page: 1 })));
  });

  it.each(reviewAnswers)('review: %s', async (_name, kind, run) => {
    const result = await run();
    expect(result).toMatchObject({ ok: true, value: kind });
    expect(tagOf(result)).toMatch(/^[0-9a-f]{64}$/u);
    expect(tagOf(result)).toBe(tagOf(await reviewPortal().list(pages)));
  });
});

describe('viewer tag value', () => {
  const staffTag = async (session?: string, authority = authorityOf()) =>
    tagOf(await staffPortal(session, authority).list({ page: 1 }));

  it('is equal across calls and changes with the tenant, session, actor or role alone', async () => {
    const first = await staffTag();
    expect(await staffTag()).toBe(first);
    const session = await staffTag('session-b');
    const actor = await staffTag('session-a', authorityOf(peer));
    // The same user and session under the other role; only the review portal serves that role.
    const role = tagOf(await reviewPortal('session-a', admin(staff)).list(pages));
    live.mockResolvedValue({ tenantId: 'tenant_mk', tenantActive: true, sessionActive: true });
    const tenant = await staffTag('session-a', authorityOf(staff, 'staff', 'tenant_mk'));
    const tags = [first, session, actor, role, tenant];
    for (const tag of tags) expect(tag).toMatch(/^[0-9a-f]{64}$/u);
    expect(new Set(tags).size).toBe(tags.length);
  });

  it('has its own purpose and discloses no identifier', async () => {
    const tag = await staffTag();
    expect(tag).toMatch(/^[0-9a-f]{64}$/u);
    for (const purpose of ['intent', 'freshness', 'review-view', 'review-intent'] as const)
      expect(tag).not.toBe(mac()(purpose, 'session-a', staff, 'staff'));
    const answer = JSON.stringify(await staffPortal().list({ page: 1 }));
    for (const secret of ['session-a', staff, 'tenant_ks']) expect(answer).not.toContain(secret);
  });
});

describe('no tag and no authority', () => {
  const token = `${'a'.repeat(64)}.${'a'.repeat(64)}`;
  const proof = `1.${'a'.repeat(64)}`;
  const kept = { key: randomUUID(), intent: token };
  const staffKept = { entity, bytes, predecessor: null, ...kept };
  const reviewKept = { ...target, ...approve, ...kept };
  type Operation = [string, (extra?: object) => Promise<StaffImportResult<object>>];
  const operations: Operation[] = [
    ['staff list', extra => staffPortal().list({ page: 1, ...extra })],
    ['staff preview', extra => staffPortal().preview({ ...upload, ...extra })],
    [
      'staff submit',
      extra => staffPortal().submit({ ...staffKept, proof, verified: true, ...extra }),
    ],
    ['staff outcome', extra => staffPortal().outcome({ ...staffKept, ...extra })],
    ['review list', extra => reviewPortal().list({ ...pages, ...extra })],
    ['review load', extra => reviewPortal().review({ mode: 'load', ...target, ...extra })],
    ['decide', extra => reviewPortal().decide({ ...reviewKept, proof, confirmed: true, ...extra })],
    ['review outcome', extra => reviewPortal().outcome({ ...reviewKept, ...extra })],
  ];

  it.each(operations)('refuses without a tag when the key is absent: %s', async (_name, run) => {
    vi.stubEnv('MEMBER_IMPORT_HMAC_KEY_V1', undefined);
    expect(await run()).toStrictEqual({ ok: false, code: 'import_unavailable' });
  });

  it.each(operations)('refuses a dead session without a tag: %s', async (_name, run) => {
    live.mockResolvedValue(null);
    expect(await run()).toStrictEqual({ ok: false, code: 'forbidden' });
  });

  it.each(operations)('never accepts the tag back: %s', async (_name, run) => {
    const viewer = tagOf(await staffPortal().list({ page: 1 }));
    expect(await run({ viewer })).toStrictEqual({ ok: false, code: 'invalid' });
  });
});
