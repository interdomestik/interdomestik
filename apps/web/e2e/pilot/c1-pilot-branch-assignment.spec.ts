import { E2E_PASSWORD, E2E_USERS, and, branches, db, eq } from '@interdomestik/database';
import { expect, test } from '../fixtures/auth.fixture';
import { routes } from '../routes';
import { gotoApp } from '../utils/navigation';
import { settledRegion } from '../utils/settled-region';

const PILOT_TENANT_ID = 'pilot-mk';
const PILOT_LOCALE = 'en';

function pilotPath(pathname: string): string {
  return `/${PILOT_LOCALE}${pathname}`;
}

test.describe('C1 Pilot: Branch + Agent Assignment', () => {
  // Use unique names to avoid conflicts if test reruns without full reset
  const branchName = `Pilot Branch ${Math.random().toString(36).slice(2, 7)}`;
  const branchCode = `P-${Math.random().toString(36).slice(2, 5).toUpperCase()}`;

  test('Admin creates branch, assigns agent, and agent verifies context', async ({
    adminPage,
    browser,
    baseURL,
  }, testInfo) => {
    // --- PART 1: ADMIN ACTIONS ---
    console.log(`[Test] Creating branch: ${branchName} (${branchCode})`);

    // 1. Create Branch
    await gotoApp(adminPage, routes.adminBranches(testInfo), testInfo, {
      marker: 'branches-screen',
    });

    const branchesScreen = await settledRegion(adminPage, 'branches-screen');
    const create = branchesScreen.getByTestId('create-branch-button').filter({ visible: true });
    await expect(create).toHaveCount(1);
    await create.click();
    const dialog = adminPage.getByRole('dialog').filter({ visible: true });
    await expect(dialog).toHaveCount(1);
    await expect(dialog.getByTestId('branch-name-input').filter({ visible: true })).toBeVisible({
      timeout: 10_000,
    });
    await dialog.getByTestId('branch-name-input').fill(branchName);
    await dialog.getByTestId('branch-code-input').fill(branchCode);
    await dialog.getByTestId('branch-submit-button').click();

    // Verify branch created
    await expect(
      branchesScreen.getByTestId(`branch-card-${branchCode}`).filter({ visible: true })
    ).toBeVisible({
      timeout: 10000,
    });
    await expect(
      branchesScreen.getByTestId(`branch-card-${branchCode}`).filter({ visible: true })
    ).toContainText(branchName);
    console.log(`[Test] Branch ${branchCode} created successfully.`);

    // 2. Assign Agent to Branch
    const agentId = 'golden_pilot_mk_agent_2';
    console.log(`[Test] Assigning agent ${agentId} to branch ${branchName}`);
    await gotoApp(adminPage, `/admin/users/${agentId}`, testInfo, { marker: 'body' });

    const rolesTable = await settledRegion(adminPage, 'user-roles-table');
    const userPage = rolesTable.locator('xpath=ancestor::*[@data-slot="card"][1]');

    // An agent belongs to one branch: the role in the seeded branch ends before the new one starts.
    await rolesTable.getByRole('button', { name: 'Remove' }).click();
    await expect(rolesTable.getByRole('button', { name: 'Remove' })).toHaveCount(0);

    // --- DETERMINISTIC RADIX INTERACTION PATTERN ---

    // 1. Role Selection
    // Click exact trigger
    await userPage.getByTestId('role-select-trigger').click();

    // Wait for portal content to be visible.
    await expect(
      adminPage.getByTestId('role-select-content').filter({ visible: true })
    ).toBeVisible();

    // Click option by testid
    await adminPage
      .getByTestId('role-select-content')
      .filter({ visible: true })
      .getByTestId('role-option-agent')
      .click();
    console.log(`[Test] Selected 'agent' role.`);

    // 2. Branch Selection
    // Click exact trigger
    await userPage.getByTestId('branch-select-trigger').click();

    // Wait for portal content
    await expect(
      adminPage.getByTestId('branch-select-content').filter({ visible: true })
    ).toBeVisible();

    await expect
      .poll(
        async () => {
          const branchRecord = await db.query.branches.findFirst({
            where: and(eq(branches.tenantId, PILOT_TENANT_ID), eq(branches.code, branchCode)),
            columns: { id: true },
          });
          return branchRecord?.id ?? null;
        },
        { timeout: 10_000 }
      )
      .not.toBeNull();

    const createdBranch = await db.query.branches.findFirst({
      where: and(eq(branches.tenantId, PILOT_TENANT_ID), eq(branches.code, branchCode)),
      columns: { id: true },
    });
    if (!createdBranch?.id) {
      throw new Error(`Expected created branch with code ${branchCode}`);
    }

    const branchOption = adminPage
      .getByTestId('branch-select-content')
      .filter({ visible: true })
      .getByTestId(`branch-option-${createdBranch.id}`);
    await expect(branchOption).toBeVisible();
    await branchOption.click();
    console.log(`[Test] Selected branch: ${branchName}`);

    await userPage.getByRole('button', { name: /Grant role/i }).click();

    // Verify assignment in the table using the specific testid
    await expect(
      rolesTable.getByRole('row').filter({ hasText: branchName }).getByRole('cell').first()
    ).toHaveText('Agent', { timeout: 10000 });
    console.log(`[Test] Agent assigned to branch successfully.`);

    // --- PART 2: AGENT VERIFICATION ---
    console.log(`[Test] Verifying agent login and context...`);

    // Create a fresh context for the agent
    const agentContext = await browser.newContext({
      baseURL: baseURL,
      extraHTTPHeaders: testInfo.project.use.extraHTTPHeaders,
    });
    const agentPage = await agentContext.newPage();

    await agentPage.goto(pilotPath('/login'));
    await agentPage.getByTestId('login-email').fill(E2E_USERS.PILOT_MK_AGENT_2.email);
    await agentPage.getByTestId('login-password').fill(E2E_PASSWORD);
    await agentPage.getByTestId('login-submit').click();

    // Explicitly navigate to dashboard root, bypassing canonical redirect to /members
    await agentPage.waitForURL(new RegExp(`/${PILOT_LOCALE}/agent`)); // Wait for login redirect first
    await agentPage.goto(pilotPath('/agent'));

    // Wait for navigation to agent dashboard
    await expect(agentPage).toHaveURL(new RegExp(`/${PILOT_LOCALE}/agent$`)); // Exact match
    console.log(`[Test] Agent logged in successfully. URL: ${agentPage.url()}`);

    // Verify they see the branch name in their context (using the data-testid I added)
    const home = await settledRegion(agentPage, 'agent-home-view');
    await home
      .getByTestId('agent-home-more')
      .filter({ visible: true })
      .locator('> summary')
      .click();
    const branchContext = home
      .getByTestId('agent-home-more')
      .getByTestId('agent-branch-context')
      .filter({ visible: true });
    await expect(branchContext).toBeVisible({ timeout: 10000 });
    await expect(branchContext).toHaveText(branchName);

    console.log(`[Test] Agent verified in correct branch context: ${branchName}`);

    await agentContext.close();
  });
});
