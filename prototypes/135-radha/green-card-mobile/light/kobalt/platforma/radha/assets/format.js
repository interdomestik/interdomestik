/* Fixed presentation for the five synthetic pilot locales. Intl provides the
   Skopje calendar parts and rounding, even in browsers with reduced locale data. */
(function () {
  var LOCALE = { sq:'sq-MK', mk:'mk-MK', sr:'sr-Latn-RS', en:'en-GB', de:'de-DE' };
  var LANG = { sq:'sq', mk:'mk', sr:'sr-Latn', en:'en', de:'de' };
  var TZ = 'Europe/Skopje';
  var NUM = new Intl.DateTimeFormat('en-GB', {
    timeZone:TZ, calendar:'gregory', numberingSystem:'latn', year:'numeric', month:'2-digit',
    day:'2-digit', hour:'2-digit', minute:'2-digit', hourCycle:'h23'
  });
  var DATA = {
    sq: { months:'janar shkurt mars prill maj qershor korrik gusht shtator tetor nëntor dhjetor',
      weekdays:'e diel|e hënë|e martë|e mërkurë|e enjte|e premte|e shtunë', comma:', ', year:'', join:' në ', short:'.', suffix:'', sep:'\u00a0', decimal:',', denar:'den', min:4 },
    mk: { months:'јануари февруари март април мај јуни јули август септември октомври ноември декември',
      weekdays:'недела|понеделник|вторник|среда|четврток|петок|сабота', comma:', ', year:' г.', join:', во ', short:'.', suffix:'', sep:'.', decimal:',', denar:'ден.', min:4 },
    sr: { months:'januar februar mart april maj jun jul avgust septembar oktobar novembar decembar',
      weekdays:'nedelja|ponedeljak|utorak|sreda|četvrtak|petak|subota', comma:', ', dayDot:'.', year:'.', join:' ', short:'.', suffix:'.', sep:'.', decimal:',', denar:'MKD', min:4 },
    en: { months:'January February March April May June July August September October November December',
      weekdays:'Sunday|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday', comma:' ', year:'', join:' at ', short:'/', suffix:'', sep:',', decimal:'.', denar:'MKD', min:4, prefix:true },
    de: { months:'Januar Februar März April Mai Juni Juli August September Oktober November Dezember',
      weekdays:'Sonntag|Montag|Dienstag|Mittwoch|Donnerstag|Freitag|Samstag', comma:', ', dayDot:'.', year:'', join:' um ', short:'.', suffix:'.', sep:'.', decimal:',', denar:'MKD', min:4 }
  };
  Object.values(DATA).forEach(function (d) {
    d.months = d.months.split(' ');
    d.weekdays = d.weekdays.split('|');
  });
  var ROUND = {
    0: new Intl.NumberFormat('en-GB', { useGrouping:false, maximumFractionDigits:0 }),
    2: new Intl.NumberFormat('en-GB', { useGrouping:false, minimumFractionDigits:2, maximumFractionDigits:2 })
  };
  function parts(s) {
    var p = {}, date = s instanceof Date ? s : new Date(s.length === 10 ? s + 'T12:00:00Z' : s);
    NUM.formatToParts(date).forEach(function (part) { p[part.type] = part.value; });
    return p;
  }
  function dateLabel(p, d) { return Number(p.day) + (d.dayDot || '') + ' ' + d.months[Number(p.month) - 1]; }
  function dateYear(p, d) { return dateLabel(p, d) + ' ' + p.year + d.year; }
  function clock(p) { return p.hour + ':' + p.minute; }
  function short(p, d) { return p.day + d.short + p.month + d.suffix; }
  function local(render) {
    return function (s, lang) { return render(parts(s), DATA[lang] || DATA.sq, lang); };
  }
  function numberValue(amount, decimals, locale) {
    var rounded = ROUND[decimals].format(Math.abs(amount)).split('.');
    var integer = rounded[0].length >= locale.min ? rounded[0].replace(/\B(?=(\d{3})+(?!\d))/g, locale.sep) : rounded[0];
    return integer + (decimals ? locale.decimal + rounded[1] : '');
  }
  var F = {
    LOCALE:LOCALE, LANG:LANG, TZ:TZ, tag:function (l) { return LOCALE[l] || LOCALE.sq; },
    businessDay:function (s) { var p = parts(s); return p.year + '-' + p.month + '-' + p.day; },
    date:local(dateYear), day:local(dateLabel), short:local(short), time:local(clock),
    weekday:local(function (p, d) {
      var n = new Date(Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day))).getUTCDay();
      return d.weekdays[n] + d.comma + dateLabel(p, d);
    }),
    dateTime:local(function (p, d) { return dateYear(p, d) + d.join + clock(p); }),
    shortTime:local(function (p, d, l) { return short(p, d) + (l === 'sr' ? ' ' : ', ') + clock(p); }),
    number:function (amount, l, decimals) {
      return (amount < 0 ? '-' : '') + numberValue(amount, decimals === 2 ? 2 : 0, DATA[l] || DATA.sq);
    },
    money:function (amount, currency, l, decimals) {
      var d = DATA[l] || DATA.sq, value = numberValue(amount, decimals ?? (currency === 'MKD' ? 0 : 2), d);
      var sign = amount < 0 ? '-' : '';
      if (currency === 'EUR') return sign + (d.prefix ? '€' + value : value + '\u00a0€');
      return sign + (d.prefix ? d.denar + '\u00a0' + value : value + '\u00a0' + d.denar);
    },
    el:function (s, l, kind) { return '<time datetime="' + s + '">' + F[kind || 'date'](s, l) + '</time>'; }
  };
  window.RadhaFormat = F;
})();
