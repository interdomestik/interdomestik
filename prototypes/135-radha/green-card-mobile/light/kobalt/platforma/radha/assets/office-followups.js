(function () {
  var prefix = 'radha-office-flow:';
  var allowedFlows = ['intake', 'correspondence', 'assistance', 'payout'];
  var officeRoles = ['staff', 'branch_manager', 'admin', 'tenant_admin'];
  var dayFormat = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit'
  });
  var openedProfile = sessionStorage.getItem('radha-matrix-ctx');
  window.addEventListener('pagehide', function (event) {
    if (event.persisted) document.documentElement.setAttribute('data-radha-page-frozen', '');
  });
  window.addEventListener('pageshow', function (event) {
    if (!event.persisted) return;
    if (!RadhaMatrix.syncProfile() || openedProfile !== sessionStorage.getItem('radha-matrix-ctx')) {
      location.replace('kalimi-b.html#matrix-switcher');
      return;
    }
    document.documentElement.removeAttribute('data-radha-page-frozen');
  });
  function context() {
    return sessionStorage.getItem('radha-matrix-ctx') ? RadhaMatrix.getCtx() : null;
  }
  function branchKey(ctx) {
    return prefix + encodeURIComponent(ctx.tenantId) + ':' + encodeURIComponent(ctx.branchId) + ':';
  }
  function storageKey(ctx, flow, id) {
    if (!allowedFlows.includes(flow) || typeof id !== 'string' || !id.trim()) throw Error('Referenca e punës nuk u njoh.');
    return branchKey(ctx) + flow + ':' + encodeURIComponent(id);
  }
  function dateIsValid(date) {
    return typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) &&
      Number.isFinite(Date.parse(date)) && new Date(date).toISOString().slice(0, 10) === date;
  }
  function safeTask(task) {
    return task && typeof task.next === 'string' && task.next.trim() &&
      typeof task.href === 'string' &&
      /^(staff-intake|staff-workspace|staff-case|wp18-ekranet|wp18-case)\.html(?:[?#][^\s]*)?$/.test(task.href) &&
      dateIsValid(task.due) && (task.assigneeId == null || typeof task.assigneeId === 'string');
  }
  function readKey(key) {
    var payload = sessionStorage.getItem(key);
    if (payload === null) return null;
    var value = JSON.parse(payload);
    if (!value || !value.record || typeof value.record !== 'object' || Array.isArray(value.record) ||
        (value.task !== null && !safeTask(value.task))) throw Error('Regjistrimi i zyrës nuk u lexua.');
    return value;
  }
  function read(flow, id) {
    var ctx = context();
    if (!ctx || !officeRoles.includes(ctx.role)) return null;
    return readKey(storageKey(ctx, flow, id));
  }
  function save(flow, id, data) {
    var ctx = context();
    if (!ctx || ctx.role !== 'staff') throw Error('Ruajtja kërkon profil stafi.');
    if (!data || !data.record || typeof data.record !== 'object' ||
        (data.task !== null && !safeTask(data.task))) throw Error('Të dhënat e detyrës nuk janë të plota.');
    var key = storageKey(ctx, flow, id);
    var payload = JSON.stringify({ record: data.record, task: data.task });
    sessionStorage.setItem(key, payload);
    if (sessionStorage.getItem(key) !== payload) throw Error('Ruajtja nuk u konfirmua.');
  }
  function records(flow) {
    var ctx = context();
    if (!ctx || !officeRoles.includes(ctx.role)) return [];
    var start = branchKey(ctx) + flow + ':';
    var rows = [];
    for (var i = 0; i < sessionStorage.length; i++) {
      var key = sessionStorage.key(i);
      if (!key || !key.startsWith(start)) continue;
      var saved = readKey(key);
      if (saved) rows.push({ id: decodeURIComponent(key.slice(start.length)), record: saved.record, task: saved.task });
    }
    return rows;
  }
  function readApproved(flow, id, ref) {
    var ctx = context();
    if (!ctx || ctx.role !== 'member' || flow !== 'correspondence') return null;
    var access = RadhaMatrix.checkAccess('member', ref, ctx);
    if (!access.allowed) return null;
    var saved = readKey(storageKey(access.dossier, flow, id));
    var summary = saved && saved.record.ref === ref && saved.record.approvedSummary;
    return summary && typeof summary.text === 'string' && typeof summary.at === 'string'
      ? { text: summary.text, at: summary.at } : null;
  }
  function tasks() {
    var ctx = context();
    if (!ctx || !officeRoles.includes(ctx.role)) return [];
    var today = Date.parse(dayFormat.format(new Date()));
    var profiles = Object.values(RadhaMatrix.PROFILES);
    return allowedFlows.flatMap(function (flow) {
      return records(flow).flatMap(function (row) {
        var task = row.task;
        if (!task) return [];
        var ownerId = task.assigneeId;
        if (flow === 'payout' || flow === 'correspondence' || (flow === 'intake' && row.record.caseRef)) {
          var dossier = RadhaMatrix.findDossier(task.ref);
          if (!dossier || dossier.tenantId !== ctx.tenantId || dossier.branchId !== ctx.branchId) return [];
          ownerId = RadhaMatrix.assignedStaffId(dossier, RadhaMatrix.readHandover(task.ref, true));
        }
        if (ctx.role === 'staff' && ownerId && ownerId !== ctx.userId) return [];
        var owner = profiles.find(function (profile) {
          return profile.userId === ownerId && profile.tenantId === ctx.tenantId;
        });
        return [{ id: flow + ':' + row.id, flow: flow, ref: task.ref || row.id, href: task.href,
          assigneeId: ownerId, assignee: owner ? (owner.name || owner.label) : ownerId || 'Pa përgjegjës',
          next: task.next, due: task.due, days: (Date.parse(task.due) - today) / 86400000 }];
      });
    }).sort(function (a, b) { return a.days - b.days || a.id.localeCompare(b.id); });
  }

  window.RadhaOfficeFollowups = { context: context, read: read, save: save, records: records, tasks: tasks, readApproved: readApproved };
})();
