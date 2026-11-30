import path from 'node:path';

import postcss from 'postcss';
import tailwindcss from 'tailwindcss';
import loadConfig from 'tailwindcss/loadConfig';
import resolveConfig from 'tailwindcss/resolveConfig';
import { expect, it } from 'vitest';

const webConfigPath = path.resolve(__dirname, '../../tailwind.config.js');
const uiConfigPath = path.resolve(__dirname, '../../../../packages/ui/tailwind.config.js');

it('builds app utilities without unresolved template interpolation', async () => {
  const { css } = await postcss([tailwindcss(webConfigPath)]).process('@tailwind utilities;', {
    from: undefined,
  });

  expect(css).toContain('.animate-wiggle');
  expect(css).toContain(String.raw`.w-\[350px\]`);
  expect(css).toContain(String.raw`.sm\:max-w-\[425px\]`);
  expect(css).toContain('.grid-cols-4');
  expect(css.match(/^.*\$\{.*$/gm)).toBeNull();
}, 30_000);

it.each([
  { name: 'web', configPath: webConfigPath, roots: ['./src', '../../packages/ui/src'] },
  {
    name: 'UI',
    configPath: uiConfigPath,
    roots: ['./src', './app', './components', '../../packages/ui/src'],
  },
])('includes stories and excludes test files from $name content', ({ configPath, roots }) => {
  const { content } = resolveConfig(loadConfig(configPath));

  expect(content).toMatchObject({
    files: [
      ...roots.map(root => `${root}/**/*.{ts,tsx}`),
      ...roots.map(root => `!${root}/**/*.{test,spec}.{ts,tsx}`),
    ],
  });
});
