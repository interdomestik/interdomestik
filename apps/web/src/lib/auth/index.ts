import { betterAuth } from 'better-auth';
import { authConfig } from './config';
import { authRequestAuthority } from './auth-request-authority';
import { withCodeLoginApi } from './code-login-api';
import { databaseHooks } from './hooks';
import { authProviders } from './providers';
import { databaseAdapter, userSchemaConfig } from './schema';

const instance = betterAuth({
  ...authConfig,
  database: databaseAdapter,
  databaseHooks,
  hooks: { before: authRequestAuthority },
  user: userSchemaConfig,
  ...authProviders,
});

export const auth = { ...instance, api: withCodeLoginApi(instance.api) };
