import { describe, expect, it } from 'vitest';

import { createAgentLeadSchema } from '../server/create-agent-lead';
import { leadContent } from './lead-request-key';

const contact = {
  leadKind: 'company',
  firstName: 'Arta',
  lastName: 'Krasniqi',
  email: 'arta@example.com',
  phone: '+38344111222',
  companyName: 'Demo Sh.p.k.',
  teamSize: '11-25',
  notes: 'Call in the evening',
  consentConfirmed: true,
};

describe('leadContent', () => {
  it.each(Object.keys(contact).filter(field => !['leadKind', 'consentConfirmed'].includes(field)))(
    'is equal exactly when the server reads the same %s',
    field => {
      const value = contact[field as keyof typeof contact] as string;
      for (const text of [value, ` ${value} `, value.toUpperCase(), `${value}1`]) {
        const other = { ...contact, [field]: text };
        const sameForServer =
          JSON.stringify(createAgentLeadSchema.safeParse(other).data) ===
          JSON.stringify(createAgentLeadSchema.parse(contact));
        expect(leadContent(other) === leadContent(contact)).toBe(sameForServer);
      }
    }
  );
});
