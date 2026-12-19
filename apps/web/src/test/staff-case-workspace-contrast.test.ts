import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { assertDossierLinkContrast } from '../../e2e/gate/staff-case-workspace-contrast';

describe('dossier navigation contrast', () => {
  let surface: HTMLElement;
  beforeEach(() => {
    surface = document.createElement('section');
    surface.style.backgroundColor = 'white';
    document.body.append(surface);
  });

  afterEach(() => {
    surface.remove();
    vi.unstubAllGlobals();
  });

  function addLink(color: string) {
    const nav = document.createElement('nav');
    const link = document.createElement('a');
    link.style.color = color;
    nav.append(link);
    surface.append(nav);
    return link;
  }

  it('walks past transparent links and navigation to the opaque surface', () => {
    const link = addLink('black');
    expect(() => assertDossierLinkContrast([link])).not.toThrow();
  });

  it('stops at the nearest opaque rgba background, including black', () => {
    const link = addLink('white');
    // Preserve explicit alpha 1, which CSSOM would normally serialize as rgb().
    vi.stubGlobal('getComputedStyle', (node: Element) => {
      if (node === link) {
        return { color: 'rgba(255, 255, 255, 1)', backgroundColor: 'rgba(255, 255, 255, 0)' };
      }
      if (node === surface) return { backgroundColor: 'rgb(255, 255, 255)' };
      return { backgroundColor: 'rgba(0, 0, 0, 1)' };
    });
    expect(() => assertDossierLinkContrast([link])).not.toThrow();
  });

  it('rejects a second link just below 4.5:1 without rounding it up', () => {
    const links = [addLink('#767676'), addLink('#777777')];
    expect(() => assertDossierLinkContrast(links)).toThrow(/contrast 4\.47\d+:1 is below 4\.5:1/);
  });

  it('fails if no opaque background can be resolved', () => {
    surface.style.backgroundColor = 'rgba(255, 255, 255, 0.5)';
    const link = addLink('black');
    expect(() => assertDossierLinkContrast([link])).toThrow('No opaque background');
  });
});
