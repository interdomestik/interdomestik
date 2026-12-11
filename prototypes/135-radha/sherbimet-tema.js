(function () {
  'use strict';

  const requested = new URLSearchParams(location.search);
  const theme = 'light';
  const requestedPalette = requested.get('palette');
  const palette = 'kobalt';
  const assets = '../green-card-mobile/' + theme + '/' + palette + '/platforma/radha/assets/';
  document.documentElement.dataset.palette = palette;

  for (const name of ['tokens', 'radha', 'layout', 'sipas-rolit']) {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.dataset.svcTheme = name;
    link.href = assets + name + '.css';
    document.head.append(link);
  }
})();
