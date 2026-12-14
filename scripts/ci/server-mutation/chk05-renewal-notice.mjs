import ts from 'typescript';

import { resolveModule, reviewedDeclaration, uniqueImport, unwrap } from './ast.mjs';

const BILLING = 'packages/domain-membership-billing/src/';
const QUEUE = `${BILLING}renewal-notices/queue.ts`;
const PLAN = `${BILLING}renewal-notices/plan.ts`;
const CALENDAR = `${BILLING}port/calendar.ts`;

// #2386: these syntax pins cover the single transaction, scoped select and exact mapped
// columns, and the planner and calendar declarations that supply those columns. A changed
// declaration or import uses the ordinary CHK-05 provenance rule.
export function renewalNoticeRow(node, write, ctx) {
  if (ctx.file !== QUEUE || write.op !== 'insert' || write.table !== 'membershipRenewalNotices')
    return null;
  const sf = node.getSourceFile();
  const queue = reviewedDeclaration(
    sf,
    'queueMembershipRenewalNotices',
    '755caa529267aef0383f5f0ff58720c5a513535b328fbcef3fa3f8bfde6325ad'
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
      RENEWAL_NOTICE_DAYS: PLAN,
      renewalNoticeEnabledInTx: `${BILLING}renewal-notices/switch.ts`,
    })
  )
    return null;
  const planner = ctx.parse(PLAN);
  const calendar = ctx.parse(CALENDAR);
  const pins = [
    [
      planner,
      'planMembershipRenewalNotices',
      '8b385d9b8a7a94b65600cb974153f32ad56c34709e79a904841712be393a5f01',
      PLAN,
    ],
    [
      planner,
      'isRenewalNoticeDue',
      'eb04e0ce535f1a4726809104a683be8666b50ae5547725d11462a9237c93d612',
    ],
    [planner, 'DAY_MS', 'dd8f4d568325c62d1ba918eebb7f83d0fd6c380bbe639c3e4b1c7b0dc7a7f26b'],
    [
      planner,
      'RENEWAL_NOTICE_DAYS',
      'd7acdd8a24f7488b3b615ec4b15f85b1bdf3223e89a6566a3e37be4bbc52a48c',
      PLAN,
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
  ];
  if (!planner || !importsMatch(planner, { skopjeDate: CALENDAR })) return null;
  for (const [source, name, digest, exportedFrom] of pins) {
    const decl = reviewedDeclaration(source, name, digest);
    if (!decl || (exportedFrom && ctx.resolver.resolve(exportedFrom, name)?.decl !== decl))
      return null;
  }
  const map = unwrap(write.arg);
  if (!map || !ts.isCallExpression(map) || !ts.isArrowFunction(map.arguments[0])) return null;
  return unwrap(map.arguments[0].body);
}
