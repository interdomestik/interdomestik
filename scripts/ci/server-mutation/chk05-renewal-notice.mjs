import ts from 'typescript';

import { resolveModule, reviewedDeclaration, uniqueImport, unwrap } from './ast.mjs';

const BILLING = 'packages/domain-membership-billing/src/';
const QUEUE = `${BILLING}renewal-notices/queue.ts`;
const PLAN = `${BILLING}renewal-notices/plan.ts`;
const CALENDAR = `${BILLING}port/calendar.ts`;
const NOTICE_DAY = `${BILLING}renewal-notices/notice-day.ts`;
const CIVIL_DATE = `${BILLING}period-eligibility/predicate.ts`;

// The reviewed write stays on its pins: the general rule for literal rows does not apply to it.
export const isPinnedWrite = (write, ctx) =>
  ctx.file === QUEUE && write.op === 'insert' && write.table === 'membershipRenewalNotices';

// #2386: these syntax pins cover the single transaction, scoped select and exact mapped
// columns, and the planner, notice-day and calendar declarations that supply those columns. A
// changed declaration or import uses the ordinary CHK-05 provenance rule.
export function renewalNoticeRow(node, write, ctx) {
  if (!isPinnedWrite(write, ctx)) return null;
  const sf = node.getSourceFile();
  const queue = reviewedDeclaration(
    sf,
    'queueMembershipRenewalNotices',
    '69d1a4c07b5da6658110571942ddefafbf77c1663047e4acfece0c17d13bf9de'
  );
  if (!queue || node.getStart() < queue.getStart() || node.end > queue.end) return null;
  const importsMatch = (source, bindings) =>
    Object.entries(bindings).every(([name, specifier]) => {
      const binding = uniqueImport(source, name);
      return (
        binding?.imported === name &&
        (specifier.startsWith(BILLING)
          ? resolveModule(ctx.root, source.fileName, binding.specifier) === specifier
          : binding.specifier === specifier)
      );
    });
  if (
    !importsMatch(sf, {
      and: '@interdomestik/database',
      eq: '@interdomestik/database',
      membershipRenewalNotices: '@interdomestik/database',
      subscriptions: '@interdomestik/database',
      user: '@interdomestik/database',
      readTenantAuthority: '@interdomestik/database/tenant-authority',
      withTenantAuthority: '@interdomestik/database/tenant-authority-context',
      gt: 'drizzle-orm',
      inArray: 'drizzle-orm',
      lte: 'drizzle-orm',
      nanoid: 'nanoid',
      planMembershipRenewalNotices: PLAN,
      RENEWAL_NOTICE_READ_DAYS: PLAN,
      renewalNoticeEnabledInTx: `${BILLING}renewal-notices/switch.ts`,
    })
  )
    return null;
  const planner = ctx.parse(PLAN);
  const calendar = ctx.parse(CALENDAR);
  const noticeDay = ctx.parse(NOTICE_DAY);
  const civilDate = ctx.parse(CIVIL_DATE);
  const pins = [
    [
      planner,
      'planMembershipRenewalNotices',
      '8a23a619d3716e6763d4b6bd6c86905c5fa90440b69414531c907097479ec98b',
      PLAN,
    ],
    [
      planner,
      'isRenewalNoticeDue',
      '7a4731793173cbe916eb1ee5d27b86fc231a0452e788bc0dc97c1c5f52947c99',
    ],
    [
      planner,
      'RENEWAL_NOTICE_READ_DAYS',
      '92d15d4a2281ac181c0e1d342462011aeb06cfab07ff80f20f227d7f917df100',
      PLAN,
    ],
    [
      noticeDay,
      'isNoticeDue',
      '1c78e88b02158dedfa385d598d9e85553fab2b7be20ec54ffb7eac2f3a23473d',
      NOTICE_DAY,
    ],
    [noticeDay, 'noticeDay', 'd5a576f3aeb48420cc476b470fa0cb1ef379e2a392aa000caebabd603d57d923'],
    [
      noticeDay,
      'requireCivilDay',
      '59ab56166f3db215877da691eea689218c2abd488074abb64d38f95e0571bdf2',
    ],
    [
      calendar,
      'lastCoveredDay',
      '060b06e67e064b66b2c5c2af56fae60c4f0c24277ecb3ea974afab8985bc5cfa',
      CALENDAR,
    ],
    [
      calendar,
      'addMonths',
      'f175b3018d1ab14400e902d8b3b7e483eaad012e303e8f9ee79c62616bc12b67',
      CALENDAR,
    ],
    [
      calendar,
      'skopjeDate',
      'aa0ef477c783044f1e5c049ac9e2bd7517de4623805fa5a344102ca0ffee4d10',
      CALENDAR,
    ],
    [
      calendar,
      'skopjeCalendar',
      '44cd44e4ebceb1bf8dd8ded06424bb3f8c5f445bf981f179f683f8cac8571690',
    ],
    [
      civilDate,
      'isCivilDate',
      'a2b1a68c09bda565cde9ebba001b9b41c6ea7ff5c8ef3de8f1c7ce0d40f33107',
      CIVIL_DATE,
    ],
  ];
  if (
    !planner ||
    !noticeDay ||
    !importsMatch(planner, {
      skopjeDate: CALENDAR,
      lastCoveredDay: CALENDAR,
      isNoticeDue: NOTICE_DAY,
    }) ||
    !importsMatch(noticeDay, { addMonths: CALENDAR, isCivilDate: CIVIL_DATE })
  )
    return null;
  for (const [source, name, digest, exportedFrom] of pins) {
    const decl = reviewedDeclaration(source, name, digest);
    if (!decl || (exportedFrom && ctx.resolver.resolve(exportedFrom, name)?.decl !== decl))
      return null;
  }
  const map = unwrap(write.arg);
  if (!map || !ts.isCallExpression(map) || !ts.isArrowFunction(map.arguments[0])) return null;
  return unwrap(map.arguments[0].body);
}
