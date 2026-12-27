import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

const repoRoot = fileURLToPath(new URL('../../../../', import.meta.url));

function source(relativePath: string): string {
  return readFileSync(`${repoRoot}/${relativePath}`, 'utf8');
}

function productionFiles(dir: string): string[] {
  return readdirSync(`${repoRoot}/${dir}`, { withFileTypes: true }).flatMap(entry => {
    const path = `${dir}/${entry.name}`;
    if (entry.isDirectory()) return entry.name === '__tests__' ? [] : productionFiles(path);
    return /\.tsx?$/.test(path) && !/\.(test|spec)\.|test-support/.test(path) ? [path] : [];
  });
}

function callersOf(command: string) {
  const call = new RegExp(`(?<!function )\\b${command}\\(`);
  return ['apps/web/src', 'packages/domain-claims/src']
    .flatMap(productionFiles)
    .filter(path => call.test(source(path)))
    .sort((a, b) => a.localeCompare(b));
}

describe('T-002b central transition writer paths', () => {
  // WP-11: these are all the entry points whose effects the contract tests compare. A new one
  // must join `ops-status-action.test.ts` before it may be listed here.
  it.each([
    [
      'changeClaimStatus',
      [
        'apps/web/src/actions/staff-claims/update-status.core.ts',
        'apps/web/src/features/admin/claims/actions/ops-status-action.ts',
      ],
    ],
    [
      'changeClaimAssignment',
      [
        'apps/web/src/actions/staff-claims/assign.core.ts',
        'apps/web/src/features/admin/claims/actions/ops-assignment-action.ts',
      ],
    ],
  ])('%s has no other entry point', (command, entryPoints) => {
    expect(callersOf(command)).toEqual(entryPoints);
  });

  it.each([
    [
      'admin transaction adapter',
      'packages/domain-claims/src/admin-claims/status-transition.ts',
      'transitionClaimStatusInTransaction',
    ],
    [
      'admin ops action',
      'apps/web/src/features/admin/claims/actions/ops-status-action.ts',
      'changeClaimStatus(',
    ],
    [
      'staff status action',
      'apps/web/src/actions/staff-claims/update-status.core.ts',
      'changeClaimStatus(',
    ],
    [
      'shared status persistence',
      'packages/domain-claims/src/claims/change-status-write.ts',
      'writeAuthorizedTransitionStatus',
    ],
  ] as const)('%s delegates to the central transition runtime', (_label, path, marker) => {
    expect(source(path)).toContain(marker);
  });

  it('exports the shared command and closes the former writer paths', () => {
    const { exports } = JSON.parse(source('packages/domain-claims/package.json'));
    expect(exports['./claims/change-status']).toBe('./src/claims/change-status.ts');
    expect(exports['./claims/transition-guard']).toBe('./src/claims/transition-guard.ts');
    expect(exports['./claims/draft']).toBe('./src/claims/draft.ts');
    for (const subpath of [
      './admin-claims/status-transition',
      './admin-claims/update-status',
      './agent-claims/update-status',
      './claims/status',
      './claims/transition',
      './staff-claims/update-status',
    ]) {
      expect(exports[subpath]).toBeUndefined();
    }

    expect(source('packages/domain-claims/src/index.ts')).not.toMatch(
      /update(?:Admin|Agent|Staff)?ClaimStatusCore|transitionClaimStatus\w*|transitionAdminClaimStatus\w*|writeAuthorizedTransitionStatus|assignStaffClaimCore/
    );
    expect(source('packages/domain-claims/src/claims/draft.ts')).not.toContain('cancelClaimCore');
  });

  it('keeps member submission on member-intake submitted, not airline submission', () => {
    const submitSource = source('packages/domain-claims/src/claims/submit.ts');

    expect(submitSource).toContain('recordSubmittedClaimLifecycle');
    expect(submitSource).not.toContain('submitted_to_airline');
  });

  it('reads transition evidence through the access-tenant RLS visibility predicate', () => {
    const readSource = source('packages/domain-claims/src/claims/transition-evidence-read.ts');

    expect(readSource).toContain(
      'coalesce("claim_transition_evidence"."access_tenant_id", "claim_transition_evidence"."tenant_id")'
    );
    expect(readSource).not.toContain(
      'where "claim_transition_evidence"."tenant_id" = ${params.tenantId}'
    );
  });
});
