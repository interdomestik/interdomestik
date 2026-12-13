export const ACTION = 'apps/web/src/actions/write.ts';
export const CORE = 'apps/web/src/actions/core.ts';
export const DEFINITION = `'use server';
import { z as schema } from 'zod';
import { defineAction as action } from '@/lib/safe-action';
const roles = ['staff'] as const;
const basis = { kind: 'role', roles } as const;
`;
export const definition = input => `export const save = action({
  name: 'fixture.save', basis, input: ${input}, subject: { type: 'none' },
  handler: async () => 1,
});`;
