/* Matrica sintetike e izolimit (Varianti B, vetëm prototip).
   Pasqyron kufijtë kanonikë nga permissions.ts, proxy.ts, tenant.ts dhe provat nine-role-*-access (origin/main b87f7d2c2). */
(function () {
  var CASES = {
    "CLM-MK-2026-000164": {
      ref: "CLM-MK-2026-000164", tenantId: "tenant_mk", branchId: "shkup-qender",
      memberId: "arta", assignedStaffId: "drita", agentId: null, agentLinkActive: false, state: "submitted",
    },
    "CLM-MK-2026-000165": {
      ref: "CLM-MK-2026-000165", tenantId: "tenant_mk", branchId: "shkup-qender",
      memberId: "arta", assignedStaffId: "drita", agentId: null, agentLinkActive: false, state: "submitted",
    },
    "CLM-MK-2026-000142": {
      ref: "CLM-MK-2026-000142",
      tenantId: "tenant_mk",
      branchId: "shkup-qender",
      memberId: "arta",
      assignedStaffId: "drita",
      agentId: "nita",
      agentLinkActive: true,
      state: "submitted",
    },
    "CLM-MK-2026-000916": {
      ref: "CLM-MK-2026-000916", tenantId: "tenant_mk", branchId: "shkup-qender",
      memberId: "yllka-skopje-a", assignedStaffId: "drita", agentId: null, agentLinkActive: false, state: "submitted",
    },
    "CLM-MK-2026-000917": {
      ref: "CLM-MK-2026-000917", tenantId: "tenant_mk", branchId: "tetove",
      memberId: "yllka-other-branch", assignedStaffId: null, agentId: null, agentLinkActive: false, state: "submitted",
    },
    "CLM-MK-2026-000918": {
      ref: "CLM-MK-2026-000918", tenantId: "tenant_mk", branchId: "shkup-qender",
      memberId: "yllka-skopje-b", assignedStaffId: "drita", agentId: null, agentLinkActive: false, state: "submitted",
    },
    "CLM-MK-2026-000148": {
      ref: "CLM-MK-2026-000148",
      tenantId: "tenant_mk",
      branchId: "shkup-qender",
      memberId: "arta",
      assignedStaffId: "drita",
      agentId: "nita",
      agentLinkActive: true,
      state: "submitted",
    },
    "CLM-MK-2026-000149": {
      ref: "CLM-MK-2026-000149",
      tenantId: "tenant_mk",
      branchId: "shkup-qender",
      memberId: "arta",
      assignedStaffId: "drita",
      agentId: "nita",
      agentLinkActive: true,
      state: "submitted",
    },
    "CLM-MK-2025-000091": {
      ref: "CLM-MK-2025-000091",
      tenantId: "tenant_mk",
      branchId: "shkup-qender",
      memberId: "arta",
      assignedStaffId: "drita",
      agentId: "nita",
      agentLinkActive: true,
      state: "closed",
    },
    "CLM-MK-2026-000201": {
      ref: "CLM-MK-2026-000201",
      tenantId: "tenant_mk",
      branchId: "tetove",
      memberId: "blerim",
      assignedStaffId: "arsim",
      agentId: "bojan",
      agentLinkActive: false,
      state: "submitted",
    },
    "CLM-KS-2026-000301": {
      ref: "CLM-KS-2026-000301",
      tenantId: "tenant_ks",
      branchId: "prishtine",
      memberId: "dren",
      assignedStaffId: "besnik",
      agentId: "liridon",
      agentLinkActive: true,
      state: "submitted",
    },
  };

  var PROFILES = {
    arta: {
      key: "arta",
      label: "Anëtare · Arta Krasniqi (demo, MK)",
      tenantId: "tenant_mk",
      userId: "arta",
      role: "member",
      branchId: "shkup-qender",
      agentLinkActive: false,
      signup: null,
    },
    elire: {
      key: "elire",
      label: "Anëtare e re · Elirë Çela (MK)",
      tenantId: "tenant_mk",
      userId: "elire",
      role: "member",
      branchId: "shkup-qender",
      agentLinkActive: false,
      signup: {
        name: "Elirë Çela",
        email: "elire.cela@shembull.test",
        memberNo: "MK-2026-006242",
        invoiceRef: "FAT-MK-2026-006242",
        plan: "Anëtarësi vjetore",
        amount: 20,
        currency: "EUR",
        paidAt: "2026-12-01",
        validFrom: "2026-12-01",
        validTo: "2027-12-01",
        renewAt: "2027-12-01",
        paymentStatus: "active",
        emailSent: true,
      },
    },
    nita: {
      key: "nita",
      label: "Agjente · Nita Hasani (lidhje aktive, MK)",
      tenantId: "tenant_mk",
      userId: "nita",
      role: "agent",
      branchId: "shkup-qender",
      agentLinkActive: true,
    },
    bojan: {
      key: "bojan",
      label: "Agjent · Bojan Ristov (lidhje joaktive, MK)",
      tenantId: "tenant_mk",
      userId: "bojan",
      role: "agent",
      branchId: "tetove",
      agentLinkActive: false,
    },
    drita: {
      key: "drita",
      label: "Staf · Drita Gashi (Shkup Qendër, MK)",
      name: "Drita Gashi",
      tenantId: "tenant_mk",
      userId: "drita",
      role: "staff",
      branchId: "shkup-qender",
      agentLinkActive: false,
    },
    arsim: {
      key: "arsim",
      label: "Staf marrës · Arsim Bexheti (Shkup Qendër, MK)",
      name: "Arsim Bexheti",
      tenantId: "tenant_mk",
      userId: "arsim",
      role: "staff",
      branchId: "shkup-qender",
      agentLinkActive: false,
    },
    ljubica: {
      key: "ljubica",
      label: "Menaxhere dege · Ljubica Naumova (branch_manager, MK)",
      tenantId: "tenant_mk",
      userId: "ljubica",
      role: "branch_manager",
      branchId: "shkup-qender",
      agentLinkActive: false,
    },
    vesa: {
      key: "vesa",
      label: "Administratore · Vesa Morina (admin, MK)",
      tenantId: "tenant_mk",
      userId: "vesa",
      role: "admin",
      branchId: "shkup-qender",
      agentLinkActive: false,
    },
    "besnik-ta": {
      key: "besnik-ta",
      label: "Tenant Admin KS · Besnik Krasniqi (tenant_admin, KS)",
      tenantId: "tenant_ks",
      userId: "besnik-ta",
      role: "tenant_admin",
      branchId: "prishtine",
      agentLinkActive: false,
    },
  };

  /* Firefox can restore an earlier sessionStorage snapshot with a history entry.
     Keep only the selected synthetic profile key outside history, scoped to this tab. */
  var profileKey = "radha-matrix-ctx";
  var tabTag = /(?:^|\|)(radha-profile-[0-9a-f-]+)$/.exec(window.name);
  if (!tabTag && window.crypto && window.crypto.randomUUID) {
    var tag = "radha-profile-" + window.crypto.randomUUID();
    window.name = window.name ? window.name + "|" + tag : tag;
    tabTag = [tag, tag];
  }
  var profileMirror = tabTag && tabTag[1];

  function cachedProfile() {
    try {
      return JSON.parse(sessionStorage.getItem(profileKey) || "null");
    } catch (_) {
      return null;
    }
  }

  function cacheProfile(profile) {
    if (!profile) {
      sessionStorage.removeItem(profileKey);
      sessionStorage.removeItem("radha-member-signup");
      return;
    }
    var cached = cachedProfile();
    var sameProfile = cached && cached.key === profile.key && cached.userId === profile.userId &&
      cached.tenantId === profile.tenantId && cached.role === profile.role;
    sessionStorage.setItem(profileKey, JSON.stringify(profile));
    if (profile.role === "member" && (!sameProfile || sessionStorage.getItem("radha-member-signup") === null)) {
      sessionStorage.setItem("radha-member-signup", profile.signup ? JSON.stringify(profile.signup) : "__DEMO__");
    }
  }

  function syncProfile() {
    try {
      if (!profileMirror) return false;
      var key = localStorage.getItem(profileMirror);
      if (key !== null) {
        if (Object.hasOwn(PROFILES, key)) cacheProfile(PROFILES[key]);
        else if (cachedProfile()) cacheProfile(null);
      } else {
        var inherited = cachedProfile();
        localStorage.setItem(profileMirror, inherited && Object.hasOwn(PROFILES, inherited.key) ? inherited.key : "");
      }
      return true;
    } catch (_) {
      return false;
    }
  }

  function clearProfile() {
    try { if (profileMirror) localStorage.setItem(profileMirror, ""); } catch (_) {}
    cacheProfile(null);
  }

  syncProfile();

  function getCtx(ctxOverride) {
    var base = {
      key: "arta",
      tenantId: "tenant_mk",
      userId: "arta",
      role: "member",
      branchId: "shkup-qender",
      agentLinkActive: true,
    };
    try {
      var raw = JSON.parse(
        sessionStorage.getItem(profileKey) || "null",
      );
      if (raw && typeof raw === "object") base = Object.assign(base, raw);
    } catch (e) {}
    return Object.assign(base, ctxOverride || {});
  }

  function setProfile(key) {
    if (!Object.hasOwn(PROFILES, key)) return null;
    var p = PROFILES[key];
    try { if (profileMirror) localStorage.setItem(profileMirror, key); } catch (_) {}
    try { cacheProfile(p); } catch (_) {}
    return p;
  }

  function readSubmissions(strict) {
    if (window.RadhaIntakeStore) return window.RadhaIntakeStore.read(strict);
    var entries = new Map();
    function append(storage, key, legacy) {
      try {
        var raw = JSON.parse(storage.getItem(key) || "null");
        var list = Array.isArray(raw) ? raw : raw === null ? [] : legacy && raw.ref ? [raw] : null;
        if (!list) throw new Error("Kërkesat nuk u lexuan");
        var valid = list.filter(function (item) { return item && typeof item.ref === "string" && item.ref; });
        if (strict && valid.length !== list.length) {
          throw new Error("Kërkesat nuk u lexuan");
        }
        valid.forEach(function (item) { entries.set(item.ref, item); });
      } catch (error) {
        if (strict) throw error;
      }
    }
    append(sessionStorage, "radha-submitted", true);
    append(localStorage, "radha-submitted-v2", false);
    return Array.from(entries.values());
  }

  function findDossier(ref) {
    try {
      var list = readSubmissions(false);
      for (var i = 0; i < list.length; i++) {
        if (list[i] && list[i].ref === ref) {
          return {
            ref: ref,
            tenantId: list[i].tenantId || "tenant_mk",
            branchId: list[i].branchId || "shkup-qender",
            memberId: list[i].memberId || "arta",
            assignedStaffId: list[i].assignedStaffId || "drita",
            agentId: list[i].agentId || null,
            agentLinkActive: false,
            state: "submitted",
          };
        }
      }
    } catch (e) {}
    if (CASES[ref]) return CASES[ref];
    return null;
  }

  var handoverPrefix = "radha-handover-v2:";
  var legacyHandoverPrefix = "radha-handover-";

  function handoverKey(ref) {
    var dossier = findDossier(ref);
    return dossier ? handoverPrefix + [dossier.tenantId, dossier.branchId, ref].map(encodeURIComponent).join(":") : null;
  }

  function readHandover(ref, strict) {
    try {
      var key = handoverKey(ref);
      if (!key) return null;
      var shared = localStorage.getItem(key);
      var record = JSON.parse(shared === null ? sessionStorage.getItem(legacyHandoverPrefix + ref) || "null" : shared);
      if ((shared !== null || record !== null) && (!record || typeof record.toId !== "string" || !record.toId || typeof record.accepted !== "boolean" ||
          (record.declinedAt && (record.accepted || !Number.isFinite(Date.parse(record.declinedAt)) ||
            typeof record.declineReason !== "string" || !record.declineReason.trim()))))
        throw new Error("Radha / dorëzim i palexueshëm");
      return record;
    } catch (e) {
      if (strict) throw e;
      return null;
    }
  }

  function withHandoverLock(ref, action) {
    var key = handoverKey(ref);
    if (!key) throw new Error("Dosja nuk u gjet");
    if (navigator.locks && typeof navigator.locks.request === "function") return navigator.locks.request(key, action);
    return action();
  }

  function handoverPending(record) {
    return Boolean(record && !record.accepted && !record.declinedAt);
  }

  function writeHandover(ref, expected, next) {
    var key = handoverKey(ref);
    var dossier = findDossier(ref);
    var actor = cachedProfile();
    var current = readHandover(ref, true);
    if (!key || !actor || actor.role !== "staff" || actor.tenantId !== dossier.tenantId || actor.branchId !== dossier.branchId ||
        dossier.state === "draft" || dossier.state === "closed" || JSON.stringify(current) !== JSON.stringify(expected)) {
      throw new Error("Dorëzimi ndryshoi ose dosja nuk mund të përditësohet");
    }
    var owner = assignedStaffId(dossier, current);
    if (next.accepted || next.declinedAt) {
      if (!handoverPending(current) || current.toId !== actor.userId ||
          !handoverRecipients(dossier, owner).some(function (profile) { return profile.userId === actor.userId; })) {
        throw new Error("Dorëzimi nuk mund të ndryshohet");
      }
      if (next.accepted) {
        if (!Number.isFinite(Date.parse(next.acceptedAt))) throw new Error("Pranimi nuk mund të ruhet");
        next = Object.assign({}, current, { accepted: true, acceptedAt: next.acceptedAt });
      } else {
        if (!Number.isFinite(Date.parse(next.declinedAt)) || typeof next.declineReason !== "string" || !next.declineReason.trim()) {
          throw new Error("Refuzimi nuk mund të ruhet");
        }
        next = Object.assign({}, current, { declinedAt: next.declinedAt, declineReason: next.declineReason });
      }
    } else if (next.accepted !== false || handoverPending(current) || actor.userId !== owner || next.fromId !== owner ||
        !handoverRecipients(dossier, owner).some(function (profile) { return profile.userId === next.toId; })) {
      throw new Error("Dorëzimi nuk mund të dërgohet");
    }
    var payload = JSON.stringify(next);
    localStorage.setItem(key, payload);
    if (localStorage.getItem(key) !== payload) throw new Error("Ruajtja e papërfunduar");
    return next;
  }

  function seesHandover(ref) {
    var ctx = cachedProfile();
    var dossier = findDossier(ref);
    if (!ctx || !dossier || ctx.tenantId !== dossier.tenantId) return false;
    if (["admin", "tenant_admin"].includes(ctx.role)) return true;
    return ["staff", "branch_manager"].includes(ctx.role) &&
      (ctx.branchId === dossier.branchId || ctx.role === "staff" && ctx.userId === dossier.assignedStaffId);
  }

  function handoverRefFromKey(key) {
    if (!key || !key.startsWith(handoverPrefix)) return null;
    try {
      var ref = decodeURIComponent(key.slice(key.lastIndexOf(":") + 1));
      return handoverKey(ref) === key && seesHandover(ref) ? ref : null;
    } catch (_) { return null; }
  }

  function handoverRefs() {
    var refs = new Set();
    for (var i = 0; i < localStorage.length; i++) {
      var ref = handoverRefFromKey(localStorage.key(i));
      if (ref) refs.add(ref);
    }
    for (var j = 0; j < sessionStorage.length; j++) {
      var key = sessionStorage.key(j);
      if (key && key.startsWith(legacyHandoverPrefix)) {
        var legacy = key.slice(legacyHandoverPrefix.length);
        if (seesHandover(legacy)) refs.add(legacy);
      }
    }
    return Array.from(refs);
  }

  function handoverChanged(event, ref) {
    if (event.storageArea !== localStorage) return false;
    if (event.key === null) return ref ? seesHandover(ref) : !!cachedProfile();
    var changed = handoverRefFromKey(event.key);
    return Boolean(changed && (!ref || changed === ref));
  }

  function assignedStaffId(dossier, handover) {
    if (!handover) return dossier.assignedStaffId;
    if (handover.accepted && handover.toId) return handover.toId;
    return handover.fromId || dossier.assignedStaffId;
  }

  function handoverRecipients(dossier, currentOwnerId, actorId) {
    return Object.values(PROFILES).filter(function (p) {
      return p.role === "staff" && p.tenantId === dossier.tenantId &&
        p.branchId === dossier.branchId && p.userId !== currentOwnerId && p.userId !== actorId;
    });
  }

  function wasAssignee(dossier, handover, userId) {
    if (!handover) return false;
    if (dossier.assignedStaffId === userId || handover.fromId === userId) return true;
    return Array.isArray(handover.history) && handover.history.some(function (entry) {
      return entry && (entry.fromId === userId || entry.toId === userId);
    });
  }

  function checkAccess(surface, ref, ctxOverride) {
    var ctx = getCtx(ctxOverride);
    var d = findDossier(ref);
    if (!d) return { allowed: false, reason: "not_found" };
    if (d.tenantId !== ctx.tenantId)
      return { allowed: false, reason: "cross_tenant" };

    if (ctx.role === "member") {
      if (surface !== "member")
        return { allowed: false, reason: "portal_denied" };
      return d.memberId === ctx.userId
        ? { allowed: true, dossier: d }
        : { allowed: false, reason: "not_owner" };
    }
    if (ctx.role === "agent") {
      if (surface !== "agent")
        return { allowed: false, reason: "portal_denied" };
      if (
        !ctx.agentLinkActive ||
        !d.agentLinkActive ||
        d.agentId !== ctx.userId
      )
        return { allowed: false, reason: "inactive_or_unlinked" };
      return { allowed: true, dossier: d };
    }
    if (ctx.role === "staff") {
      if (surface !== "staff")
        return { allowed: false, reason: "portal_denied" };
      if (d.state === "draft")
        return { allowed: false, reason: "draft_hidden" };
      var handover;
      try {
        handover = readHandover(ref, true);
      } catch (e) {
        return { allowed: false, reason: "assignment_unavailable" };
      }
      var currentOwner = assignedStaffId(d, handover);
      if (currentOwner === ctx.userId) return { allowed: true, dossier: d };
      if (handoverPending(handover) && handover.toId === ctx.userId && d.branchId === ctx.branchId)
        return {
          allowed: false,
          pendingHandover: true,
          reason: "pending_handover",
          dossier: d,
        };
      if (d.branchId === ctx.branchId && wasAssignee(d, handover, ctx.userId))
        return { allowed: true, readOnlyClaims: true, formerAssignee: true, dossier: d };
      return { allowed: false, reason: "not_assigned" };
    }
    if (ctx.role === "branch_manager") {
      if (surface === "member")
        return { allowed: false, reason: "portal_denied" };
      return d.branchId === ctx.branchId
        ? { allowed: true, readOnlyClaims: true, dossier: d }
        : { allowed: false, reason: "cross_branch" };
    }
    if (ctx.role === "admin" || ctx.role === "tenant_admin") {
      return { allowed: true, dossier: d };
    }
    return { allowed: false, reason: "unknown_role" };
  }

  window.RadhaMatrix = {
    CASES: CASES,
    PROFILES: PROFILES,
    getCtx: getCtx,
    setProfile: setProfile,
    clearProfile: clearProfile,
    syncProfile: syncProfile,
    readSubmissions: readSubmissions,
    findDossier: findDossier,
    readHandover: readHandover,
    handoverPending: handoverPending,
    handoverKey: handoverKey,
    handoverChanged: handoverChanged,
    handoverRefs: handoverRefs,
    withHandoverLock: withHandoverLock,
    writeHandover: writeHandover,
    assignedStaffId: assignedStaffId,
    handoverRecipients: handoverRecipients,
    checkAccess: checkAccess,
  };
})();
