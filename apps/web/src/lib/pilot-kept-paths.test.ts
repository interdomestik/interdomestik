// @vitest-environment node
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

import { readSources } from './pilot-sales-admission.test-support';

// WP-10 line 7: sign-in, activation by link, password reset, claims, messages, the expiry notice,
// the roster opt-out link, the tracking link and a share pack ask neither pilot switch, so closing
// them cannot stop service. pilot-kept-paths.behaviour.test.ts runs those paths with both switches
// closed: that is the proof. This scan is a tripwire for honest mistakes: it shows a new file that
// asks the public-intake switch, directly or through the public offer. The sales switch has its own
// closed list (pilot-sales-admission.contract.test.ts).
const intakeReaders = [
  'authorizeOpenPublicIntake',
  'isPublicCheckoutOpen',
  'isPublicIntakeOpen',
  'isPublicIntakeOpenForTenant',
  'readFreeStartDraftIntakeOpen',
  'readPilotSwitch',
  'readPublicOffer',
];
const intakeReader = new RegExp(String.raw`\b(?:${intakeReaders.join('|')})\b`, 'u');
// The exact exports of the two modules that answer from the switch for a public page. Another
// export, also an alias, must be added here and to the readers above, so no caller escapes the list.
// A re-export elsewhere names the reader and is found by the list itself.
const readerExports = {
  'apps/web/src/lib/tenant/public-intake-admission.ts': [
    'authorizeOpenPublicIntake',
    'isPublicCheckoutOpen',
    'isPublicIntakeOpenForTenant',
  ],
  'apps/web/src/lib/tenant/public-offer.ts': ['PublicOffer', 'readPublicOffer'],
};

// A list, not a set: a value beside a type of the same name is one export more.
const sorted = (names: string[]) => [...names].sort((a, b) => a.localeCompare(b));

/** Every name a module exports, from its syntax; a form without a name of its own is spelled out. */
function exportedNames(file: string, text: string): string[] {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  return source.statements.flatMap(statement => {
    if (ts.isExportAssignment(statement)) return ['default'];
    if (ts.isExportDeclaration(statement)) {
      const clause = statement.exportClause;
      return clause && ts.isNamedExports(clause)
        ? clause.elements.map(element => element.name.text)
        : [statement.getText()];
    }
    const modifiers = ts.canHaveModifiers(statement) ? ts.getModifiers(statement) : undefined;
    const marked = (kind: ts.SyntaxKind) => modifiers?.some(modifier => modifier.kind === kind);
    if (!marked(ts.SyntaxKind.ExportKeyword)) return [];
    if (marked(ts.SyntaxKind.DefaultKeyword)) return ['default'];
    if (ts.isVariableStatement(statement)) {
      return statement.declarationList.declarations.map(({ name }) => name.getText());
    }
    const { name } = statement as ts.DeclarationStatement;
    return [name ? name.getText() : statement.getText()];
  });
}

const intakeCallers = [
  'apps/web/src/actions/admin-settings/pilot-switches.core.ts',
  'apps/web/src/actions/claim-pack-internal.ts',
  'apps/web/src/actions/different-email-recovery.core.ts',
  'apps/web/src/actions/free-start-drafts/lifecycle.core.ts',
  'apps/web/src/actions/free-start-drafts/write-admission.core.ts',
  'apps/web/src/actions/free-start/submit.core.ts',
  // The login page asks for one link only; the sign-in itself never does (behaviour test).
  'apps/web/src/app/[locale]/(auth)/login/_core.entry.tsx',
  'apps/web/src/app/[locale]/(site)/business-membership/_core.entry.tsx',
  'apps/web/src/app/[locale]/(site)/pricing/_core.entry.tsx',
  'apps/web/src/app/[locale]/page.tsx',
  'apps/web/src/app/api/auth/[...all]/neutral-otp-route.ts',
  'apps/web/src/app/api/auth/[...all]/route.ts',
  'apps/web/src/lib/actions/business-membership-lead-internal.ts',
  'apps/web/src/lib/auth/different-email-recovery-store.ts',
  'apps/web/src/lib/auth/user-authority-assignment.ts',
  'apps/web/src/lib/tenant/public-intake-admission.ts',
  'apps/web/src/lib/tenant/public-offer.ts',
  'packages/database/src/free-start-drafts.ts',
  'packages/database/src/free-start-drafts/intake.ts',
  'packages/database/src/pilot-switch.ts',
  // The daily check of suspension trigger (b) reads the sales switch; it admits and refuses nothing.
  'packages/domain-membership-billing/src/pilot-triggers/closed-sales.ts',
];

describe('paths that stay open while the pilot switches are closed', () => {
  it('lets only the listed public entries ask the public intake switch', () => {
    const asking = [...readSources()]
      .filter(([file, text]) => !file.includes('-test-mocks.') && intakeReader.test(text))
      .map(([file]) => file);
    expect(new Set(asking)).toEqual(new Set(intakeCallers));
  });

  it.each(Object.entries(readerExports))('knows every export of %s', (file, names) => {
    const text = readSources().get(file) ?? '';
    expect(sorted(exportedNames(file, text))).toEqual(sorted(names));
  });

  it('sees an export in each form', () => {
    const forms = `export const alias = readPublicOffer; export { a as b, c };
      export default a; export * from './x'; export async function d() {} const hidden = 1;
      export default async function e() {} export type F = 1; export const F = 1;`;
    expect(exportedNames('forms.ts', forms)).toEqual([
      'alias',
      'b',
      'c',
      'default',
      "export * from './x';",
      'd',
      'default',
      'F',
      'F',
    ]);
  });
});
