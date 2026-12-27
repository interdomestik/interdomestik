import { routing } from './routing';
export const MESSAGE_NAMESPACES = [
  'about',
  'accidentJourney',
  'admin',
  'admin-audit-log',
  'admin-branches',
  'admin-claims',
  'admin-commissions',
  'admin-common',
  'admin-crm',
  'admin-dashboard',
  'admin-failed-deliveries',
  'admin-leads',
  'admin-settings',
  'admin-users',
  'agent',
  'agent-claims',
  'agent-commissions',
  'agent-crm',
  'agent-members',
  'agent-toolkit',
  'auth',
  'claimCategories',
  'claims',
  'claims-tracking',
  'commercialTerms',
  'common',
  'coverageMatrix',
  'consumerRights',
  'dashboard',
  'diaspora',
  'documents',
  'entityDisclosure',
  'evidence',
  'faq',
  'features',
  'flightJourney',
  'footer',
  'freeStart',
  'freeStartResult',
  'freeStartResultEvidence',
  'help',
  'hero',
  'howItWorks',
  'howMembershipWorks',
  'injuryJourney',
  'legal',
  'legal-acceptance',
  'legal-documents',
  'memberBenefits',
  'membership',
  'membership-success',
  'messaging',
  'metadata',
  'nav',
  'nps',
  'notifications',
  'partners',
  'pricing',
  'propertyJourney',
  'services',
  'servicesPage',
  'settings',
  'sponsors',
  'sponsorOptOut',
  'sponsorTasks',
  'stats',
  'staff-correspondence',
  'staff-crm',
  'testimonials',
  'timeline',
  'trust',
  'trustStats',
  'voiceClaim',
  'wizard',
] as const;
export type MessageNamespace = (typeof MESSAGE_NAMESPACES)[number];
export const BASE_NAMESPACES = ['common'] as const;
export const HOME_NAMESPACES = [
  'accidentJourney',
  'flightJourney',
  'injuryJourney',
  'propertyJourney',
  'nav',
  'hero',
  'freeStart',
  'trust',
  'trustStats',
  'memberBenefits',
  'howMembershipWorks',
  'voiceClaim',
  'testimonials',
  'pricing',
  'commercialTerms',
  'faq',
  'footer',
] as const;
// prettier-ignore
export const SITE_NAMESPACES = ['about', 'pricing', 'services', 'legal', 'entityDisclosure', 'sponsorOptOut', 'nps'] as const;
export const AUTH_NAMESPACES = ['auth'] as const;
export const APP_NAMESPACES = [
  'entityDisclosure',
  'common',
  'nav',
  'dashboard',
  'diaspora',
  'membership',
  'membership-success',
  'claims',
  'claims-tracking',
  'claimCategories',
  'wizard',
  'documents',
  'evidence',
  'help',
  'settings',
  'legal-acceptance',
  'messaging',
  'notifications',
  'timeline',
  'consumerRights',
  'voiceClaim',
] as const;
export const AGENT_NAMESPACES = [
  'common',
  'nav',
  'dashboard',
  'agent',
  'agent-commissions',
  'agent-claims',
  'agent-crm',
  'agent-members',
  'agent-toolkit',
  'claims',
  'claims-tracking',
  'messaging',
  'notifications',
  'settings',
  'sponsors',
  'pricing',
] as const;
export const STAFF_NAMESPACES = [
  'common',
  'nav',
  'dashboard',
  'agent',
  'agent-commissions',
  'agent-claims',
  'claims',
  'claims-tracking',
  'evidence',
  'messaging',
  'notifications',
  'settings',
  'staff-correspondence',
  'staff-crm',
  'sponsors',
  'sponsorTasks',
  'membership',
  'pricing',
] as const;
export const ADMIN_NAMESPACES = [
  'admin',
  'common',
  'nav',
  'dashboard',
  'admin-common',
  'admin-crm',
  'admin-dashboard',
  'admin-failed-deliveries',
  'admin-audit-log',
  'admin-users',
  'admin-claims',
  'admin-commissions',
  'admin-branches',
  'admin-settings',
  'admin-leads',
  'settings',
  'agent',
  'agent-commissions',
  'agent-claims',
  'agent-crm',
  'agent-members',
  'claims',
  'claims-tracking',
  'evidence',
  'messaging',
  'notifications',
  'sponsors',
  'sponsorTasks',
  'membership',
  'pricing',
  'staff-correspondence',
] as const;
import { mergeMessages } from './utils/merge';
type LoadAllMessagesOptions = { strict?: boolean };
async function loadNamespaceMessages(
  locale: string,
  namespace: MessageNamespace,
  options: LoadAllMessagesOptions = {}
) {
  const strict = options.strict === true;
  try {
    const mod = await import(`../messages/${locale}/${namespace}.json`);
    let messages = mod.default;
    if (locale !== routing.defaultLocale) {
      try {
        const fallback = await import(`../messages/${routing.defaultLocale}/${namespace}.json`);
        messages = mergeMessages(fallback.default, messages);
      } catch {
        if (strict) {
          throw new Error(
            `[i18n] Missing fallback messages file for locale=${routing.defaultLocale} namespace=${namespace}`
          );
        }
        // Fallback might fail if the file doesn't exist, just use what we have.
      }
    }
    return messages;
  } catch {
    if (strict) {
      throw new Error(`[i18n] Missing messages file for locale=${locale} namespace=${namespace}`);
    }
    try {
      const fallback = await import(`../messages/${routing.defaultLocale}/${namespace}.json`);
      return fallback.default;
    } catch {
      return {};
    }
  }
}

export async function loadMessagesForNamespaces(
  locale: string,
  namespaces: readonly MessageNamespace[],
  options: LoadAllMessagesOptions = {}
) {
  const modules = await Promise.all(
    namespaces.map(namespace => loadNamespaceMessages(locale, namespace, options))
  );
  return modules.reduce((acc, curr) => mergeMessages(acc, curr), {});
}

export async function loadAllMessages(locale: string, options: LoadAllMessagesOptions = {}) {
  const modules = await Promise.all(
    MESSAGE_NAMESPACES.map(namespace => loadNamespaceMessages(locale, namespace, options))
  );

  return modules.reduce((acc, curr) => mergeMessages(acc, curr), {});
}
export { pickMessages } from './pick-messages';
