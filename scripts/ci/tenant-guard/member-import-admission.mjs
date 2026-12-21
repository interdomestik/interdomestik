import { sha256 } from './rules-digest.mjs';

// WP-18 S2a, owner decision 2026-12-21. C3 counts by file, unit and kind.
// The insertGroup fingerprint binds both statements, their order and their values.
const directory = 'packages/domain-membership-billing/src/member-import';
const CONTRACTS = [
  {
    file: `${directory}/attempt.server.ts`,
    fileSha256: 'cc384e65c66a12afc32a143fad882789df6dfcd5a77b95ef1889aced60804c19',
    unit: 'attempt',
    kinds: { execute: 1 },
    sha256: '52eabc91b88adcfb5a54a4b85b4e06f0732ced2206691b63b59c85073f0881f0',
    reason:
      'SET CONSTRAINTS ALL IMMEDIATE after the final principal check in the same transaction.',
  },
  {
    file: `${directory}/receipts.server.ts`,
    fileSha256: '2db3bc26b2affce820bb08c92fb4454cf64a20b8a559f67e6b777b2fb9be547d',
    unit: 'appendEffect',
    kinds: { execute: 1 },
    sha256: 'e299b6c8385d47b29c918ebff91bcac96ee8eb93755c77e0d2e180cfdd18a140',
    reason: 'One approval revision INSERT using only the nine columns granted in 0127:316.',
  },
  {
    file: `${directory}/submit.server.ts`,
    fileSha256: '4aca1bbcaf01addce3431e7488f3490d25949990ef5d6f5d78ed10de9eb80527',
    unit: 'insertGroup',
    kinds: { execute: 2 },
    sha256: 'efcf6049796d64c819e36ea891a53cc986d8f12b484190252becbceb35f76f48',
    reason:
      'One list INSERT (21 columns, 0127:312) followed by one batched row INSERT (11 columns, 0127:313).',
  },
];

export function memberImportContracts(sources, schemaAdmission, violations) {
  // The predecessor has no import writers. Once present, a missing file must also fail closed.
  const trees = [sources, schemaAdmission?.base?.files, schemaAdmission?.candidate?.files];
  if (!trees.some(tree => CONTRACTS.some(({ file }) => tree?.has(file)))) return [];

  return CONTRACTS.filter(({ file, fileSha256, unit }) => {
    if (sha256(sources.get(file) ?? '') === fileSha256) return true;
    violations.push({
      file,
      line: 1,
      unit,
      rule: 'C3',
      detail: 'WP-18 member import file differs from the reviewed source',
    });
    return false;
  });
}
