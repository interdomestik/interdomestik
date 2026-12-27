import { defineConfig } from 'vitest/config';

// Unit cases of the browser helpers. The main configuration reads only src/.
export default defineConfig({
  test: { environment: 'node', include: ['e2e/**/*.vitest.ts'] },
});
