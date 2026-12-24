'use server';

import { refresh } from 'next/cache';
import { getActionContext } from './context';
import {
  acceptSupportHandoffCore,
  closeSupportHandoffCore,
  reassignSupportHandoffCore,
} from './lifecycle.core';

function getString(formData: FormData, key: string) {
  const value = formData.get(key);
  return typeof value === 'string' ? value : '';
}

/** These plain forms show no message: after a refusal the queue is read again to show why. */
function refreshAfterRefusal(result: { success: boolean }) {
  if (!result.success) refresh();
}

function getExpectedVersion(formData: FormData) {
  const raw = getString(formData, 'expectedVersion');
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : 0;
}

export async function acceptSupportHandoff(formData: FormData) {
  const { session, authority, requestHeaders } = await getActionContext();
  const result = await acceptSupportHandoffCore({
    authority,
    handoffId: getString(formData, 'handoffId'),
    expectedVersion: getExpectedVersion(formData),
    requestHeaders,
    session,
  });
  refreshAfterRefusal(result);
}

export async function reassignSupportHandoff(formData: FormData) {
  const { session, authority, requestHeaders } = await getActionContext();
  const result = await reassignSupportHandoffCore({
    authority,
    handoffId: getString(formData, 'handoffId'),
    expectedVersion: getExpectedVersion(formData),
    nextStaffId: getString(formData, 'nextStaffId'),
    reason: getString(formData, 'reason'),
    requestHeaders,
    session,
  });
  refreshAfterRefusal(result);
}

export async function closeSupportHandoff(formData: FormData) {
  const { session, authority, requestHeaders } = await getActionContext();
  const result = await closeSupportHandoffCore({
    authority,
    handoffId: getString(formData, 'handoffId'),
    expectedVersion: getExpectedVersion(formData),
    reason: getString(formData, 'reason'),
    requestHeaders,
    session,
  });
  refreshAfterRefusal(result);
}
