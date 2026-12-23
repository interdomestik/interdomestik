export type DetailLabels = Readonly<{
  collapse: string;
  contactPreference: string;
  contactPreferenceEmail: string;
  contactPreferencePhone: string;
  contactPreferenceStaffReply: string;
  contactPreferenceWhatsapp: string;
  expand: string;
  fullMessage: string;
  keptText: string;
  lifecycle: string;
  lifecycleAccepted: string;
  lifecycleClosed: string;
  lifecycleCreated: string;
  lifecyclePending: string;
  lifecycleReassigned: string;
  lifecycleReason: string;
  loading: string;
  memberReplyAt: string;
  memberReplyEmpty: string;
  memberReplyTitle: string;
  memberReplyWarning: string;
  publicResponseEmpty: string;
  publicResponseAcknowledgedAt: string;
  publicResponseAwaitingAcknowledgement: string;
  publicResponseLabel: string;
  publicResponsePlaceholder: string;
  publicResponseReadonly: string;
  publicResponseRefused: string;
  publicResponseSubmit: string;
  publicResponseTitle: string;
  publicResponseUpdate: string;
  source: string;
  sourceClaimDetail: string;
  sourceMemberHelp: string;
  sourceUnknown: string;
  unavailable: string;
}>;

export function buildSupportHandoffDetailLabels(
  t: (key: string, values?: Record<string, string>) => string
): DetailLabels {
  return {
    collapse: t('detail.collapse'),
    contactPreference: t('detail.contact_preference'),
    contactPreferenceEmail: t('detail.contact_preference_email'),
    contactPreferencePhone: t('detail.contact_preference_phone'),
    contactPreferenceStaffReply: t('detail.contact_preference_staff_reply'),
    contactPreferenceWhatsapp: t('detail.contact_preference_whatsapp'),
    expand: t('detail.expand'),
    fullMessage: t('detail.full_message'),
    keptText: t('actions.kept_text'),
    lifecycle: t('detail.lifecycle'),
    lifecycleAccepted: t('detail.lifecycle_accepted'),
    lifecycleClosed: t('detail.lifecycle_closed'),
    lifecycleCreated: t('detail.lifecycle_created'),
    lifecyclePending: t('detail.lifecycle_pending'),
    lifecycleReassigned: t('detail.lifecycle_reassigned'),
    lifecycleReason: t('detail.lifecycle_reason'),
    loading: t('detail.loading'),
    memberReplyAt: t('detail.member_reply_at', { date: '{date}' }),
    memberReplyEmpty: t('detail.member_reply_empty'),
    memberReplyTitle: t('detail.member_reply_title'),
    memberReplyWarning: t('detail.member_reply_warning'),
    publicResponseEmpty: t('detail.public_response_empty'),
    publicResponseAcknowledgedAt: t('detail.public_response_acknowledged_at', {
      date: '{date}',
    }),
    publicResponseAwaitingAcknowledgement: t('detail.public_response_awaiting_acknowledgement'),
    publicResponseLabel: t('detail.public_response_label'),
    publicResponsePlaceholder: t('detail.public_response_placeholder'),
    publicResponseReadonly: t('detail.public_response_readonly'),
    publicResponseRefused: t('detail.public_response_refused'),
    publicResponseSubmit: t('detail.public_response_submit'),
    publicResponseTitle: t('detail.public_response_title'),
    publicResponseUpdate: t('detail.public_response_update'),
    source: t('detail.source'),
    sourceClaimDetail: t('detail.source_claim_detail'),
    sourceMemberHelp: t('detail.source_member_help'),
    sourceUnknown: t('detail.source_unknown'),
    unavailable: t('detail.unavailable'),
  };
}
