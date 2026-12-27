import * as Sentry from '@sentry/nextjs';

import { assertPilotDeploymentEnv } from './lib/pilot-deployment-env';
import { assertRenderingBuildMode } from './lib/rendering-build-mode';
import type { BuiltSettings } from './lib/startup-settings/hosted-settings';
import { assertStartupSettings } from './lib/startup-settings/startup-check';

export function register() {
  try {
    assertPilotDeploymentEnv(process.env, process.env.INTERDOMESTIK_BUILT_PILOT_ENV);
    assertRenderingBuildMode(
      process.env.INTERDOMESTIK_BUILT_CSP_NONCE_MODE,
      process.env.CSP_NONCE_MODE
    );
    if (process.env.NEXT_RUNTIME === 'nodejs') {
      // The literal reads are the values that the build compiled in.
      assertStartupSettings(
        process.env,
        {
          NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL,
          NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
          NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
          NEXT_PUBLIC_SENTRY_DSN: process.env.NEXT_PUBLIC_SENTRY_DSN,
          NEXT_PUBLIC_SUPABASE_EVIDENCE_BUCKET: process.env.NEXT_PUBLIC_SUPABASE_EVIDENCE_BUCKET,
          NEXT_PUBLIC_SUPABASE_POLICY_BUCKET: process.env.NEXT_PUBLIC_SUPABASE_POLICY_BUCKET,
        } satisfies BuiltSettings,
        line => console.info(line)
      );
    }
  } catch (error) {
    let message = 'Invalid startup configuration.';
    if (error instanceof Error) {
      message = error.message;
    }
    console.error(message);
    if (process.env.NEXT_RUNTIME === 'nodejs') {
      process.exit(1);
    }
    throw error;
  }

  if (process.env.NEXT_RUNTIME === 'nodejs') {
    import('./sentry.server.config');

    // Hardening: Prevent process crash on client disconnects during E2E/Load tests
    process.on('uncaughtException', (err: unknown) => {
      const error = err as { code?: string; message?: string };
      if (
        error?.code === 'ECONNRESET' ||
        error?.message === 'aborted' ||
        error?.message?.includes?.('EPIPE')
      ) {
        // Ignore client disconnects
        return;
      }
      console.error('Uncaught Exception:', err);
      process.exit(1);
    });

    process.on('unhandledRejection', (reason: unknown) => {
      const error = reason as { code?: string; message?: string };
      if (error?.code === 'ECONNRESET' || error?.message === 'aborted') return;
      console.error('Unhandled Rejection:', reason);
    });
  }

  if (process.env.NEXT_RUNTIME === 'edge') {
    import('./sentry.edge.config');
  }
}

export const onRequestError = Sentry.captureRequestError;
