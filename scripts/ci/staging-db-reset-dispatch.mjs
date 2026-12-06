import { stagingResetAdmission } from './staging-db-reset.mjs';

// Print a constant outcome only. This revision cannot resolve credentials or reach the provider.
console.error(stagingResetAdmission(process.env));
process.exitCode = 1;
