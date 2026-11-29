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
  expect(css.match(/^.*\$\{.*$/gm)).toBeNull();
});

it.each([
  { name: 'web', configPath: webConfigPath, roots: ['./src', '../../packages/ui/src'] },
  {
    name: 'UI',
    configPath: uiConfigPath,
    roots: ['./src', './app', './components', '../../packages/ui/src'],
  },
])('excludes test and story files from $name content', ({ configPath, roots }) => {
  const { content } = resolveConfig(loadConfig(configPath));

  expect(content).toMatchObject({
    files: expect.arrayContaining(roots.map(root => `!${root}/**/*.{test,spec,stories}.{ts,tsx}`)),
  });
});
