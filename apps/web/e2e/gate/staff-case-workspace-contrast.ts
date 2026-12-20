// Playwright serializes this entire callback for evaluateAll in the browser.
export function assertDossierLinkContrast(links: Element[]) {
  const opaqueLuminance = (color: string) => {
    if (color === 'transparent') return null;
    const channels = /^rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)$/.exec(color);
    if (!channels) throw new Error(`Unsupported dossier color: ${color}`);
    if (Number(channels[4] ?? 1) !== 1) return null;
    const [r, g, b] = channels.slice(1, 4).map(value => {
      const n = Number(value) / 255;
      return n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };

  const backdrop = (link: Element) => {
    for (let node: Element | null = link; node; node = node.parentElement) {
      const luminance = opaqueLuminance(getComputedStyle(node).backgroundColor);
      if (luminance !== null) return luminance;
    }
    throw new Error('No opaque background found for dossier link');
  };

  if (links.length === 0) throw new Error('No visible dossier links');
  for (const link of links) {
    const fg = opaqueLuminance(getComputedStyle(link).color);
    if (fg === null) throw new Error('Expected an opaque dossier link color');
    const bg = backdrop(link);
    const ratio = (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05);
    if (ratio < 4.5) {
      throw new Error(`Dossier link "${link.textContent}" contrast ${ratio}:1 is below 4.5:1`);
    }
  }
}
