import { expect, vi } from 'vitest';

const hoisted = vi.hoisted(() => ({ locale: 'en' }));

vi.mock('next-intl/server', () => ({
  getTranslations: vi.fn((namespace?: string | { locale: string; namespace?: string }) =>
    Promise.resolve((key: string) => {
      const locale = hoisted.locale;
      const ns = typeof namespace === 'string' ? namespace : namespace?.namespace;
      if (typeof namespace !== 'string') expect(namespace?.locale).toBe(hoisted.locale);

      if (ns === 'claims-tracking.status') {
        const statusTranslations: Record<string, Record<string, string>> = {
          en: {
            negotiation: 'Negotiation',
          },
          sq: {
            negotiation: 'Negociim',
          },
        };

        return statusTranslations[locale]?.[key] ?? key;
      }

      const translationsByLocale: Record<string, Record<string, string>> = {
        en: {
          'details.sla_status_label': 'SLA Status',
          'details.sla_phase.running': 'Running',
          'details.sla_phase.incomplete': 'Waiting for member information',
          'details.sla_phase.not_applicable': 'Not active',
          'details.verification_guidance':
            'Case status is verification. Specific duties appear only in the information requests recorded on this case.',
          'details.branch_manager_readonly_notice':
            'Branch managers can review claim status and member context here, but assignment, messaging, and claim actions remain staff-only in the pilot.',
          'details.staff_claim.section_title': 'Claim',
          'details.staff_claim.status': 'Status',
          'details.staff_claim.updated': 'Updated',
          'details.staff_claim.submitted': 'Submitted',
          'details.staff_member.section_title': 'Member',
          'details.name': 'Name',
          'details.staff_member.membership_number': 'Membership #',
          'details.staff_matter_allowance.section_title': 'Matter allowance',
          'details.staff_matter_allowance.used_this_year': 'Used this year',
          'details.staff_matter_allowance.remaining_this_year': 'Remaining this year',
          'details.staff_matter_allowance.plan_allowance': 'Plan allowance',
          'details.staff_agent.section_title': 'Agent',
          'details.staff_note.section_title': 'Latest status note',
          'details.staff_note.empty': 'No public status notes yet.',
          'details.staff_note.history_title': 'Public status history',
          'details.messages': 'Messages',
          'details.workspace.back': 'Back to case list',
          'details.workspace.nav_label': 'Case sections',
          'details.workspace.reference_label': 'Case reference',
          'details.workspace.handling': 'Handling actions',
          'details.workspace.requests': 'Information requests',
          'details.workspace.context': 'Case context',
          'details.workspace.basis': 'Basis of the claim',
          'details.workspace.procedure': 'Claim procedure',
          'details.workspace.history': 'Status history',
        },
        sq: {
          'memberCase.phase.talks': 'Bisedime',
          'details.sla_status_label': 'Statusi i SLA-së',
          'details.sla_phase.running': 'Në rrjedhë',
          'details.sla_phase.incomplete': 'Në pritje të informacionit nga anëtari',
          'details.sla_phase.not_applicable': 'Jo aktiv',
          'details.verification_guidance':
            'Statusi i rastit është verifikim. Detyrat konkrete shfaqen vetëm në kërkesat për informacion të regjistruara për këtë rast.',
          'details.branch_manager_readonly_notice':
            'Menaxherët e degës mund të rishikojnë statusin e rastit dhe kontekstin e anëtarit këtu, por caktimi, mesazhet dhe veprimet mbi rastin mbeten vetëm për stafin në pilot.',
          'details.staff_claim.section_title': 'Rasti',
          'details.staff_claim.status': 'Statusi',
          'details.staff_claim.updated': 'Përditësuar',
          'details.staff_claim.submitted': 'Dorëzuar',
          'details.staff_member.section_title': 'Anëtari',
          'details.name': 'Emri',
          'details.staff_member.membership_number': 'Nr. anëtarësie',
          'details.staff_matter_allowance.section_title': 'Kuota e rastit',
          'details.staff_matter_allowance.used_this_year': 'Përdorur këtë vit',
          'details.staff_matter_allowance.remaining_this_year': 'Mbetur këtë vit',
          'details.staff_matter_allowance.plan_allowance': 'Kuota e planit',
          'details.staff_agent.section_title': 'Agjenti',
          'details.staff_note.section_title': 'Shënimi i fundit i statusit',
          'details.staff_note.empty': 'Nuk ka ende shënime publike të statusit.',
          'details.staff_note.history_title': 'Historiku publik i statusit',
          'details.messages': 'Mesazhet',
          'details.workspace.back': 'Kthehu te lista e rasteve',
          'details.workspace.nav_label': 'Seksionet e rastit',
          'details.workspace.reference_label': 'Referenca e rastit',
          'details.workspace.handling': 'Veprimet e trajtimit',
          'details.workspace.requests': 'Kërkesat për informacion',
          'details.workspace.context': 'Konteksti i rastit',
          'details.workspace.basis': 'Baza e kërkesës',
          'details.workspace.procedure': 'Procedura e kërkesës',
          'details.workspace.history': 'Historiku i statusit',
        },
      };

      return translationsByLocale[locale]?.[key] || key;
    })
  ),
  setRequestLocale: vi.fn((locale: string) => {
    hoisted.locale = locale;
  }),
}));
