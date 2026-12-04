import { afterEach, describe, expect, it, vi } from 'vitest';

import { codeLoginEnabled } from './code-login-admission';

afterEach(() => vi.unstubAllEnvs());

describe('server code-login admission', () => {
  it.each([
    ['open', true],
    ['closed', false],
    [undefined, false],
    ['', false],
    [' ', false],
    ['OPEN', false],
    ['true', false],
    ['unexpected', false],
  ])('admits only the exact open environment value (%s)', (setting, expected) => {
    vi.stubEnv('IDENTITY_CODE_LOGIN', setting);
    expect(codeLoginEnabled()).toBe(expected);
  });
});
