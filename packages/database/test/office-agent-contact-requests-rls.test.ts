import test from 'node:test';
import { proveOfficeContact } from './office-agent-contact-requests-rls.proof';

test('office contact request RLS requires current office or sole attributed agent authority', t =>
  proveOfficeContact(t));
