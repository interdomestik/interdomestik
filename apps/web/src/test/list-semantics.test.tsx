import fs from 'node:fs';
import path from 'node:path';
import { PublicBenefits, PublicMembership, PublicTrust, Row, RowList } from '@interdomestik/ui';
import { render } from '@testing-library/react';
import postcss from 'postcss';
import { describe, expect, it } from 'vitest';

/* Safari with VoiceOver drops list semantics when a list has `list-style: none`, which Tailwind's
   reset gives every list. The standard's lists take an empty marker instead. */

const STYLES = path.resolve(__dirname, '../../../../packages/ui/src/styles');
const read = (file: string) => fs.readFileSync(path.join(STYLES, file), 'utf8');
const sheets = [...read('wp18.css').matchAll(/'\.\/(.*?)'/g)].map(match => read(match[1]));

function matches(element: Element, selector: string) {
  try {
    return element.matches(selector);
  } catch {
    return false; // a pseudo-element or a state that jsdom does not know
  }
}

/** Every list-style declaration of the standard that reaches the element, with its selector. */
function listStyles(element: Element) {
  const found: { selector: string; declaration: string }[] = [];
  for (const css of sheets) {
    postcss.parse(css).walkDecls(/^list-style(-type)?$/, ({ parent, prop, value }) => {
      for (const selector of (parent as postcss.Rule).selectors) {
        if (matches(element, selector)) found.push({ selector, declaration: `${prop}: ${value}` });
      }
    });
  }
  return found;
}

const benefit = (title: string) => ({ icon: <svg />, title, text: 'Një rresht.' });

const lists = (
  <>
    <RowList>
      <Row title="Një" />
    </RowList>
    <PublicBenefits
      title="Përfitimet"
      intro="Një fjali."
      items={[benefit('Një'), benefit('Dy'), benefit('Tre')]}
    />
    <PublicMembership
      title="Anëtarësia"
      facts={['Fakti i parë']}
      action={{ href: '/pricing', label: 'Shikoni anëtarësinë' }}
      card={{ label: 'Karta', title: 'Emri i anëtarit', sampleLabel: 'Shembull' }}
    />
    <PublicTrust
      title="Besimi"
      facts={[
        { title: 'Kush jemi', text: 'Fakt.' },
        { title: 'Çfarë nuk bëjmë', text: 'Fakt.' },
      ]}
    />
  </>
);

describe('the lists of the design standard stay lists in Safari', () => {
  it('give every list in the scope an empty marker that beats the reset, and never none', () => {
    const { container } = render(<div data-wp18-theme="public">{lists}</div>);
    const found = [...container.querySelectorAll('ul, ol')];

    expect(found).toHaveLength(4);
    for (const list of found) {
      const styles = listStyles(list);
      expect(styles.map(style => style.declaration)).toEqual(["list-style-type: ''"]);
      // Tailwind's reset is `ol, ul, menu`: an attribute in the selector outranks it.
      expect(styles[0].selector).toContain('[data-wp18-theme]');
      expect(list.classList.contains('list-none')).toBe(false);
    }
  });
});
