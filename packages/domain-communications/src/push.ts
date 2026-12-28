import { reportServerError } from './server-error';
import { Agent } from 'node:https';
import webPush, { type PushSubscription } from 'web-push';

import {
  readTenantAuthority,
  type TenantAuthority,
} from '@interdomestik/database/tenant-authority';
import { withTenantAuthority } from '@interdomestik/database/tenant-authority-context';
import { withTenant } from '@interdomestik/database/tenant-security';
import { pushSubscriptions, userNotificationPreferences } from '@interdomestik/database/schema';
import { and, eq } from 'drizzle-orm';
import {
  DeliveryTimeout,
  providerField,
  providerStatus,
  withDeliveryTimeout,
  type DeliveryOutcome,
} from './delivery-outcome';
import type { AuditLogger } from './types';

export type PushPayload = {
  title: string;
  body: string;
  url: string;
  icon?: string;
  badge?: string;
};

function getVapidDetails() {
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  const subject = process.env.VAPID_SUBJECT || 'mailto:support@interdomestik.com';

  if (!publicKey || !privateKey) return null;

  return {
    publicKey,
    privateKey,
    subject,
  };
}

function toWebPushSubscription(row: {
  endpoint: string;
  p256dh: string;
  auth: string;
}): PushSubscription {
  return {
    endpoint: row.endpoint,
    keys: {
      p256dh: row.p256dh,
      auth: row.auth,
    },
  };
}

export function isPushConfigured() {
  return getVapidDetails() !== null;
}

export async function sendPushOutcome(
  subscription: { endpoint: string; p256dh: string; auth: string },
  { title, body, url, icon, badge }: PushPayload,
  { timeoutMs }: { timeoutMs: number }
): Promise<DeliveryOutcome<'webpush'>> {
  const vapidDetails = getVapidDetails();
  if (!vapidDetails) {
    return {
      ok: false,
      retryable: false,
      ambiguous: false,
      preAcceptance: false,
      code: 'missing_vapid',
      detail: 'missing_vapid',
    };
  }
  const agent = new Agent();
  try {
    const response = await withDeliveryTimeout(timeoutMs, () =>
      webPush.sendNotification(
        toWebPushSubscription(subscription),
        JSON.stringify({ title, body, url, icon, badge }),
        { agent, vapidDetails, timeout: timeoutMs }
      )
    );
    const status = providerStatus(response?.statusCode);
    if (status === undefined || status < 200 || status >= 300) {
      return {
        ok: false,
        retryable: true,
        ambiguous: true,
        preAcceptance: false,
        code: 'push_unknown',
        detail: 'web-push',
      };
    }
    return { ok: true, transport: 'webpush' };
  } catch (error) {
    reportServerError('Web push delivery failed', error);
    if (error instanceof DeliveryTimeout || providerField(error, 'code') === 'ETIMEDOUT') {
      return {
        ok: false,
        retryable: true,
        ambiguous: true,
        preAcceptance: false,
        code: 'timeout',
        detail: 'web-push timeout',
      };
    }
    const status = providerStatus(providerField(error, 'statusCode'));
    const gone = status === 404 || status === 410;
    const refused = status !== undefined && [400, 401, 403, 404, 410, 413, 429].includes(status);
    return {
      ok: false,
      retryable: status === undefined || status === 408 || status === 429 || status >= 500,
      ambiguous: !refused,
      preAcceptance: refused,
      code: gone ? 'subscription_gone' : 'push_failed',
      detail: status === undefined ? 'web-push' : `web-push ${status}`,
    };
  } finally {
    agent.destroy();
  }
}

export async function sendPushToUser(
  userId: string,
  channel: 'claim_updates' | 'messages',
  payload: PushPayload,
  deps: {
    logAuditEvent?: AuditLogger;
    authority: TenantAuthority;
  }
) {
  const vapid = getVapidDetails();
  if (!vapid) {
    return { success: false, skipped: true, reason: 'missing_vapid' as const };
  }

  // Push targets are tenant-owned: preferences and subscriptions are read inside the caller's tenant.
  const { authority } = deps;
  if (!authority) {
    return { success: false, skipped: true, reason: 'missing_tenant' as const };
  }
  const { tenantId: resolvedTenantId } = readTenantAuthority(authority);

  // Respect stored preferences
  const [prefs] = await withTenantAuthority(authority, tx =>
    tx
      .select({
        pushClaimUpdates: userNotificationPreferences.pushClaimUpdates,
        pushMessages: userNotificationPreferences.pushMessages,
      })
      .from(userNotificationPreferences)
      .where(
        withTenant(
          resolvedTenantId,
          userNotificationPreferences.tenantId,
          eq(userNotificationPreferences.userId, userId)
        )
      )
      .limit(1)
  );

  const allowed =
    channel === 'claim_updates' ? (prefs?.pushClaimUpdates ?? true) : (prefs?.pushMessages ?? true);

  if (!allowed) {
    return { success: false, skipped: true, reason: 'preferences_disabled' as const };
  }

  const subscriptions = await withTenantAuthority(authority, tx =>
    tx
      .select({
        endpoint: pushSubscriptions.endpoint,
        p256dh: pushSubscriptions.p256dh,
        auth: pushSubscriptions.auth,
      })
      .from(pushSubscriptions)
      .where(
        withTenant(
          resolvedTenantId,
          pushSubscriptions.tenantId,
          eq(pushSubscriptions.userId, userId)
        )
      )
  );

  if (subscriptions.length === 0) {
    return { success: false, skipped: true, reason: 'no_subscription' as const };
  }

  webPush.setVapidDetails(vapid.subject, vapid.publicKey, vapid.privateKey);

  const body = JSON.stringify({
    title: payload.title,
    body: payload.body,
    url: payload.url,
    icon: payload.icon,
    badge: payload.badge,
  });

  const results = await Promise.all(
    subscriptions.map(async sub => {
      try {
        await webPush.sendNotification(toWebPushSubscription(sub), body);
        return { ok: true, endpoint: sub.endpoint };
      } catch (error: unknown) {
        const statusCode =
          typeof error === 'object' &&
          error !== null &&
          'statusCode' in error &&
          typeof (error as { statusCode?: unknown }).statusCode === 'number'
            ? (error as { statusCode: number }).statusCode
            : undefined;

        // Cleanup invalid/expired subscriptions.
        if (statusCode === 404 || statusCode === 410) {
          await withTenantAuthority(authority, tx =>
            tx
              .delete(pushSubscriptions)
              .where(
                withTenant(
                  resolvedTenantId,
                  pushSubscriptions.tenantId,
                  and(
                    eq(pushSubscriptions.userId, userId),
                    eq(pushSubscriptions.endpoint, sub.endpoint)
                  )
                )
              )
          );
        }

        return { ok: false, endpoint: sub.endpoint, statusCode };
      }
    })
  );

  const okCount = results.filter(r => r.ok).length;
  const failCount = results.length - okCount;

  if (deps?.logAuditEvent) {
    await deps.logAuditEvent({
      authority,
      actorId: userId,
      actorRole: 'system',
      action: 'push.sent',
      entityType: 'user',
      entityId: userId,
      metadata: {
        channel,
        okCount,
        failCount,
        title: payload.title,
        url: payload.url,
      },
    });
  }

  return { success: okCount > 0, okCount, failCount };
}
