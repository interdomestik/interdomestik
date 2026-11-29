import { APIRequestContext, expect, test } from '@playwright/test';
import { getTenantFromTestInfo } from '../fixtures/auth.project';
import { getUserForTenant } from '../fixtures/auth-users';

const RUNTIME_ROLE_MODULE: string = '../../../../scripts/e2e-runtime-role.mjs';

interface CreateBranchParams {
  name: string;
  code: string;
  isActive?: boolean;
  tenantId: string;
}

export class BranchesApi {
  constructor(
    private readonly request: APIRequestContext,
    private readonly origin: string
  ) {}

  private get headers() {
    const secret = process.env.E2E_API_SECRET;
    if (!secret) {
      throw new Error('E2E_API_SECRET is required for E2E API calls (set it in CI/local env).');
    }
    return {
      'x-e2e-secret': secret,
      Origin: this.origin,
      'Sec-Fetch-Site': 'same-origin',
    };
  }

  async createBranch({ name, code, isActive, tenantId }: CreateBranchParams) {
    const res = await this.request.post(new URL('/api/e2e/branches', this.origin).href, {
      headers: this.headers,
      data: {
        operation: { action: 'create', name, code, isActive, expectedTenant: tenantId },
      },
    });
    const body = await res.text();
    expect(
      res.ok(),
      `Create Branch API failed: status=${res.status()} url=${res.url()} body=${body || '<empty>'}`
    ).toBeTruthy();
    expect(JSON.parse(body)).toMatchObject({ success: true, id: expect.any(String) });
  }

  async updateBranch(code: string, name: string) {
    const res = await this.request.post(new URL('/api/e2e/branches', this.origin).href, {
      headers: this.headers,
      data: {
        operation: { action: 'update', code, name },
      },
    });
    expect(res.ok(), `Update Branch API failed: ${await res.text()}`).toBeTruthy();
  }

  private async deleteFixtureBranch(code: string, operation: 'delete' | 'cleanup') {
    const { tenantId } = getUserForTenant('admin', getTenantFromTestInfo(test.info()));
    if (!tenantId) throw new Error('Tenant ID not found for admin user');

    // Playwright loads this helper as CommonJS; resolve the guarded client through native ESM.
    const { openGuardedClient } = (await import(
      RUNTIME_ROLE_MODULE
    )) as typeof import('../../../../scripts/e2e-runtime-role.mjs');
    const fixture: typeof import('@interdomestik/database/db').dbRls.$client =
      await openGuardedClient(
        process.env.E2E_DATABASE_URL?.trim() || process.env.DATABASE_URL || '',
        'playwright_branch_fixture'
      );
    try {
      await fixture.begin(async tx => {
        if (operation === 'cleanup') {
          // Setup can run on a clean database. Lock any leftover row until it is deleted.
          const [existing] = await tx`select 1 from public.branches
            where tenant_id = ${tenantId} and code = ${code} for update`;
          if (!existing) return;
        }
        const deleted = await tx`delete from public.branches
          where tenant_id = ${tenantId} and code = ${code}`;
        expect(deleted.count, `one fixture branch was deleted during ${operation}`).toBe(1);
      });
    } finally {
      await fixture.end({ timeout: 5 });
    }
  }

  async deleteBranch(code: string) {
    await this.deleteFixtureBranch(code, 'delete');
  }

  async cleanup(code: string) {
    await this.deleteFixtureBranch(code, 'cleanup');
  }
}
