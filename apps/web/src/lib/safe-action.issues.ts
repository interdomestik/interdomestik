import { z } from 'zod';

import { isSnapshotRecord } from './safe-action.check-def';

// How a refused input is described: field paths and issue codes, never a submitted value.

export const formatSnapshotIssue: z.core.$ZodErrorMap = issue => {
  if (
    issue.code !== 'invalid_type' ||
    !isSnapshotRecord(issue.input) ||
    !Object.hasOwn(issue.input, 'constructor')
  ) {
    return undefined;
  }
  // Zod's locale maps infer the type from constructor.name on non-plain objects.
  // A plain copy for localization retains the fields without using the submitted constructor.
  const config = z.config();
  const { unwrapMessage } = z.core.util;
  return (
    unwrapMessage(config.customError?.(issue)) ??
    unwrapMessage(config.localeError?.({ ...issue, input: { ...issue.input } })) ??
    'Invalid input'
  );
};

/** `{ "a.b": "too_small" }`: the path and zod issue code, never the input value. */
export function issuesOf(error: z.ZodError): Record<string, string> {
  const issues: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.map(String).join('.') || '_root';
    // Own keys only: a field named like an Object.prototype member is still recorded (r2 B13).
    if (!Object.hasOwn(issues, key)) {
      Object.defineProperty(issues, key, {
        value: issue.code,
        enumerable: true,
        writable: true,
        configurable: true,
      });
    }
  }
  return issues;
}
