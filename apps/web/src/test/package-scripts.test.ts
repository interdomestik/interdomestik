import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const packageJsonPath = path.resolve(__dirname, '../../package.json');
const packageJson = JSON.parse(readFileSync(packageJsonPath, 'utf8')) as {
  scripts: Record<string, string>;
};

describe('web package build scripts', () => {
  it('shares the stamped webpack build and checks size only for the ordinary build', () => {
    expect(packageJson.scripts.build).toBe('pnpm run build:ci && pnpm check:size');
    expect(packageJson.scripts['build:ci']).toMatch(
      /next build --webpack && pnpm run stamp:standalone$/u
    );
    expect(packageJson.scripts['build:ci']).not.toContain('check:size');
  });
});
