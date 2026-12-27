import { describe, expect, it } from 'vitest';

const catalogues = import.meta.glob('/src/messages/*/{membership,membership-success,help}.json', {
  eager: true,
  import: 'default',
});

// memberBenefits.json is not read by any shown page and has no structured owner in the
// modularity guard outside German, so it stays as on main until that owner exists.
describe('member contact and welcome copy', () => {
  it.each(['sq', 'mk', 'en', 'de', 'sr'])(
    'makes no availability or 60-second promise in %s',
    locale => {
      for (const name of ['membership', 'membership-success', 'help']) {
        const catalogue = catalogues[`/src/messages/${locale}/${name}.json`];
        expect(catalogue).toBeDefined();
        expect(
          JSON.stringify(catalogue).match(
            /\b(?:24\s*\/\s*7|60\s+(?:second|sekond|sekund|секунд))/giu
          ),
          name
        ).toBeNull();
      }
    }
  );

  // Most Macedonian pages write the brand in Latin letters; a mixed-script word is never right.
  it('writes the brand in one script on the Macedonian welcome page', () => {
    const membership = catalogues['/src/messages/mk/membership.json'];
    expect(JSON.stringify(membership)).toContain('Добредојдовте во Interdomestik!');
  });
});
