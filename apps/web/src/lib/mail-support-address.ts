const DEFAULT_SUPPORT_EMAIL = 'support@interdomestik.com';

/** The contact address printed in service mails. */
export function mailSupportAddress(): string {
  return process.env.NEXT_PUBLIC_SUPPORT_EMAIL?.trim() || DEFAULT_SUPPORT_EMAIL;
}
