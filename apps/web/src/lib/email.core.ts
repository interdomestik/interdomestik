import { paddleDunningEmailDeps as dunningSenders } from '@interdomestik/domain-communications/email';
import { formatPilotDate } from '@/lib/utils/date';

export * from '@interdomestik/domain-communications/email';

/** The past-due senders with the app's date format, so a mail never shows the server's own. */
export const paddleDunningEmailDeps = {
  ...dunningSenders,
  formatDate: (date: Date, locale: string) => formatPilotDate(date, locale, ''),
};
