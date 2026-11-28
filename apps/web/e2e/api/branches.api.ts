import { APIRequestContext, expect } from '@playwright/test';
import { openGuardedClient } from '../../../../scripts/e2e-runtime-role.mjs';

interface CreateBranchParams {
  name: string;
  code: string;
  isActive?: boolean;
  tenantId: string;
}

export class BranchesApi {
  constructor(private readonly request: APIRequestContext) {}

  private get headers() {
    const secret = process.env.E2E_API_SECRET;
    if (!secret) {
      throw new Error('E2E_API_SECRET is required for E2E API calls (set it in CI/local env).');
    }
    return {
      'x-e2e-secret': secret,
    };
  }

  async createBranch(params: CreateBranchParams) {
    const res = await this.request.post('api/e2e/branches', {
      headers: this.headers,
      data: {
        action: 'create',
        ...params,
      },
    });
    const body = await res.text().catch(() => '');
    expect(
      res.ok(),
      `Create Branch API failed: status=${res.status()} url=${res.url()} body=${body || '<empty>'}`
    ).toBeTruthy();
    return await res.json();
  }

  async updateBranch(code: string, name: string) {
    const res = await this.request.post('api/e2e/branches', {
      headers: this.headers,
      data: {
        action: 'update',
        code,
        name,
      },
    });
    expect(res.ok(), `Update Branch API failed: ${await res.text()}`).toBeTruthy();
  }

  private async deleteFixtureBranch(code: string) {
    const fixture = await openGuardedClient(
      process.env.E2E_DATABASE_URL?.trim() || process.env.DATABASE_URL || '',
      'playwright_branch_fixture'
    );
    try {
      return (await fixture`delete from public.branches where code = ${code}`).count;
    } finally {
      await fixture.end({ timeout: 5 });
    }
  }

  async deleteBranch(code: string) {
    expect(await this.deleteFixtureBranch(code), 'one fixture branch was deleted').toBe(1);
  }

  async cleanup(code: string) {
    await this.deleteFixtureBranch(code);
  }
}
