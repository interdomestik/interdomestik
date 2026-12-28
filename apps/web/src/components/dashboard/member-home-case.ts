import type { CaseSummary } from '@interdomestik/domain-member';

import { toPilotDateTimeAttribute } from '@/lib/utils/date';

import type { PendingRequest } from './member-turn-region';

export const HOME_CASE_LIMIT = 3;

export function isOpenCase({ status }: CaseSummary) {
  return status !== 'resolved' && status !== 'rejected';
}

export function focusedCase(open: CaseSummary[]) {
  return (
    open.find(summary => summary.nextStep === 'member_action') ??
    (open.length === 1 ? open[0] : undefined)
  );
}

/** The existing list puts the member's turn first, then open cases, retaining list order. */
export function caseRank(summary: CaseSummary, waiting: ReadonlySet<string>) {
  if (summary.nextStep === 'member_action' || waiting.has(summary.id)) return 0;
  return isOpenCase(summary) ? 1 : 2;
}

export function caseTitle(summary: CaseSummary, fallback: string) {
  return summary.title?.trim() || summary.reference?.trim() || fallback;
}

export function previewWords(text: string, limit: number) {
  const words = text.trim().split(/\s+/u);
  return words.length > limit ? `${words.slice(0, limit).join(' ')}…` : text;
}

export function officeDeadlinePassed(dueAt: string) {
  const instant = toPilotDateTimeAttribute(dueAt);
  return instant !== undefined && Date.parse(instant) < Date.now();
}

// Requests have free text only. Match complete, explicit photo requests, never a mention
// of the chassis in the explanation or an instruction asking for something else.
const CHASSIS_PHOTO = [
  /^(?:kërkohet |mungon )?foto(?:ja)? e (?:numrit të )?shasisë[.!]?$/iu,
  /^(?:потребна е |недостига )?фотографија (?:од|на) бројот на шасијата[.!]?$/iu,
  /^(?:a )?(?:photo|photograph) of the (?:chassis number|vin)[.!]?$/iu,
  /^(?:ein )?foto der fahrgestellnummer[.!]?$/iu,
  /^fotografija broja šasije[.!]?$/iu,
];

export function asksForChassisPhoto({
  requestedInformation,
}: Pick<PendingRequest, 'requestedInformation'>) {
  const title = requestedInformation.trim().normalize('NFC');
  return CHASSIS_PHOTO.some(pattern => pattern.test(title));
}
