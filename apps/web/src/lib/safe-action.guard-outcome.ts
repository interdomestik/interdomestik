import { actionFailure, type ActionFailure } from './safe-action.failure';

export type GuardOutcome =
  | { kind: 'value'; value: unknown; snapshot: unknown }
  | { kind: 'invalid'; failure: ActionFailure; snapshot: unknown }
  | { kind: 'thrown'; error: unknown; snapshot: unknown }
  | { kind: 'defect'; snapshot: unknown; reason?: 'thenable_refinement' | 'async_parse' };

export type Invalid = Extract<GuardOutcome, { kind: 'invalid' }>;

export function invalid(path = '_root', issue = 'invalid_type', snapshot: unknown = null): Invalid {
  return {
    kind: 'invalid',
    snapshot,
    failure: actionFailure('VALIDATION_ERROR', undefined, { issues: { [path]: issue } }),
  };
}
