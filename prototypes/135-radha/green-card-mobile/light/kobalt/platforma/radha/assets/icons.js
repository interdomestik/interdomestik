/* Seti i ikonave dhe shenjave të Radhës ("Drita Civile").
   Silueta të pastra në rrjet 24 px. Një ikonë nuk qëndron kurrë vetëm: pranë saj ka gjithmonë tekst. */
(function () {
  var S = function (d, extra) { return '<path fill="currentColor" ' + (extra || '') + ' d="' + d + '"/>'; };
  var G = function (d, w) { return '<path fill="none" stroke="currentColor" stroke-width="' + (w || 2.5) + '" stroke-linecap="round" stroke-linejoin="round" d="' + d + '"/>'; };
  var K = function (d, w) { return '<path fill="none" stroke="var(--i-ko,#fff)" stroke-width="' + (w || 2) + '" stroke-linecap="round" stroke-linejoin="round" d="' + d + '"/>'; };
  var KF = function (inner) { return '<g fill="var(--i-ko,#fff)">' + inner + '</g>'; };

  var ICONS = {
    /* --- shenja e markës Interdomestik: tri shtylla (Anëtari · Zyra · Zgjidhja) --- */
    'brand': '<rect fill="currentColor" x="3" y="10" width="4.5" height="11" rx="1.5"/><rect fill="currentColor" x="9.75" y="4" width="4.5" height="17" rx="1.5"/><rect fill="currentColor" x="16.5" y="7" width="4.5" height="14" rx="1.5"/>',
    /* --- kontejnerët e shenjave --- */
    'c-diamond': S('M12 1.6 22.4 12 12 22.4 1.6 12Z', 'stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"'),
    'c-arch': S('M3 22V11a9 9 0 0 1 18 0v11Z'),
    'c-square': '<rect fill="currentColor" x="2" y="2" width="20" height="20" rx="6"/>',
    'c-circle': '<circle fill="currentColor" cx="12" cy="12" r="10.5"/>',
    'c-slab': '<rect fill="currentColor" x="2" y="2" width="20" height="20" rx="1.5"/>',
    'c-tri': S('M12 3 22 20.5H2Z', 'stroke="currentColor" stroke-width="2.4" stroke-linejoin="round"'),
    'c-oct': S('M8.2 2h7.6L22 8.2v7.6L15.8 22H8.2L2 15.8V8.2Z'),
    'c-receipt': '<path fill="var(--i-ko,#fff)" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round" d="M3.5 2.5h17v12.5L12 21.8 3.5 15Z"/>',
    'c-dash-square': '<rect fill="none" stroke="currentColor" stroke-width="2" stroke-dasharray="3.2 2.6" x="2.5" y="2.5" width="19" height="19" rx="5"/>',
    'c-dash-circle': '<circle fill="none" stroke="currentColor" stroke-width="2" stroke-dasharray="3.2 2.6" cx="12" cy="12" r="9.5"/>',
    /* --- glifet brenda kontejnerit --- */
    'g-you': G('M6.5 12h10M12.5 7.5 17 12l-4.5 4.5'),
    'g-office': G('M6.5 8l4 4-4 4M13 8l4 4-4 4'),
    'g-wait': G('M8 6h8M8 18h8M8.5 6c0 3 7 3.5 7 6s-7 3-7 6M15.5 6c0 3-7 3.5-7 6s7 3 7 6', 2.2),
    'g-done': G('M6.5 12.5l3.7 3.7 7.3-8'),
    'g-no': G('M7.5 7.5l9 9M16.5 7.5l-9 9'),
    'g-bang': G('M12 9.5v5M12 17.6v.1', 2.6),
    'g-info': G('M12 11.2v6M12 7.2v.1', 2.6),
    'g-in': G('M12 5.5v7.5M8.5 9.8 12 13.2l3.5-3.4M8 16.5h8', 2.2),
    'g-pencil': G('M7 17l.8-3.4L15 6.4l2.6 2.6-7.2 7.2Z', 2),
    /* --- llojet e rasteve --- */
    'injury': '<path fill="currentColor" fill-opacity="0.14" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" d="M12 2.5 4.5 5.6v5.8c0 5.1 3.2 9.4 7.5 10.8 4.3-1.4 7.5-5.7 7.5-10.8V5.6Z"/><path fill="#e11d48" d="M10.5 7.5h3v3h3v3h-3v3h-3v-3h-3v-3h3Z"/>',
    'car': '<g fill="none"><path fill="currentColor" fill-opacity="0.22" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" d="M1.2 15.2 2.6 11.4a1.6 1.6 0 0 1 1.5-1.1h2.4a1.6 1.6 0 0 1 1.4.8l1.6 2.8v3.1H1.2Z"/><path fill="var(--i-ko,#fff)" d="M3.3 11.4h2.5l.8 1.8H2.7Z"/><circle fill="currentColor" cx="3.3" cy="17.8" r="1.55"/><circle fill="var(--i-ko,#fff)" cx="3.3" cy="17.8" r="0.65"/><circle fill="currentColor" cx="7.8" cy="17.8" r="1.55"/><circle fill="var(--i-ko,#fff)" cx="7.8" cy="17.8" r="0.65"/><circle fill="#f59e0b" cx="9.6" cy="14.7" r="0.75"/><path fill="currentColor" fill-opacity="0.22" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" d="M22.8 15.2 21.4 11.4a1.6 1.6 0 0 0-1.5-1.1h-2.4a1.6 1.6 0 0 0-1.4.8l-1.6 2.8v3.1h8.3Z"/><path fill="var(--i-ko,#fff)" d="M20.7 11.4h-2.5l-.8 1.8h3.9Z"/><circle fill="currentColor" cx="20.7" cy="17.8" r="1.55"/><circle fill="var(--i-ko,#fff)" cx="20.7" cy="17.8" r="0.65"/><circle fill="currentColor" cx="16.2" cy="17.8" r="1.55"/><circle fill="var(--i-ko,#fff)" cx="16.2" cy="17.8" r="0.65"/><circle fill="#f59e0b" cx="14.4" cy="14.7" r="0.75"/><path fill="#ea580c" d="m12 3.2.85 2.45 2.45.85-2.45.85L12 9.8l-.85-2.45L8.7 6.5l2.45-.85Z"/><path stroke="#ea580c" stroke-width="1.6" stroke-linecap="round" d="M12 10.6v1.9M9.6 9.3l1.1 1.4M14.4 9.3l-1.1 1.4"/></g>',
    'home': '<path fill="currentColor" fill-opacity="0.16" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" d="M4 10.5 12 3.8l8 6.7V20a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 20Z"/><path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" d="M2.2 11.2 12 3l9.8 8.2"/><path fill="#ea580c" d="M12.9 9.2 9.4 14.3h2.7l-1 4.1 3.6-5.2h-2.7Z"/>',
    'flight': '<path fill="currentColor" fill-opacity="0.22" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" d="M11 2.6c.7 0 1.2.6 1.2 1.5v3.1l5.5 3.3v1.8l-5.5-1.6v3.1l1.7 1.3v1.7l-2.9-.9-2.9.9v-1.7l1.7-1.3v-3.1l-5.5 1.6v-1.8l5.5-3.3V4.1c0-.9.5-1.5 1.2-1.5Z"/><circle fill="var(--i-ko,#fff)" cx="18.2" cy="17.6" r="4.6"/><circle fill="currentColor" fill-opacity="0.16" stroke="currentColor" stroke-width="1.6" cx="18.2" cy="17.6" r="4.2"/><path fill="none" stroke="#ea580c" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" d="M18.2 15.5v2.2l1.5 1"/>',
    'other': '<path fill="currentColor" fill-opacity="0.16" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" d="M3.5 6.5A3 3 0 0 1 6.5 3.5h11a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3h-5.6L7 21v-3.5H6.5a3 3 0 0 1-3-3Z"/><circle fill="currentColor" cx="8.3" cy="10.5" r="1.3"/><circle fill="currentColor" cx="12" cy="10.5" r="1.3"/><circle fill="currentColor" cx="15.7" cy="10.5" r="1.3"/>',
    'briefcase': '<rect fill="currentColor" fill-opacity="0.16" stroke="currentColor" stroke-width="1.65" x="3.5" y="7" width="17" height="12.5" rx="2.5"/><path fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" d="M9 7V5.2A1.2 1.2 0 0 1 10.2 4h3.6A1.2 1.2 0 0 1 15 5.2V7M4 12.2h16"/>',
    'court': '<path fill="currentColor" fill-opacity="0.16" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" d="M3 8.5 12 4l9 4.5v2H3Z"/><path fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" d="M5.5 10.5v7.5M10 10.5v7.5M14 10.5v7.5M18.5 10.5v7.5M3.5 18h17M2.5 20.5h19"/>',
    'discount': '<path fill="currentColor" fill-opacity="0.16" stroke="currentColor" stroke-width="1.65" stroke-linejoin="round" d="M4 12V5.5A1.5 1.5 0 0 1 5.5 4H12l8 8-6.5 6.5Z"/><circle fill="currentColor" cx="8.5" cy="8.5" r="1.25"/>',
    'expert': '<circle fill="currentColor" fill-opacity="0.16" stroke="currentColor" stroke-width="1.75" cx="10.5" cy="10.5" r="6.5"/><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" d="m15.3 15.3 4.7 4.7"/>',
    'perm': '<path fill="currentColor" fill-opacity="0.16" stroke="currentColor" stroke-width="1.65" stroke-linejoin="round" d="M12 20.5s-7.5-4.7-7.5-10.2A4.3 4.3 0 0 1 8.8 6c1.5 0 2.7.7 3.2 1.8C12.5 6.7 13.7 6 15.2 6a4.3 4.3 0 0 1 4.3 4.3c0 5.5-7.5 10.2-7.5 10.2Z"/><path fill="none" stroke="#e11d48" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" d="M7.5 12h2.2l1.3-2.5 2 5 1.3-2.5h2.2"/>',
    /* --- ndërfaqja --- */
    'back': G('M14.5 6 8.5 12l6 6'),
    'next': G('M9.5 6l6 6-6 6'),
    'up': G('M12 15V4.5M7 9.500l5-5 5 5M5 19.500h14'),
    'camera': S('M3 8a2 2 0 0 1 2-2h2.400l1.400-2.200h6.400L16.600 6H19a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z') + KF('<circle cx="12" cy="13" r="3.600"/>'),
    'down': G('M12 4.500V15M7 10l5 5 5-5M5 19.500h14'),
    'phone': S('M6 3h3.500l1.700 4.600-2.300 1.700a11.500 11.500 0 0 0 5.800 5.800l1.700-2.300L21 14.500V18a2 2 0 0 1-2 2A15.500 15.500 0 0 1 4 5a2 2 0 0 1 2-2Z'),
    'msg': S('M3 6.500A3.500 3.500 0 0 1 6.500 3h11A3.500 3.500 0 0 1 21 6.500v8a3.500 3.500 0 0 1-3.500 3.500H12l-5.500 4v-4A3.500 3.500 0 0 1 3 14.500Z'),
    'house': '<path fill="currentColor" fill-opacity="0.18" d="M4 10.8 12 4l8 6.8V19.5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2Z"/><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M3.5 10.5 12 3.5l8.5 7M5.5 9.5V19.5a1.5 1.5 0 0 0 1.5 1.5h10a1.5 1.5 0 0 0 1.5-1.5V9.5M9.5 21v-5.5a1.5 1.5 0 0 1 1.5-1.5h2a1.5 1.5 0 0 1 1.5 1.5V21"/>',
    'cases': '<rect fill="currentColor" fill-opacity="0.16" x="5" y="3.5" width="14" height="17" rx="2.5"/><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M7.5 3.5h7l4 4V19a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2V5.5a2 2 0 0 1 2-2ZM14.5 3.5V8h4M9 12h6M9 16h4.5"/>',
    'help': '<circle fill="currentColor" fill-opacity="0.16" cx="12" cy="12" r="9.5"/><circle fill="none" stroke="currentColor" stroke-width="2" cx="12" cy="12" r="9.5"/><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M9.6 9.4a2.5 2.5 0 1 1 3.7 2.2c-.8.5-1.3 1-1.3 1.9M12 16.8v.2"/>',
    'person': '<circle fill="currentColor" cx="12" cy="7.5" r="4.5"/>' + S('M3.500 21.500a8.500 8.500 0 0 1 17 0Z'),
    'people': '<circle fill="currentColor" cx="8.5" cy="8" r="3.8"/><circle fill="currentColor" cx="17" cy="9" r="3"/>' + S('M1.500 20.500a7 7 0 0 1 14 0ZM16.500 20.500a8.600 8.600 0 0 0-1.800-5.300 5.600 5.600 0 0 1 8 5.300Z'),
    'folder': '<path fill="currentColor" fill-opacity="0.18" d="M3 6.5A2 2 0 0 1 5 4.5h4.2l2 2.2H19a2 2 0 0 1 2 2v9.8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M3 6.5A2 2 0 0 1 5 4.5h4.2l2 2.2H19a2 2 0 0 1 2 2v9.8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2ZM3 9.5h18"/>',
    'search': G('M10.500 4a6.500 6.500 0 1 0 0 13 6.500 6.500 0 0 0 0-13ZM15.500 15.500 20 20'),
    'filter': G('M4 6.500h16M7 12h10M10 17.500h4'),
    'close': G('M6.500 6.500l11 11M17.500 6.500l-11 11'),
    'check': G('M5 12.500l4.500 4.500L19 7'),
    'plus': G('M12 5v14M5 12h14'),
    'calendar': S('M3.500 5.500h17v15h-17Z') + KF('<path d="M6 10.500h12v7.500H6Z"/>') + G('M8 3v4M16 3v4', 2.2),
    'clock': '<circle fill="currentColor" cx="12" cy="12" r="10"/>' + K('M12 6.800V12l3.600 2.200', 2.2),
    'flag': S('M4.500 2.500h2.200v19H4.500ZM6.700 4h13l-3.200 4.500 3.200 4.500h-13Z'),
    'building': S('M3.500 21V3.500h10.500V21ZM14 21V9.500h6.500V21Z') + KF('<path d="M6 6.500h2v2H6ZM9.500 6.500h2v2h-2ZM6 11h2v2H6ZM9.500 11h2v2h-2ZM6 15.500h2v2H6ZM9.500 15.500h2v2h-2ZM16.200 12.500h2v2h-2ZM16.200 16.500h2v2h-2Z"/>'),
    'shield': '<path fill="currentColor" fill-opacity="0.16" stroke="currentColor" stroke-width="1.65" stroke-linejoin="round" d="M12 2.5 4.5 5.6v5.8c0 5.1 3.2 9.4 7.5 10.8 4.3-1.4 7.5-5.7 7.5-10.8V5.6Z"/><path fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" d="m9 12 2 2 4-4.2"/>',
    'card': '<rect fill="currentColor" fill-opacity="0.14" x="3" y="5.5" width="18" height="13" rx="3.2"/><rect fill="none" stroke="currentColor" stroke-width="1.85" x="3" y="5.5" width="18" height="13" rx="3.2"/><path fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" d="M3.5 10h17"/><rect fill="currentColor" x="6" y="13" width="4" height="2.4" rx="0.8"/>',
    'bell': S('M12 2.500A6.500 6.500 0 0 0 5.500 9v4l-2 4h17l-2-4V9A6.500 6.500 0 0 0 12 2.500ZM9.500 18.800a2.500 2.500 0 0 0 5 0Z'),
    'bell-off': S('M12 2.500A6.500 6.500 0 0 0 5.500 9v4l-2 4h17l-2-4V9A6.500 6.500 0 0 0 12 2.500ZM9.500 18.800a2.500 2.500 0 0 0 5 0Z') + K('M3.500 3.500l17 17', 5.5) + G('M3.500 3.500l17 17', 2.4),
    'refresh': G('M19 12a7 7 0 1 1-2.100-5M19.200 3.500v4.200H15'),
    'eye': S('M1.500 12S5.500 5 12 5s10.500 7 10.500 7-4 7-10.500 7S1.500 12 1.500 12Z') + KF('<circle cx="12" cy="12" r="3.2"/>'),
    'lock': '<rect fill="currentColor" x="5" y="10.500" width="14" height="10.500" rx="2"/>' + G('M8.500 10.500V8a3.500 3.500 0 0 1 7 0v2.500', 2.4),
    'sun': '<circle fill="currentColor" cx="12" cy="12" r="4.600"/>' + G('M12 2.500v2.300M12 19.200v2.300M2.500 12h2.300M19.200 12h2.300M5.300 5.300l1.600 1.600M17.100 17.100l1.600 1.600M5.300 18.700l1.600-1.600M17.100 6.900l1.600-1.600', 2.2),
    'save': S('M6 3h12v18.500l-6-4.500-6 4.500Z'),
    'pencil': S('M4 20l1.200-5L15.700 4.500l3.800 3.800L9 18.800Z'),
    'list': '<rect fill="currentColor" fill-opacity="0.14" stroke="currentColor" stroke-width="1.65" x="4" y="3.5" width="16" height="17" rx="3"/><path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" d="M8.5 9h7M8.5 12.5h7M8.5 16h4.5"/>',
    'sliders': G('M4 7.500h8M17.500 7.500H20M4 16.500h2.500M12 16.500h8', 2.2) + '<circle fill="currentColor" cx="14.700" cy="7.500" r="2.700"/><circle fill="currentColor" cx="9.200" cy="16.500" r="2.700"/>',
    'sos': '<circle fill="currentColor" fill-opacity="0.14" stroke="currentColor" stroke-width="1.7" cx="12" cy="12" r="9.2"/><circle fill="none" stroke="currentColor" stroke-width="1.6" cx="12" cy="12" r="4"/><path fill="none" stroke="#ea580c" stroke-width="2" stroke-linecap="round" d="m5.5 5.5 3.6 3.6M18.5 5.5l-3.6 3.6M5.5 18.5l3.6-3.6M18.5 18.5l-3.6-3.6"/>'
  };

  var MARKS = {
    member: ['c-circle', 'g-you'],
    office: ['c-circle', 'g-office'],
    third: ['c-circle', 'g-wait'],
    done: ['c-circle', 'g-done'],
    info: ['c-circle', 'g-info'],
    warn: ['c-circle', 'g-bang'],
    error: ['c-circle', 'g-bang'],
    refused: ['c-circle', 'g-no'],
    submitted: ['c-circle', 'g-in'],
    draft: ['c-dash-circle', 'g-pencil'],
    future: ['c-dash-circle', null]
  };
  var ALIAS = { alert: 'error' };

  function sprite() {
    var out = '<svg class="sprite" width="0" height="0" aria-hidden="true" focusable="false"><defs>';
    for (var k in ICONS) out += '<symbol id="i-' + k + '" viewBox="0 0 24 24">' + ICONS[k] + '</symbol>';
    return out + '</defs></svg>';
  }
  function icon(name, cls) {
    return '<svg class="i ' + (cls || '') + '" aria-hidden="true" focusable="false"><use href="#i-' + name + '"/></svg>';
  }
  function mark(kind, cls) {
    kind = ALIAS[kind] || kind;
    var m = MARKS[kind];
    if (!m) return '';
    var h = '<span class="mark ' + (cls || '') + '" data-kind="' + kind + '"><svg aria-hidden="true" focusable="false"><use href="#i-' + m[0] + '"/></svg>';
    if (m[1]) h += '<svg aria-hidden="true" focusable="false"><use href="#i-' + m[1] + '"/></svg>';
    return h + '</span>';
  }
  function hydrate(root) {
    (root || document).querySelectorAll('.wordmark').forEach(function (el) {
      if (el.dataset.brandDone) return;
      el.dataset.brandDone = '1';
      el.insertAdjacentHTML('afterbegin', icon('brand', 'i-s'));
    });
    (root || document).querySelectorAll('[data-icon]').forEach(function (el) {
      if (el.dataset.done) return;
      el.dataset.done = '1';
      el.insertAdjacentHTML('afterbegin', icon(el.dataset.icon, el.dataset.size || ''));
    });
    (root || document).querySelectorAll('[data-mark]').forEach(function (el) {
      if (el.dataset.done) return;
      el.dataset.done = '1';
      el.insertAdjacentHTML('afterbegin', mark(el.dataset.mark, el.dataset.size || ''));
    });
  }
  window.RadhaIcons = { ICONS: ICONS, MARKS: MARKS, sprite: sprite, icon: icon, mark: mark, hydrate: hydrate };
})();
