export const NOTIFICATION_EVENT_KEYS: Readonly<Record<string, string>> = {
  claim_submitted: 'claimSubmitted',
  claim_assigned: 'claimAssigned',
  claim_status_changed: 'statusChanged',
  claim_pack_generated: 'claimPackGenerated',
  claim_pack_upgraded: 'claimPackUpgraded',
  document_requested: 'documentRequested',
  information_request_answered: 'informationRequestAnswered',
  triage_complete: 'triageComplete',
  escalation_accepted: 'escalationAccepted',
  escalation_declined: 'escalationDeclined',
  new_message: 'newMessage',
  sla_warning: 'slaWarning',
  sla_breached: 'slaBreached',
  membership_renewal: 'membershipRenewal',
  payment_verification_update: 'paymentVerificationUpdate',
  support_handoff_public_response: 'supportHandoffPublicResponse',
};

/**
 * Office-agent contact notices are written in the recipient's locale and carry fixed copy, so the
 * stored body is kept; only the title follows the viewer's locale through the catalogue.
 */
const CONTACT_NOTICE_TITLE_KEYS: Readonly<Record<string, string>> = {
  office_agent_contact_requested: 'officeAgentContactRequested',
  office_agent_contact_outcome_recorded: 'officeAgentContactOutcomeRecorded',
};

type StoredNotification = Readonly<{
  type: string;
  title?: string;
  content: string;
  actionUrl: string | null;
}>;
const staffCategories = new Set([
  'auto',
  'consumer',
  'consumer_rights',
  'contracts',
  'damaged_goods',
  'employment',
  'flight_delay',
  'housing',
  'injury',
  'insurance',
  'liability',
  'medical',
  'other',
  'property',
  'real_estate',
  'retail',
  'service_issue',
  'test',
  'travel',
  'utilities',
  'vehicle',
]);
type Translate = (key: string, values?: Record<string, string>) => string;

/** Read only a claim route identifier, never an external URL or a query parameter. */
export function notificationClaimId(notification: StoredNotification): string | null {
  if (!Object.hasOwn(NOTIFICATION_EVENT_KEYS, notification.type)) return null;
  return (
    notification.actionUrl?.match(
      /^\/(?:[a-z]{2}\/)?(?:member|dashboard|agent|staff|admin)\/claims\/([^/?#]+)(?:[?#].*)?$/
    )?.[1] ?? null
  );
}

export function storedClaimLabel(notification: StoredNotification): string | null {
  const label = notification.content.startsWith('Update on: ')
    ? notification.content.slice('Update on: '.length).trim()
    : '';
  if (!label || label === notificationClaimId(notification)) return null;
  // Some legacy producers stored a thread identifier as the claim title.
  if (/^(?:xtenant-|member-comms-|golden_|[\da-f]{8}-[\da-f]{4}-)/i.test(label)) return null;
  return label;
}

export function notificationDisplayCopy(
  notification: StoredNotification,
  t: Translate,
  resolvedClaimLabel?: string | null
): { title: string; content: string } {
  if (
    notification.type === 'staff_claim_submitted' ||
    notification.type === 'staff_member_message'
  ) {
    const category = staffCategories.has(notification.content) ? notification.content : 'other';
    return {
      title:
        !notification.title || notification.title === '—'
          ? t('staff.claimWithoutNumber')
          : notification.title,
      content: t('staff.content', {
        event: t(`events.${notification.type}.title`),
        category: t(`staff.categories.${category}`),
      }),
    };
  }
  if (Object.hasOwn(CONTACT_NOTICE_TITLE_KEYS, notification.type)) {
    return {
      title: t(`events.${CONTACT_NOTICE_TITLE_KEYS[notification.type]}.title`),
      content: notification.content,
    };
  }
  const event = Object.hasOwn(NOTIFICATION_EVENT_KEYS, notification.type)
    ? NOTIFICATION_EVENT_KEYS[notification.type]
    : 'unknown';
  const claimId = notificationClaimId(notification);
  const label = resolvedClaimLabel || storedClaimLabel(notification);
  return {
    title: t(`events.${event}.title`),
    content: claimId ? t('updateOn', { claim: label || t('yourClaim') }) : t('updateBody'),
  };
}
