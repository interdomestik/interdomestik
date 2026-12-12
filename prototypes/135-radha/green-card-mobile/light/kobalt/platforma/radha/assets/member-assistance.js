/* Kërkesat sintetike që ndahen mes pamjeve të anëtarit dhe degës në të njëjtin shfletues. */
(function () {
  var keyPrefix = 'radha-member-assistance-v1:';
  var topics = {
    road: 'Asistencë në rrugë',
    accident: 'Orientim pas një aksidenti',
    information: 'Pyetje për një afat ose shërbim',
    other: 'Çështje tjetër'
  };
  var statusLabels = { open: 'Në pritje të zyrës', accepted: 'Zyra e mori në punë', closed: 'Kërkesa është mbyllur' };
  var refPattern = /^AST-(?:MK|KS)-[0-9A-F]{12}$/;

  function memberContext() {
    if (!sessionStorage.getItem('radha-matrix-ctx')) return null;
    var ctx = RadhaMatrix.getCtx();
    var profile = RadhaMatrix.PROFILES[ctx.key];
    return ctx.role === 'member' && profile && profile.role === 'member' && profile.userId === ctx.userId &&
      profile.tenantId === ctx.tenantId && profile.branchId === ctx.branchId ? ctx : null;
  }

  function officeContext(writable) {
    if (!sessionStorage.getItem('radha-matrix-ctx')) return null;
    var ctx = RadhaMatrix.getCtx();
    var profile = RadhaMatrix.PROFILES[ctx.key];
    if (!profile || profile.role !== ctx.role || profile.userId !== ctx.userId ||
        profile.tenantId !== ctx.tenantId || profile.branchId !== ctx.branchId) return null;
    return (ctx.role === 'staff' || (!writable && ctx.role === 'branch_manager')) ? ctx : null;
  }

  function branchPrefix(ctx) {
    return keyPrefix + [ctx.tenantId, ctx.branchId, ''].map(encodeURIComponent).join(':');
  }

  function read(ctx, id) {
    if (!ctx || !refPattern.test(id)) return null;
    var raw = localStorage.getItem(branchPrefix(ctx) + id);
    var value;
    try { value = JSON.parse(raw || 'null'); }
    catch (error) { return null; }
    return value && value.id === id && value.tenant === ctx.tenantId && value.branch === ctx.branchId &&
      typeof value.memberId === 'string' && typeof value.createdAt === 'string' &&
      Number.isFinite(Date.parse(value.createdAt)) && Object.hasOwn(statusLabels, value.status) ? value : null;
  }

  function write(ctx, request) {
    var key = branchPrefix(ctx) + request.id;
    var value = JSON.stringify(request);
    localStorage.setItem(key, value);
    if (localStorage.getItem(key) !== value) throw Error('Ruajtja nuk u konfirmua. Provoni përsëri.');
  }

  function list(ctx) {
    if (!ctx) return [];
    var prefix = branchPrefix(ctx);
    return Object.keys(localStorage).filter(function (key) { return key.startsWith(prefix); })
      .map(function (key) { return read(ctx, key.slice(prefix.length)); }).filter(Boolean)
      .sort(function (first, second) { return second.createdAt.localeCompare(first.createdAt); });
  }

  function availableDossiers() {
    var ctx = memberContext();
    if (!ctx) return [];
    var refs = new Set(Object.keys(RadhaMatrix.CASES).concat(
      RadhaMember.submittedCases().map(function (item) { return item.ref; })
    ));
    return Array.from(refs).filter(function (ref) {
      var access = RadhaMatrix.checkAccess('member', ref, ctx);
      return access.allowed && access.dossier.state !== 'draft' && access.dossier.state !== 'closed' && access.dossier.branchId === ctx.branchId;
    });
  }

  function create(formData) {
    var ctx = memberContext();
    if (!ctx) throw Error('Zgjidhni profilin e anëtarit përpara dërgimit.');
    var topic = String(formData.get('topic') || '');
    var description = String(formData.get('description') || '').trim();
    var phone = String(formData.get('phone') || '').trim();
    var caseRef = String(formData.get('caseRef') || '');
    if (!Object.hasOwn(topics, topic) || !description || description.length > 350 ||
        !/^[+\d][\d\s().-]{6,23}$/.test(phone) || phone.replace(/\D/g, '').length < 7) {
      throw Error('Zgjidhni temën dhe shkruani një përshkrim e një numër telefoni të vlefshëm.');
    }
    if (caseRef && !availableDossiers().includes(caseRef)) throw Error('Zgjidhni një dosje tuajën që është ende e hapur.');
    var hex = Array.from(crypto.getRandomValues(new Uint8Array(6)), function (byte) {
      return byte.toString(16).padStart(2, '0');
    }).join('').toUpperCase();
    var id = 'AST-' + (ctx.tenantId === 'tenant_ks' ? 'KS-' : 'MK-') + hex;
    var now = new Date().toISOString();
    write(ctx, {
      id: id, tenant: ctx.tenantId, branch: ctx.branchId, memberId: ctx.userId,
      title: topics[topic], description: description, phone: phone, caseRef: caseRef,
      channel: 'Portali i anëtarit', urgency: 'E zakonshme', status: 'open',
      next: 'Lexoni kërkesën dhe përcaktoni hapin e radhës.', createdAt: now, updatedAt: now
    });
    return id;
  }

  function project(request, ctx) {
    var linkedCase = Object.hasOwn(request, 'ref') ? request.ref : request.caseRef;
    return { id: request.id, title: request.title, status: request.status, date: request.createdAt,
      updatedAt: request.updatedAt, method: request.method, meeting: request.method === 'field' ? request.meeting : '',
      due: request.due, publicUpdate: request.publicUpdate || '',
      caseRef: linkedCase && RadhaMatrix.checkAccess('member', linkedCase, ctx).allowed ? linkedCase : ''
    };
  }

  function memberRequests() {
    var ctx = memberContext();
    return ctx ? list(ctx).filter(function (request) { return request.memberId === ctx.userId; })
      .map(function (request) { return project(request, ctx); }) : [];
  }

  function officeList() {
    return list(officeContext(false));
  }

  function officeRead(id) {
    return read(officeContext(false), id);
  }

  function officeSave(id, previous, patch) {
    var ctx = officeContext(true);
    var current = read(ctx, id);
    if (!current || JSON.stringify(current) !== JSON.stringify(previous)) {
      throw Error('Kërkesa ndryshoi. Rifreskoni faqen përpara se të vazhdoni.');
    }
    write(ctx, Object.assign({}, current, patch, { updatedAt: new Date().toISOString() }));
  }

  window.RadhaMemberAssistance = {
    topics: topics, statusLabels: statusLabels, memberContext: memberContext, availableDossiers: availableDossiers,
    create: create, memberRequests: memberRequests, officeList: officeList, officeRead: officeRead, officeSave: officeSave,
    isRequestId: function (id) { return refPattern.test(id); },
    changed: function (event) { return event.storageArea === localStorage && !!event.key && event.key.startsWith(keyPrefix); }
  };
})();
