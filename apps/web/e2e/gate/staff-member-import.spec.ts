import { staffImportAccessCases } from './staff-member-import-access.cases';
import { staffImportNineCases } from './staff-member-import-nine.cases';
import { staffImportRecoveryCases } from './staff-member-import-recovery.cases';
import { staffImportV1Cases } from './staff-member-import-v1.cases';
import { managedRun, test } from './wp18-member-import.fixture';

// The shared gate config discovers this file too. Only the managed WP-18 run registers its cases.
if (managedRun) {
  test.describe.configure({ mode: 'serial' });
  test.describe('WP-18: assigned staff member import', () => {
    staffImportV1Cases();
    staffImportNineCases();
    staffImportRecoveryCases();
    staffImportAccessCases();
  });
}
