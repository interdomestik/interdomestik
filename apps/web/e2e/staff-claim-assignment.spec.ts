import { openStaffCaseRow } from './gate/staff-case-disclosures';
import { expect, test } from './fixtures/auth.fixture';
import { routes } from './routes';
import { gotoApp } from './utils/navigation';

test.describe('Staff Claim Assignment MVP', () => {
  test('seeded staff can assign a claim manually from the detail page', async ({
    staffPage: page,
  }, testInfo) => {
    // The case page can mount the dossier markers and the action panel more than once (responsive
    // layouts); act on the visible one.
    const visible = (testId: string) => page.getByTestId(testId).filter({ visible: true }).first();
    await gotoApp(page, routes.staffClaims(testInfo), testInfo, {
      marker: 'staff-page-ready',
    });

    await expect(page.getByTestId('staff-claims-row').first()).toBeVisible();
    // Order #112.5b: staff change an assignment only on an unassigned case or their own, so open
    // the first queue case whose assignment control is enabled with another staff option.
    const detailHrefs = await page
      .getByTestId('staff-claims-view')
      .evaluateAll(links => links.map(link => link.getAttribute('href')));
    let found = false;
    for (const detailHref of detailHrefs) {
      if (!detailHref) continue;
      await page.goto(detailHref);
      await expect(page).toHaveURL(/\/staff\/claims\/[^/]+$/);
      await expect(visible('staff-claim-detail-ready')).toBeVisible();
      await openStaffCaseRow(page.getByTestId('staff-assignment-select'));
      const select = visible('staff-assignment-select');
      if (
        (await select.isEnabled()) &&
        (await select.locator('option:not([disabled])').count()) >= 2
      ) {
        found = true;
        break;
      }
    }
    // Under order #112.5b a seeded tenant may hold only colleagues' cases on the first queue page;
    // reassignment itself is proved with owned fixtures in e2e/gate/office-staff-assignment.spec.ts.
    test.skip(
      !found,
      'No queue case on the first page that this seeded staff member may reassign.'
    );

    const assignmentSelect = visible('staff-assignment-select');
    await expect(assignmentSelect).toBeVisible();
    const assignableStaffCount = await assignmentSelect.locator('option:not([disabled])').count();

    expect(assignableStaffCount).toBeGreaterThanOrEqual(2);

    const targetAssignment = await assignmentSelect.evaluate(element => {
      const select = element as HTMLSelectElement;
      const currentValue = select.value;
      const nextOption = Array.from(select.options).find(
        option => !option.disabled && option.value !== currentValue
      );

      if (!nextOption) {
        throw new Error('Expected at least two assignable staff options in the seeded tenant.');
      }

      return {
        value: nextOption.value,
      };
    });

    await assignmentSelect.selectOption(targetAssignment.value);
    await expect(visible('staff-assign-claim-button')).toBeEnabled();
    await visible('staff-assign-claim-button').click();

    await page.waitForLoadState('networkidle');
    await page.reload();
    await expect(visible('staff-claim-detail-ready')).toBeVisible();
    await expect(visible('staff-assignment-select')).toHaveValue(targetAssignment.value);
    await expect(visible('staff-assign-claim-button')).toBeDisabled();
  });
});
