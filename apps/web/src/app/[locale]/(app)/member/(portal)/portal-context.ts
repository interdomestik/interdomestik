import 'server-only';
import { cache } from 'react';
import { requireAdmittedMember } from '@/lib/privacy/require-member-acceptance';

import { evaluateNeutralOtpHost } from '@/app/api/auth/[...all]/neutral-otp-boundary';
// prettier-ignore
import { type MemberPortalCopy } from '@/components/dashboard/member-portal-runtime';
import type { MemberTurnCopy, MemberTurnResult } from '@/components/dashboard/member-turn-region';
import { LOCALES } from '@/i18n/locales';
import { resolveDefaultPublicTenantId } from '@/lib/tenant/tenant-hosts';
import { getMemberPendingInformationRequest } from '@interdomestik/domain-claims';
import { getMemberCaseSummaries, getMemberPortalMembership } from '@interdomestik/domain-member';
import * as Sentry from '@sentry/nextjs';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { headers } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import { getMemberDashboardCore } from '../_core';
import { resolveMemberActorRoleOnSession } from '../actor-role-on-session';

// prettier-ignore
type PortalMessages = Omit<MemberPortalCopy, 'actions' | 'caseEntryLabel' | 'caseLabels' | 'membershipStatus' | 'navigation' | 'referenceFallback' | 'status'> & { actions: Record<keyof MemberPortalCopy['actions'], string>; membership_status: { access_allowed: string; access_denied: string; access_label: string; current_period_end_label: string; retry: string; status_label: string; statuses: MemberPortalCopy['membershipStatus']['statuses']; unavailable: string }; navigation: Omit<MemberPortalCopy['navigation'], 'helpNow'> & { help_now: string }; next_steps: Record<'court_schedule' | 'external_response' | 'member_action' | 'review_case' | 'team_review', string>; warnings: Record<'active_in_grace' | 'grace_expired' | 'scheduled_cancel', string> };

type PortalContext =
  | Extract<Awaited<ReturnType<typeof requireAdmittedMember>>, { ok: false }>
  | {
      ok: true;
      canDraft: boolean;
      caseTask: ReturnType<typeof getMemberCaseSummaries>;
      copy: MemberPortalCopy;
      locale: (typeof LOCALES)[number];
      membershipTask: ReturnType<typeof getMemberPortalMembership>;
      memberTurnCopy: MemberTurnCopy;
      memberTurnTask: Promise<MemberTurnResult>;
    };

const portalContextMemo: (locale: string) => { pending?: Promise<PortalContext> } = cache(
  () => ({})
);

export function getMemberPortalContext(requestedLocale: string): Promise<PortalContext> {
  const memo = portalContextMemo(requestedLocale);
  memo.pending ??= loadContext();
  return memo.pending;

  async function loadContext(): Promise<PortalContext> {
    const locale = LOCALES.find(value => value === requestedLocale);
    if (!locale) notFound();
    setRequestLocale(locale);

    const admission = await requireAdmittedMember();
    if (!admission.ok) return admission;
    const { session, authority } = admission.authorized;
    const { id: memberId, role, tenantId } = session.user;
    if (!memberId || !role || !tenantId) notFound();
    const actor = resolveMemberActorRoleOnSession(role);
    if (!actor) notFound();
    // prettier-ignore
    const access = getMemberDashboardCore({ locale, role: actor, userId: memberId });
    if (access.kind === 'redirect') redirect(access.to);
    if (access.kind === 'forbidden' || actor !== 'member') notFound();

    // prettier-ignore
    const draft = evaluateNeutralOtpHost(await headers()) && (role === 'member' || role === 'user') && tenantId === resolveDefaultPublicTenantId();

    // prettier-ignore
    const [t, dashboard] = await Promise.all([getTranslations({ locale, namespace: 'claims' }), getTranslations({ locale, namespace: 'dashboard' })]);
    const cases = getMemberCaseSummaries({ authority, memberId });
    const membership = getMemberPortalMembership({ authority, memberId });
    const memberTurnTask = getMemberPendingInformationRequest(authority).then<
      MemberTurnResult,
      MemberTurnResult
    >(
      request => ({ ok: true, request }),
      error => {
        Sentry.captureException(error);
        return { ok: false };
      }
    );
    const memberTurnCopy: MemberTurnCopy = {
      title: dashboard('portal.member_turn.title'),
      office_deadline: dashboard('portal.member_turn.office_deadline'),
      office_time_zone: t('informationRequests.memberTimeZone'),
      late_upload: dashboard('portal.member_turn.late_upload'),
      insurer_deadline: dashboard('portal.member_turn.insurer_deadline'),
      insurer_unconfirmed: dashboard('portal.member_turn.insurer_unconfirmed'),
      open_request: dashboard('portal.member_turn.open_request'),
      earliest: dashboard('portal.member_turn.earliest'),
      loading: dashboard('portal.member_turn.loading'),
      error: dashboard('portal.member_turn.error'),
    };
    const portal = dashboard.raw('portal') as PortalMessages;
    const { help_now: helpNow, ...nav } = portal.navigation;
    const membershipStatus: MemberPortalCopy['membershipStatus'] = {
      accessAllowed: portal.membership_status.access_allowed,
      accessDenied: portal.membership_status.access_denied,
      accessLabel: portal.membership_status.access_label,
      currentPeriodEndLabel: portal.membership_status.current_period_end_label,
      retry: portal.membership_status.retry,
      statusLabel: portal.membership_status.status_label,
      statuses: portal.membership_status.statuses,
      unavailable: portal.membership_status.unavailable,
    };
    const status: MemberPortalCopy['status'] = value => t(`status.${value}`);
    // prettier-ignore
    const nextStep = (summary: Parameters<MemberPortalCopy['caseLabels']>[0]) => summary.nextStep === 'complete' ? status(summary.status) : portal.next_steps[summary.nextStep];
    // prettier-ignore
    const action = (bucket: keyof MemberPortalCopy['actions'], warning?: keyof PortalMessages['warnings']): MemberPortalCopy['actions'][keyof MemberPortalCopy['actions']] => ({ description: portal.description, label: portal.actions[bucket], warning: warning ? portal.warnings[warning] : null });
    const copy: MemberPortalCopy = {
      ...portal,
      // prettier-ignore
      actions: { active: action('active'), active_in_grace: action('active_in_grace', 'active_in_grace'), canceled: action('canceled'), grace_expired: action('grace_expired', 'grace_expired'), none: action('none'), scheduled_cancel: action('scheduled_cancel', 'scheduled_cancel'), trialing: action('trialing') },
      caseEntryLabel: dashboard('member_assistance.cases.open'),
      // prettier-ignore
      caseLabels: summary => ({ documentCount: t('detail.evidence'), nextStep: t('detail.progress.nextAction'), nextStepValue: nextStep(summary), reference: t('success.case_id'), referenceFallback: t('claim'), status: t('table.status'), statusValue: status(summary.status) }),
      membershipStatus,
      navigation: { ...nav, helpNow },
      referenceFallback: t('claim'),
      status,
    };

    return {
      ok: true as const,
      canDraft: draft,
      caseTask: cases,
      copy,
      locale,
      membershipTask: membership,
      memberTurnCopy,
      memberTurnTask,
    };
  }
}
