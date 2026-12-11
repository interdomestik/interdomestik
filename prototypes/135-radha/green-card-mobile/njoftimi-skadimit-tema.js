'use strict';

const expiryNoticeAppearance = (() => {
  const parameters = new URLSearchParams(location.search);
  const chosenPalette = parameters.get('palette');
  const palette = 'kobalt';
  const theme = 'light';
  const directory = theme + '/' + palette + '/platforma/radha/';
  document.documentElement.dataset.palette = palette;
  for (const filename of ['tokens.css', 'radha.css']) {
    const sheet = document.createElement('link');
    sheet.rel = 'stylesheet';
    sheet.href = directory + 'assets/' + filename;
    sheet.setAttribute('blocking', 'render');
    document.head.append(sheet);
  }
  return Object.freeze({ directory });
})();
