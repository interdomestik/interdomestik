'use server';

import { authorizeSessionTenant } from '@/lib/tenant-authority.server';
import { refresh } from 'next/cache';
import { headers } from 'next/headers';

import {
  completeAgentLeadFollowUpCore,
  scheduleAgentLeadFollowUpCore,
} from './agent-crm-follow-up.core';

function getString(formData: FormData, key: string) {
  const value = formData.get(key);
  return typeof value === 'string' ? value : '';
}

/** These plain forms show no message: after a refusal the lead is read again to show why. */
function refreshAfterRefusal(result: { success: boolean }) {
  if (!result.success) refresh();
}

export async function scheduleAgentLeadFollowUp(formData: FormData) {
  const requestHeaders = await headers();
  const authorized = await authorizeSessionTenant(requestHeaders);

  const result = await scheduleAgentLeadFollowUpCore({
    description: getString(formData, 'description') || null,
    leadId: getString(formData, 'leadId'),
    requestHeaders,
    scheduledAt: getString(formData, 'scheduledAt'),
    session: authorized?.session ?? null,
    authority: authorized?.authority ?? null,
    subject: getString(formData, 'subject') || 'Follow up',
  });
  refreshAfterRefusal(result);
}

export async function completeAgentLeadFollowUp(formData: FormData) {
  const requestHeaders = await headers();
  const authorized = await authorizeSessionTenant(requestHeaders);

  const result = await completeAgentLeadFollowUpCore({
    activityId: getString(formData, 'activityId'),
    expectedLifecycleVersion: getString(formData, 'expectedLifecycleVersion') || null,
    leadId: getString(formData, 'leadId'),
    requestHeaders,
    session: authorized?.session ?? null,
    authority: authorized?.authority ?? null,
    source: getString(formData, 'source') || null,
  });
  refreshAfterRefusal(result);
}
