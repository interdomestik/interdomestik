/* Gjenerues PDF 1.4 me font Unicode TrueType të integruar (ruan ë, ç, Ë, Ç). */
(function () {
  var fontCache = null;

  function parseTtf(buf) {
    var dv = new DataView(buf), u8 = new Uint8Array(buf);
    function u16(o) { return dv.getUint16(o, false); }
    function i16(o) { return dv.getInt16(o, false); }
    function u32(o) { return dv.getUint32(o, false); }
    var nTables = u16(4), tbl = {};
    for (var i = 0; i < nTables; i++) {
      var off = 12 + i * 16;
      var tag = String.fromCharCode(u8[off], u8[off + 1], u8[off + 2], u8[off + 3]);
      tbl[tag] = u32(off + 8);
    }
    var head = tbl.head, hhea = tbl.hhea, hmtx = tbl.hmtx, cmap = tbl.cmap;
    var upem = u16(head + 18);
    var bbox = [
      Math.round(i16(head + 36) * 1000 / upem),
      Math.round(i16(head + 38) * 1000 / upem),
      Math.round(i16(head + 40) * 1000 / upem),
      Math.round(i16(head + 42) * 1000 / upem)
    ];
    var ascent = Math.round(i16(hhea + 4) * 1000 / upem);
    var descent = Math.round(i16(hhea + 6) * 1000 / upem);
    var nHMetrics = u16(hhea + 34);

    // Format 4 cmap (Unicode BMP)
    var subOff = 0, nSub = u16(cmap + 2);
    for (var s = 0; s < nSub; s++) {
      var pid = u16(cmap + 4 + s * 8), eid = u16(cmap + 6 + s * 8), so = cmap + u32(cmap + 8 + s * 8);
      if (u16(so) === 4 && ((pid === 3 && eid === 1) || pid === 0)) { subOff = so; break; }
    }
    var segCount = u16(subOff + 6) / 2;
    var endOff = subOff + 14;
    var startOff = endOff + segCount * 2 + 2;
    var deltaOff = startOff + segCount * 2;
    var rangeOff = deltaOff + segCount * 2;
    var segs = [];
    for (var g = 0; g < segCount; g++) {
      segs.push({
        end: u16(endOff + g * 2),
        start: u16(startOff + g * 2),
        delta: i16(deltaOff + g * 2),
        range: u16(rangeOff + g * 2),
        rangePos: rangeOff + g * 2
      });
    }
    function gid(cp) {
      for (var k = 0; k < segs.length; k++) {
        var sg = segs[k];
        if (cp <= sg.end && cp >= sg.start) {
          if (sg.range === 0) return (cp + sg.delta) & 0xFFFF;
          var idx = sg.rangePos + sg.range + (cp - sg.start) * 2;
          var val = u16(idx);
          return val ? ((val + sg.delta) & 0xFFFF) : 0;
        }
      }
      return 0;
    }
    function width(gId) {
      var idx = gId < nHMetrics ? gId : nHMetrics - 1;
      return Math.round(u16(hmtx + idx * 4) * 1000 / upem);
    }
    return { bytes: u8, bbox: bbox, ascent: ascent, descent: descent, gid: gid, width: width };
  }

  function loadFont() {
    if (fontCache) return Promise.resolve(fontCache);
    var url = new URL('assets/fonts/geist-regular.ttf', window.location.href);
    return fetch(url, { mode: 'same-origin', credentials: 'omit', redirect: 'error' }).then(function (r) {
      if (!r.ok) throw new Error('Font fetch failed');
      return r.arrayBuffer();
    }).then(function (buf) {
      fontCache = parseTtf(buf);
      return fontCache;
    });
  }

  function hex4(n) { return ('0000' + n.toString(16).toUpperCase()).slice(-4); }

  function buildPdf(font, drawFn) {
    var used = {}; // gid -> cp
    var cmds = [];
    function enc(str) {
      var out = '<', w = 0;
      for (var i = 0; i < str.length; i++) {
        var cp = str.charCodeAt(i);
        var g = font.gid(cp) || font.gid(32);
        used[g] = cp;
        out += hex4(g);
        w += font.width(g);
      }
      return { hex: out + '>', w: w };
    }
    function text(x, y, size, str, r, g, b) {
      var e = enc(str);
      cmds.push('BT /F1 ' + size + ' Tf ' + r + ' ' + g + ' ' + b + ' rg ' + x.toFixed(1) + ' ' + y.toFixed(1) + ' Td ' + e.hex + ' Tj ET');
      return e.w * size / 1000;
    }
    function wrap(x, y, size, maxW, lineH, str, r, g, b) {
      var words = String(str).split(/\s+/), line = '', curY = y;
      for (var i = 0; i < words.length; i++) {
        var test = line ? line + ' ' + words[i] : words[i];
        var w = enc(test).w * size / 1000;
        if (w > maxW && line) {
          text(x, curY, size, line, r, g, b);
          curY -= lineH;
          line = words[i];
        } else {
          line = test;
        }
      }
      if (line) { text(x, curY, size, line, r, g, b); curY -= lineH; }
      return curY;
    }
    function rect(x, y, w, h, fillRgb, strokeRgb) {
      var s = '';
      if (fillRgb) s += fillRgb + ' rg ';
      if (strokeRgb) s += strokeRgb + ' RG 0.8 w ';
      s += x.toFixed(1) + ' ' + y.toFixed(1) + ' ' + w.toFixed(1) + ' ' + h.toFixed(1) + ' re ';
      s += (fillRgb && strokeRgb) ? 'B' : fillRgb ? 'f' : 'S';
      cmds.push(s);
    }
    function line(x1, y1, x2, y2, rgb) {
      cmds.push((rgb || '0.84 0.83 0.80') + ' RG 0.7 w ' + x1.toFixed(1) + ' ' + y1.toFixed(1) + ' m ' + x2.toFixed(1) + ' ' + y2.toFixed(1) + ' l S');
    }

    drawFn({ text: text, wrap: wrap, rect: rect, line: line });

    var gids = Object.keys(used).map(Number).sort(function (a, b) { return a - b; });
    var wArr = gids.map(function (g) { return g + ' [' + font.width(g) + ']'; }).join(' ');
    var cmapLines = gids.map(function (g) { return '<' + hex4(g) + '> <' + hex4(used[g]) + '>'; }).join('\n');
    var toUnicode = '/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n' +
      gids.length + ' beginbfchar\n' + cmapLines + '\nendbfchar\nendcmap\nCMapName currentdict /CMap defineresource pop\nend\nend\n';

    var streamStr = cmds.join('\n') + '\n';
    var encUtf8 = new TextEncoder();
    var parts = [], offsets = [0], pos = 0;
    function pushBytes(u8) { parts.push(u8); pos += u8.length; }
    function pushStr(s) { pushBytes(encUtf8.encode(s)); }
    pushStr('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
    function addObj(num, bodyFn) {
      offsets[num] = pos;
      pushStr(num + ' 0 obj\n');
      bodyFn();
      pushStr('\nendobj\n');
    }
    addObj(1, function () { pushStr('<< /Type /Catalog /Pages 2 0 R >>'); });
    addObj(2, function () { pushStr('<< /Type /Pages /Kids [3 0 R] /Count 1 >>'); });
    addObj(3, function () { pushStr('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>'); });
    addObj(4, function () {
      var b = encUtf8.encode(streamStr);
      pushStr('<< /Length ' + b.length + ' >>\nstream\n');
      pushBytes(b);
      pushStr('endstream');
    });
    addObj(5, function () { pushStr('<< /Type /Font /Subtype /Type0 /BaseFont /Geist-Regular /Encoding /Identity-H /DescendantFonts [6 0 R] /ToUnicode 8 0 R >>'); });
    addObj(6, function () { pushStr('<< /Type /Font /Subtype /CIDFontType2 /BaseFont /Geist-Regular /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor 7 0 R /CIDToGIDMap /Identity /DW 600 /W [' + wArr + '] >>'); });
    addObj(7, function () { pushStr('<< /Type /FontDescriptor /FontName /Geist-Regular /Flags 32 /FontBBox [' + font.bbox.join(' ') + '] /ItalicAngle 0 /Ascent ' + font.ascent + ' /Descent ' + font.descent + ' /CapHeight 720 /StemV 80 /FontFile2 9 0 R >>'); });
    addObj(8, function () {
      var b = encUtf8.encode(toUnicode);
      pushStr('<< /Length ' + b.length + ' >>\nstream\n');
      pushBytes(b);
      pushStr('endstream');
    });
    addObj(9, function () {
      pushStr('<< /Length ' + font.bytes.length + ' /Length1 ' + font.bytes.length + ' >>\nstream\n');
      pushBytes(font.bytes);
      pushStr('\nendstream');
    });
    var xref = pos;
    pushStr('xref\n0 10\n0000000000 65535 f \n');
    for (var n = 1; n <= 9; n++) pushStr(('0000000000' + offsets[n]).slice(-10) + ' 00000 n \n');
    pushStr('trailer\n<< /Size 10 /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n');
    return new Blob(parts, { type: 'application/pdf' });
  }

  function membershipDocumentState(p) {
    var paid = !!p && ['active', 'pastdue', 'ended'].includes(p.paymentStatus) && !!p.paidAt;
    if (!paid) return { paid: false, key: 'unconfirmed', label: 'Pa pagesë të konfirmuar' };
    var key = p.paymentStatus;
    var member = window.RadhaMember;
    var current = member?.demoProfile?.();
    if (current && current.memberNo === p.memberNo && current.email === p.email && key !== 'ended') {
      key = member.membershipAccessState();
    }
    var labels = { active: 'Aktive', pastdue: 'Në periudhë pritjeje', ended: 'E përfunduar' };
    return { paid: true, key: key, label: labels[key] };
  }

  async function download(kind, p, F, openTab) {
    var state = membershipDocumentState(p);
    if (!state.paid || !['invoice', 'proof'].includes(kind)) throw new Error('Dokumenti nuk është i disponueshëm.');
    var isInv = kind === 'invoice';
    var isHistorical = state.key === 'ended';
    var filename = isInv ? 'fatura-' + p.invoiceRef + '.pdf' : 'deshmia-' + p.memberNo + '.pdf';
    var paidDate = F.date(p.paidAt, 'sq');
    var validRange = F.date(p.validFrom, 'sq') + ' – ' + F.date(p.validTo, 'sq');
    var moneyStr = F.money(p.amount, p.currency, 'sq');
    // Hapni tabin sa është ende aktiv veprimi i përdoruesit. Fonti ngarkohet më pas.
    var preview = openTab ? window.open('about:blank', '_blank') : null;
    if (openTab && !preview) throw new Error('Shfletuesi bllokoi hapjen e PDF-së. Provoni «Shkarko».');
    if (preview) {
      preview.opener = null;
      preview.document.title = 'Po përgatitet PDF-ja';
      preview.document.body.textContent = 'Po përgatitet PDF-ja…';
    }
    try {
      var font = await loadFont();
      var blob = buildPdf(font, function (d) {
        // Header brand bar (Interdomestik deep green #133b2e)
        d.rect(0, 770, 595, 72, '0.075 0.231 0.180', null);
        d.text(44, 810, 18, 'Interdomestik', 1, 1, 1);
        d.text(44, 790, 10, 'Radha · Dokument sintetik · Simulim (pa vlerë fiskale ose ligjore)', 0.82, 0.92, 0.87);

        if (isInv) {
          d.text(44, 732, 20, 'Fatura e pagesës', 0.08, 0.11, 0.18);
          d.text(44, 712, 11, 'Referenca e faturës: ' + p.invoiceRef + '   ·   Gjendja: E paguar (simulim)', 0.30, 0.34, 0.40);

          d.rect(44, 595, 507, 98, '0.98 0.98 0.96', '0.84 0.83 0.80');
          d.text(60, 670, 10, 'TË DHËNAT E ANËTARIT', 0.35, 0.39, 0.44);
          d.text(60, 650, 12, 'Emri dhe mbiemri: ' + p.name, 0.08, 0.11, 0.18);
          d.text(60, 632, 11, 'Email: ' + p.email, 0.20, 0.24, 0.30);
          d.text(60, 614, 11, 'Numri i anëtarit: ' + p.memberNo + '   ·   Data e pagesës: ' + paidDate, 0.20, 0.24, 0.30);

          // Invoice table
          d.rect(44, 535, 507, 30, '0.94 0.95 0.93', '0.84 0.83 0.80');
          d.text(56, 546, 10, 'Artikulli', 0.08, 0.11, 0.18);
          d.text(230, 546, 10, 'Periudha', 0.08, 0.11, 0.18);
          d.text(410, 546, 10, 'Monedha', 0.08, 0.11, 0.18);
          d.text(475, 546, 10, 'Totali', 0.08, 0.11, 0.18);

          d.rect(44, 495, 507, 40, '1 1 1', '0.84 0.83 0.80');
          d.text(56, 511, 11, p.plan, 0.08, 0.11, 0.18);
          d.text(230, 511, 10, validRange, 0.20, 0.24, 0.30);
          d.text(410, 511, 11, p.currency, 0.20, 0.24, 0.30);
          d.text(475, 511, 11, moneyStr, 0.075, 0.231, 0.180);

          d.rect(44, 445, 507, 36, '0.91 0.96 0.92', '0.72 0.86 0.76');
          d.text(56, 459, 12, 'Totali i paguar dhe i konfirmuar: ' + moneyStr, 0.075, 0.231, 0.180);

          d.text(44, 405, 10, 'Përshkrimi: Pagesë vjetore për periudhën e shënuar në këtë faturë.', 0.30, 0.34, 0.40);
          d.text(44, 387, 10, 'Shënim: Ky dokument është gjeneruar si simulim brenda prototipit Radha.', 0.35, 0.39, 0.44);
        } else {
          d.text(44, 732, 20, isHistorical ? 'Dëshmi historike e anëtarësisë' : 'Dëshmia e anëtarësisë', 0.08, 0.11, 0.18);
          d.text(44, 712, 11, 'Gjendja: ' + state.label + ' (simulim)   ·   Numri i anëtarit: ' + p.memberNo, 0.075, 0.231, 0.180);

          d.rect(44, 570, 507, 122, '0.98 0.98 0.96', '0.84 0.83 0.80');
          d.text(60, 668, 10, 'TË DHËNAT E ANËTARËSISË', 0.35, 0.39, 0.44);
          d.text(60, 646, 13, 'Anëtare / Anëtar: ' + p.name, 0.08, 0.11, 0.18);
          d.text(60, 626, 11, 'Numri i anëtarit: ' + p.memberNo + '   ·   Email: ' + p.email, 0.20, 0.24, 0.30);
          d.text(60, 606, 11, 'Plani: ' + p.plan + ' (' + moneyStr + ')', 0.20, 0.24, 0.30);
          d.text(60, 586, 11, 'Aktivizimi: ' + paidDate + '   ·   Periudha e paguar: ' + validRange, 0.20, 0.24, 0.30);

          if (isHistorical) {
            d.wrap(44, 535, 11, 507, 17, 'Kjo është kopje historike e periudhës së paguar. Anëtarësia ka përfunduar dhe kjo dëshmi nuk vërteton mbulim të vlefshëm sot.', 0.20, 0.24, 0.30);
          } else {
            d.text(44, 535, 13, 'Shërbimet e anëtarësisë', 0.08, 0.11, 0.18);
            d.line(44, 528, 551, 528);
            var y = 508;
            y = d.wrap(44, y, 10.5, 507, 16, '1. Mbledhja e dokumenteve: ju tregojmë çfarë duhet dhe si ta ngarkoni (p.sh. procesverbal policie, raport mjekësor, fletë fluturimi).', 0.16, 0.20, 0.25) - 6;
            y = d.wrap(44, y, 10.5, 507, 16, '2. Përgatitja dhe përcjellja e kërkesës: kur jepni autorizimin, e përcjellim kërkesën te siguruesi ose pala tjetër.', 0.16, 0.20, 0.25) - 6;
            y = d.wrap(44, y, 10.5, 507, 16, '3. Ndjekja e rastit: shihni kush e ka radhën, kur zyra kontrollon dhe afatin e përditësimit të radhës.', 0.16, 0.20, 0.25) - 6;
            y = d.wrap(44, y, 10.5, 507, 16, '4. Kufijtë: anëtarësia nuk është sigurim dhe nuk premtojmë rezultatin e një rasti.', 0.30, 0.34, 0.40) - 14;

            d.rect(44, y - 54, 507, 56, '0.94 0.95 0.93', '0.84 0.83 0.80');
            d.text(60, y - 20, 11, 'Kontakti i zyrës: +389 2 000 0000 (hën–pre 08:00–16:00) ose te «Mesazhet e rastit»', 0.08, 0.11, 0.18);
            d.text(60, y - 38, 10, 'Shënim: Ky dokument është gjeneruar si simulim brenda prototipit Radha.', 0.35, 0.39, 0.44);
          }
        }

        d.line(44, 56, 551, 56);
        d.text(44, 38, 9, 'Interdomestik · Prototipi Radha (Varianti B) · Dokument sintetik i simuluar', 0.40, 0.44, 0.48);
      });
      return deliver(blob, filename, preview);
    } catch (error) {
      if (preview && !preview.closed) preview.close();
      throw error;
    }
  }

  function deliver(blob, filename, preview) {
    var url = URL.createObjectURL(blob);
    try {
      if (preview) {
        if (preview.closed) throw new Error('Tabi i PDF-së u mbyll. Provoni përsëri.');
        preview.location.replace(url);
      } else {
        var a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        try { a.click(); } finally { a.remove(); }
      }
    } finally {
      setTimeout(function () { URL.revokeObjectURL(url); }, preview ? 60000 : 4000);
    }
    return filename;
  }

  function downloadCaseConfirmation(dossier, F) {
    return loadFont().then(function (font) {
      var blob = buildPdf(font, function (d) {
        d.rect(0, 770, 595, 72, '0.075 0.231 0.180', null);
        d.text(44, 810, 18, 'Interdomestik', 1, 1, 1);
        d.text(44, 790, 10, 'Radha · Dokument sintetik · Simulim (pa vlerë ligjore)', 0.82, 0.92, 0.87);
        d.text(44, 732, 20, 'Konfirmimi i paraqitjes së kërkesës', 0.08, 0.11, 0.18);
        d.text(44, 700, 12, 'Referenca e dosjes: ' + dossier.ref, 0.08, 0.11, 0.18);
        d.text(44, 678, 12, 'U mor më: ' + F.dateTime(dossier.submittedAt, 'sq'), 0.08, 0.11, 0.18);
        var lines = ['Kërkesa e marrë: ' + dossier.title];
        if (dossier.fl) lines.push('Numri i fluturimit: ' + dossier.fl);
        if (dossier.dt) lines.push('Data e fluturimit: ' + F.date(dossier.dt, 'sq'));
        if (dossier.date) lines.push('Data e ngjarjes: ' + F.date(dossier.date, 'sq'));
        if (dossier.place) {
          var place = dossier.place.length > 200 ? dossier.place.slice(0, 200) + '…' : dossier.place;
          lines.push('Vendi i ngjarjes: ' + place);
        }
        if (dossier.dueAt) lines.push('Përditësimi i radhës: ' + F.date(dossier.dueAt, 'sq') + ' (afat simulimi).');
        lines.push('Hollësitë e plota të kërkesës i gjeni te dosja.');
        var y = 646;
        lines.forEach(function (line) { y = d.wrap(44, y, 11, 500, 18, line, 0.20, 0.24, 0.30) - 6; });
        d.line(44, 56, 551, 56);
        d.text(44, 38, 9, 'Interdomestik · Prototipi Radha · Konfirmim sintetik', 0.40, 0.44, 0.48);
      });
      return deliver(blob, 'konfirmimi-' + dossier.ref + '.pdf', false);
    });
  }

  async function downloadFinalCaseLetter(ref, payment) {
    if (!/^CLM-[A-Z]{2}-\d{4}-\d{6}$/.test(ref) || payment.stage !== 'paid' ||
        !payment.orderAt || !payment.creditAt || !payment.closedAt) {
      throw new Error('Letra përfundimtare nuk është e disponueshme.');
    }
    var font = await loadFont();
    var blob = buildPdf(font, function (d) {
      d.rect(0, 770, 595, 72, '0.075 0.231 0.180', null);
      d.text(44, 810, 18, 'Interdomestik', 1, 1, 1);
      d.text(44, 790, 10, 'Radha · Dokument sintetik · Simulim (pa vlerë ligjore)', 0.82, 0.92, 0.87);
      d.text(44, 732, 20, 'Letra përfundimtare e pagesës së dëmit', 0.08, 0.11, 0.18);
      d.text(44, 700, 12, 'Referenca e dosjes: ' + ref, 0.08, 0.11, 0.18);
      var lines = [
        'Transferimi u urdhërua më ' + RadhaFormat.date(payment.orderAt, 'sq') + '.',
        'Kreditimi u konfirmua më ' + RadhaFormat.date(payment.creditAt, 'sq') + '.',
        'Pagesa u mbyll më ' + RadhaFormat.date(payment.closedAt, 'sq') + '.',
        'Dokumentet dhe mesazhet mbeten të hapshme te Dosjet e mia.'
      ];
      var y = 665;
      lines.forEach(function (line) { y = d.wrap(44, y, 11, 500, 18, line, 0.20, 0.24, 0.30) - 6; });
    });
    return deliver(blob, 'letra-perfundimtare-' + ref + '.pdf', false);
  }

  var ARCHIVE_DOCUMENTS = {
    'letra-perfundimtare.pdf': ['Letra përfundimtare', 'CLM-MK-2025-000091', 'Kopje arkivore e letrës që shënon mbylljen e dosjes së provës.'],
    'letra-perfundimtare-2025.pdf': ['Letra përfundimtare', 'CLM-MK-2025-000091', 'Dosja e provës është mbyllur. Kjo letër tregon ku gjendet vendimi në arkiv.'],
    'polica-e-sigurimit.pdf': ['Polica e sigurimit', 'CLM-MK-2026-000142', 'Shembull i dokumentit që zyra kontrollon para shqyrtimit të kërkesës.'],
    'kerkesa-per-procesverbal.pdf': ['Kërkesa për procesverbal', 'CLM-MK-2026-000142', 'Shembull i kërkesës së zyrës për procesverbalin e policisë.'],
    'preventivi-riparimit-catise.pdf': ['Preventivi për riparimin e çatisë', 'CLM-MK-2026-000148', 'Shembull i preventivit që zyra mori për vlerësim.'],
    'raporti-bagazhit-austrian.pdf': ['Raporti i bagazhit', 'CLM-MK-2026-000149', 'Shembull i raportit të bagazhit për shqyrtim nga linja ajrore.']
  };

  // Arkivë fikse e provës me dy ilustrime PNG të gjeneruara dhe një skedar lexome.
  var DEMO_PHOTOS_ZIP = [
    'UEsDBBQAAAAIAAAAg12UaB9TRgAAAEUAAAAKAAAAbGV4b21lLnR4dAtKTMlIVHBS0FcIzswtzcnM1VNwqVTIzC',
    'ktLinKzE1VKM7MK0ktycxOBYrnF2clKjj7+Or6eusaGRiZ6RoYGBiaGOlxAQBQSwMEFAAAAAgAAACDXYoKGYL6',
    'AAAACwEAAA0AAABmb3RvLXBhcmEucG5n6wzwc+flkuJiYGDg9fRwCQLSCUDswMEEJLPCnkYCqUueLo4hFbfeXt',
    '7IyeQo0HZx7ZEYltkbmLiNjDfozN7AyHzwAp/P0cvC126mvnt3UPz/G5sbRTtjTYMcGTgEFBwaGBiZVMAkC5AL',
    'Ii8UNYT9jn0NFXEwdJDlO9fMAVYrxrHlXl4c9/5tSfaCF26/Ptz76ttmhtqa2gWBX+u4Fky83i7xdzM/h8CCHo',
    'f2y4Yb5rOr3JcPOyQevX/fcj/hBfnmPhn7LS98aDv51px9li/QylNMX3bMfy6+oM9h3wyYdQ0sHAEB/p3f0xmT',
    'JL+6AH3H4Onq57LOKaEJAFBLAwQUAAAACAAAAINdLSug0ggBAAAUAQAADAAAAGZvdG8tcGFzLnBuZ+sM8HPn5Z',
    'LiYmBg4PX0cAkC0glA7MDBBCSzwp5GAqnbni6OIRW33l7eyMlkKNH2cPaROBbuam31AgVrbvUCuekFjNwHL/Hm',
    '8D+eW/DPctKPA9H1T+oV7n6tu+why+TQwMDIxMIhoAAhgVxOEPmPPWPj/ad8YAFGJhFmk8MHnyowMbGsuF+525',
    'OZZYXtgqdVV/VlkjL28y3Yfr1d2ve2PuuLx6+Ze9XeizOafPolsDj+GyMjU4jShYclPG9eM7a+X176sHtnvP1y',
    'P7EFC6W1bp3nm3Iv4G5d2YI0oL0Bmg7njy/dy3CW40k3J9ROFo8GBtavTE1vCkS9vs3aDPQmg6ern8s6p4QmAF',
    'BLAQIUAxQAAAAIAAAAg12UaB9TRgAAAEUAAAAKAAAAAAAAAAAAAACAAQAAAABsZXhvbWUudHh0UEsBAhQDFAAA',
    'AAgAAACDXYoKGYL6AAAACwEAAA0AAAAAAAAAAAAAAIABbgAAAGZvdG8tcGFyYS5wbmdQSwECFAMUAAAACAAAAI',
    'NdLSug0ggBAAAUAQAADAAAAAAAAAAAAAAAgAGTAQAAZm90by1wYXMucG5nUEsFBgAAAAADAAMArQAAAMUCAAAA',
    'AA=='
  ].join('');

  async function downloadArchive(filename) {
    if (filename === 'fotot-e-vendit.zip') {
      var photos = Uint8Array.from(atob(DEMO_PHOTOS_ZIP), function (byte) { return byte.charCodeAt(0); });
      return deliver(new Blob([photos], { type: 'application/zip' }), filename, false);
    }
    if (!Object.hasOwn(ARCHIVE_DOCUMENTS, filename)) throw new Error('Dokumenti nuk është i disponueshëm.');
    var documentInfo = ARCHIVE_DOCUMENTS[filename];
    var font = await loadFont();
    var blob = buildPdf(font, function (d) {
      d.rect(0, 770, 595, 72, '0.075 0.231 0.180', null);
      d.text(44, 810, 18, 'Interdomestik', 1, 1, 1);
      d.text(44, 790, 10, 'Radha · Dokument sintetik · Simulim (pa vlerë ligjore)', 0.82, 0.92, 0.87);
      d.text(44, 732, 20, documentInfo[0], 0.08, 0.11, 0.18);
      d.text(44, 700, 12, 'Referenca e dosjes: ' + documentInfo[1], 0.08, 0.11, 0.18);
      d.wrap(44, 666, 11, 500, 18, documentInfo[2], 0.20, 0.24, 0.30);
    });
    return deliver(blob, filename, false);
  }

  window.RadhaPdf = { membershipDocumentState: membershipDocumentState, download: download, downloadCaseConfirmation: downloadCaseConfirmation, downloadArchive: downloadArchive, downloadFinalCaseLetter: downloadFinalCaseLetter };
})();
