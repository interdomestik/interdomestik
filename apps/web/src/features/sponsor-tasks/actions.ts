'use server';

import { refresh } from 'next/cache';
import { runSponsorTaskAction, type TaskActionResult } from './tasks.core';

/** A finished task must not come back from the browser's copy of the list. */
async function runTask(input: unknown): Promise<TaskActionResult> {
  const result = await runSponsorTaskAction(input);
  if (result.ok) refresh();
  return result;
}

function field(form: unknown, name: string): FormDataEntryValue | null {
  return form instanceof FormData ? form.get(name) : null;
}

export async function recordEvidenceAction(form: unknown): Promise<TaskActionResult> {
  return runTask({
    kind: 'evidence',
    intentId: field(form, 'intentId'),
    paidUntil: field(form, 'paidUntil'),
    evidenceId: field(form, 'evidenceId'),
  });
}

export async function closeHandoverAction(form: unknown): Promise<TaskActionResult> {
  return runTask({
    kind: 'close',
    intentId: field(form, 'intentId'),
    disposition: field(form, 'disposition'),
  });
}

export async function acknowledgeChargeAction(form: unknown): Promise<TaskActionResult> {
  return runTask({ kind: 'acknowledge', chargeId: field(form, 'chargeId') });
}
