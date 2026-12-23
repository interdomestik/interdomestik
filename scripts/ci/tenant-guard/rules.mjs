// The tenant guard rules (A5 S″ with the A5-r1 corrections) run as ordered stages over one shared
// context: the install stages declare the analyses, then the scan, propagation and report stages
// execute them in the original evaluation order.

import {
  A1_RESET_ADMISSION,
  A1_RESET_SUCCESSOR_ADMISSION,
  OFFICE_RESET_IMAGES,
} from './a1-reset-admission.mjs';
import { inspectOfficeDriver } from './office-driver.mjs';
import { C1_ADMISSIONS } from './c1-admissions.mjs';
import { memberFenceContracts } from './member-fence-admission.mjs';
import { LIFETIME_RUNNERS } from './lifetime-runners.mjs';
import { CONNECTION_CONTROL, CONTRACTS, LEGACY_PINS, STATE_CONTRACTS } from './manifest.mjs';
import { memberImportContracts } from './member-import-admission.mjs';
import { installA1ResetAdmission, installAdmission } from './rules-admission.mjs';
import { installCustody } from './rules-custody.mjs';
import { installDependencies } from './rules-dependencies.mjs';
import { installLifetime } from './rules-lifetime.mjs';
import { installReceivers } from './rules-receivers.mjs';
import { installSinks } from './rules-sinks.mjs';
import { installState } from './rules-state.mjs';
import { installStateUse } from './rules-state-use.mjs';
import { installTargets } from './rules-targets.mjs';
import { installTrust } from './rules-trust.mjs';
import { propagate } from './rules-propagate.mjs';
import { report } from './rules-report.mjs';
import { proveSchemaAdmission } from './rules-schema-admission.mjs';
import { scanSeedTlsEntries } from './rules-seed-tls.mjs';
import { scanFiles } from './rules-scan.mjs';
import { storageReceiptAdmission } from './storage-receipt-admission.mjs';
import { unitName, unitOf } from './syntax.mjs';

export { sha256 } from './rules-digest.mjs';

/**
 * Evaluates the tenant guard over the current sources against the trusted tree.
 * Returns { violations, accepted, telemetry }.
 */
export function evaluate({
  sources,
  trusted,
  graph,
  seedTls = null,
  contracts = CONTRACTS,
  legacyPins = LEGACY_PINS,
  schemaAdmission = null,
  resolverRecord = undefined,
  stateContracts = STATE_CONTRACTS,
  admissions = C1_ADMISSIONS,
  a1Reset = [A1_RESET_ADMISSION, A1_RESET_SUCCESSOR_ADMISSION, ...OFFICE_RESET_IMAGES],
  lifetimeRunners = LIFETIME_RUNNERS,
}) {
  const violations = [];
  const accepted = [];
  const telemetry = { legacyAccepted: 0, legacySinks: 0, files: 0, contractsUsed: 0 };
  const versioned =
    schemaAdmission ||
    legacyPins === LEGACY_PINS ||
    [...(legacyPins?.values() ?? [])].some(pin => typeof pin === 'string' && pin.startsWith('v2:'));
  const violate = (file, node, sourceFile, rule, detail) => {
    const { line } = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile));
    violations.push({
      rule,
      file,
      line: line + 1,
      unit: unitName(unitOf(node) ?? node, sourceFile),
      detail,
    });
  };
  const ctx = {
    accepted,
    contracts: [
      ...contracts,
      ...memberImportContracts(sources, schemaAdmission, violations),
      ...memberFenceContracts(sources, schemaAdmission),
    ],
    graph,
    seedTls,
    legacyPins,
    schemaAdmission: versioned
      ? proveSchemaAdmission(schemaAdmission, legacyPins, graph, sources, resolverRecord)
      : null,
    lifetimeRunners,
    sources,
    stateContracts,
    telemetry,
    trusted,
    violate,
    violations,
  };
  const office = inspectOfficeDriver(
    schemaAdmission?.candidate?.allSources
      ? schemaAdmission.candidate
      : { allSources: sources, inventory: graph }
  );
  if (office.problem)
    violations.push({
      rule: 'R-d',
      file: office.problem,
      line: 1,
      unit: 'office driver',
      detail: 'unreviewed office driver or consumer',
    });
  ctx.office = office;
  installTrust(ctx);
  ctx.storageReceipt = storageReceiptAdmission(ctx, schemaAdmission?.candidate, CONNECTION_CONTROL);
  const a1Active = installA1ResetAdmission(ctx, schemaAdmission, a1Reset);
  installAdmission(ctx, a1Active ? [...admissions, a1Active] : admissions);
  installDependencies(ctx);
  installState(ctx);
  installStateUse(ctx);
  installTargets(ctx);
  installReceivers(ctx);
  installSinks(ctx);
  installCustody(ctx);
  installLifetime(ctx);
  scanFiles(ctx);
  scanSeedTlsEntries(ctx);
  propagate(ctx);
  ctx.checkLifetime();
  return report(ctx);
}
