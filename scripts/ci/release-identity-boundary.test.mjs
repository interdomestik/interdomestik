import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { parseSource } from './contract-test-inputs.mjs';

test('release identity does not import release artifact modules', () => {
  const dir = join(import.meta.dirname, 'release-identity');
  for (const entry of readdirSync(dir, { recursive: true, withFileTypes: true })) {
    if (!entry.name.endsWith('.mjs') || entry.isDirectory()) continue;
    const file = join(entry.parentPath, entry.name);
    const { texts } = parseSource(file, readFileSync(file, 'utf8'));
    assert.ok(
      texts.every(text => !/(?:^|\/)release-artifact(?:\/|$)/u.test(text)),
      `${file} references release-artifact`
    );
  }
});
