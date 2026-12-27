import claimsEn from '@/messages/en/claims.json';
import claimsSq from '@/messages/sq/claims.json';
import claimsMk from '@/messages/mk/claims.json';
import claimsSr from '@/messages/sr/claims.json';
import trackingEn from '@/messages/en/claims-tracking.json';
import trackingSq from '@/messages/sq/claims-tracking.json';
import trackingMk from '@/messages/mk/claims-tracking.json';
import trackingSr from '@/messages/sr/claims-tracking.json';
import messagingEn from '@/messages/en/messaging.json';
import messagingSq from '@/messages/sq/messaging.json';
import messagingMk from '@/messages/mk/messaging.json';
import messagingSr from '@/messages/sr/messaging.json';
import notificationsEn from '@/messages/en/notifications.json';
import notificationsSq from '@/messages/sq/notifications.json';
import notificationsMk from '@/messages/mk/notifications.json';
import notificationsSr from '@/messages/sr/notifications.json';

export const locales = [
  {
    locale: 'en',
    tracking: trackingEn,
    claims: claimsEn,
    messaging: messagingEn,
    notifications: notificationsEn,
  },
  {
    locale: 'sq',
    tracking: trackingSq,
    claims: claimsSq,
    messaging: messagingSq,
    notifications: notificationsSq,
  },
  {
    locale: 'mk',
    tracking: trackingMk,
    claims: claimsMk,
    messaging: messagingMk,
    notifications: notificationsMk,
  },
  {
    locale: 'sr',
    tracking: trackingSr,
    claims: claimsSr,
    messaging: messagingSr,
    notifications: notificationsSr,
  },
] as const;
