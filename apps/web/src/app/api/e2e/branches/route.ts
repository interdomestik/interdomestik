import { defineRoute, routeReply } from '@/lib/safe-route';
import { isActionFailure } from '@/lib/safe-action.failure';
import { hasPermission, PERMISSIONS, ROLES } from '@interdomestik/shared-auth';
import { notFound } from 'next/navigation';
import type { NextRequest } from 'next/server';
import { e2eBranchSchema, handleE2EBranchOperation } from './_core';

const mutateBranch = defineRoute({
  name: 'e2e.branches',
  method: 'POST',
  basis: {
    kind: 'role',
    roles: Object.values(ROLES).filter(role => hasPermission(role, PERMISSIONS['branches.manage'])),
  },
  subject: { type: 'none' },
  body: e2eBranchSchema,
  handler: async ({ body }, ctx) => {
    const result = await handleE2EBranchOperation(body.operation, ctx);
    return isActionFailure(result) ? result : routeReply(200, result);
  },
});

/** Playwright fixture route, enabled by the E2E secret. */
export async function POST(req: NextRequest) {
  const secret = process.env.E2E_API_SECRET;
  if (!secret || req.headers.get('x-e2e-secret') !== secret) return notFound();
  return mutateBranch(req, {});
}
