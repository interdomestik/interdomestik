import assert from 'node:assert/strict';
import test from 'node:test';
import {
  full,
  graphOf,
  record,
  successor,
  successorRecord,
} from './tenant-guard.a1-reset-admission.test-support.mjs';
import { A1_RESET_PREFIX, OFFICE_RESET_IMAGES } from './tenant-guard/a1-reset-admission.mjs';
import { installA1ResetAdmission } from './tenant-guard/rules-admission.mjs';
import { sha256 } from './tenant-guard/rules.mjs';

test('A1 privacy image changes only the reviewed catalog digest of the office image', () => {
  const [office, privacy] = OFFICE_RESET_IMAGES;
  const catalog = `${A1_RESET_PREFIX}catalog.ts`;
  assert.ok(office.files.some(entry => entry.file === catalog));
  assert.deepEqual(privacy, {
    ...office,
    files: office.files.map(entry =>
      entry.file === catalog
        ? { ...entry, sha256: 'b04da803a55e36e5f9ddf2b02f45f52597ae45de4cc43327bf1cf1e04176b6c3' }
        : entry
    ),
  });
});

test('A1 matches the full privacy image and rejects mixed files or one changed catalog byte', () => {
  function fixture(image) {
    const sources = new Map(full);
    return {
      sources,
      admission: {
        ...image,
        files: image.files.map(entry => {
          const source = `${full.get(entry.file)}\n// ${entry.sha256}`;
          sources.set(entry.file, source);
          return { ...entry, sha256: sha256(source) };
        }),
      },
    };
  }

  const [office, privacy] = OFFICE_RESET_IMAGES.slice(0, 2).map(fixture);
  const images = [record, successorRecord, office.admission, privacy.admission];
  function check(base, sources, expected) {
    const ctx = { sources, graph: graphOf(sources), violations: [], contracts: [] };
    assert.equal(installA1ResetAdmission(ctx, { base: { sources: base } }, images), expected);
    assert.deepEqual(
      ctx.violations.map(v => v.detail),
      expected ? [] : ['A1 reset candidate does not match the complete reviewed image']
    );
  }

  check(full, full, record);
  check(full, successor, successorRecord);
  check(full, office.sources, office.admission);
  check(office.sources, privacy.sources, privacy.admission);
  check(privacy.sources, privacy.sources, privacy.admission);

  for (const name of ['authority.ts', 'closure.ts']) {
    const file = `${A1_RESET_PREFIX}${name}`;
    for (const text of [full.get(file), `${privacy.sources.get(file)}\n// foreign`]) {
      check(office.sources, new Map(privacy.sources).set(file, text), null);
    }
  }
  const catalog = `${A1_RESET_PREFIX}catalog.ts`;
  const changedCatalog = `${privacy.sources.get(catalog).slice(0, -1)}!`;
  check(office.sources, new Map(privacy.sources).set(catalog, changedCatalog), null);
});
