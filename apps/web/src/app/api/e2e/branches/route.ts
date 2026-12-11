import { defineRoute, routeReply } from '@/lib/safe-route';
import { releaseClass } from '@/lib/runtime-environment';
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

function isE2ERouteClosed(env: NodeJS.ProcessEnv): boolean {
  const release = releaseClass(env);
  return release !== 'local-e2e' && release !== 'development';
}

/** Playwright fixture route, enabled by the E2E secret; every other release class (production, staging, ambiguous) is closed whatever the secret. */
export async function POST(req: NextRequest) {
  if (isE2ERouteClosed(process.env)) return notFound();
  const secret = process.env.E2E_API_SECRET;
  if (!secret || req.headers.get('x-e2e-secret') !== secret) return notFound();
  return mutateBranch(req, {});
}
