/* Gjendja lokale e kërkesave për të dhënat dhe e skenarit të anëtarësisë. */
(function () {
  var M = window.RadhaMember;

  function hasMember() {
    return window.RadhaMatrix.getCtx().role === 'member';
  }
  function accountKey(segment) {
    return ['radha-member-account', M.activeTenantId(), M.activeOwnerKey(), segment].map(encodeURIComponent).join(':');
  }
  function membershipKey() {
    return ['radha-membership-access', M.activeTenantId(), M.activeOwnerKey()].map(encodeURIComponent).join(':');
  }
  function read(segment) {
    if (!hasMember()) return null;
    try {
      return JSON.parse(localStorage.getItem(accountKey(segment)) || 'null');
    } catch (error) {
      return null;
    }
  }
  function write(segment, value) {
    if (!hasMember()) throw new Error('Nuk ka profil anëtari.');
    localStorage.setItem(accountKey(segment), JSON.stringify(value));
    return value;
  }
  function accessibleCase(ref) {
    if (!hasMember() || typeof ref !== 'string' || !ref) return false;
    var access = window.RadhaMatrix.checkAccess('member', ref, window.RadhaMatrix.getCtx());
    return access.allowed && access.dossier?.state !== 'draft' && access.dossier?.ref === ref;
  }
  function caseNotificationOverride(ref) {
    if (!accessibleCase(ref)) return null;
    var preference = read('notify-case-' + ref);
    return preference && preference.channel === 'email' && Number.isFinite(Date.parse(preference.at))
      ? preference : null;
  }

  window.RadhaAccountActions = {
    hasMember: hasMember,
    membershipScenario: function () {
      if (!hasMember()) return '';
      try {
        return sessionStorage.getItem(membershipKey()) || '';
      } catch (error) {
        return '';
      }
    },
    setMembershipScenario: function (status) {
      if (!hasMember()) throw new Error('Nuk ka profil anëtari.');
      if (status === 'pastdue' || status === 'ended') sessionStorage.setItem(membershipKey(), status);
      else sessionStorage.removeItem(membershipKey());
    },
    caseNotificationOverride: caseNotificationOverride,
    setCaseNotificationOverride: function (ref, channel) {
      if (!accessibleCase(ref) || (channel !== 'email' && channel !== null)) {
        throw new Error('Preferenca nuk mund të ruhet për këtë dosje.');
      }
      if (channel === null) {
        localStorage.removeItem(accountKey('notify-case-' + ref));
        return null;
      }
      return caseNotificationOverride(ref) || write('notify-case-' + ref, { channel: 'email', at: new Date().toISOString() });
    },
    paymentCard: function () {
      var card = read('payment-card');
      return card && /^[0-9]{4}$/.test(card.lastFour) && Number.isFinite(Date.parse(card.at)) ? card : null;
    },
    savePaymentCard: function (lastFour) {
      if (typeof lastFour !== 'string' || !/^[0-9]{4}$/.test(lastFour)) throw new Error('Shkruani katër shifra prove.');
      return write('payment-card', { lastFour: lastFour, at: new Date().toISOString() });
    },
    contact: function () {
      var profile = M.demoProfile();
      var saved = read('contact');
      return {
        address: typeof saved?.address === 'string' ? saved.address : profile.address || '',
        phone: typeof saved?.phone === 'string' ? saved.phone : profile.phone || '',
        email: typeof saved?.email === 'string' ? saved.email : profile.email,
        at: Number.isFinite(Date.parse(saved?.at)) ? saved.at : ''
      };
    },
    saveContact: function (values) {
      return write('contact', {
        address: values.address,
        phone: values.phone,
        email: values.email,
        at: new Date().toISOString()
      });
    },
    consent: function (kind) {
      return read('consent-' + kind);
    },
    saveConsent: function (kind, allowed) {
      return write('consent-' + kind, { allowed: allowed, at: new Date().toISOString() });
    },
    request: function (kind) {
      return read('request-' + kind);
    },
    saveRequest: function (kind) {
      if (kind !== 'copy' && kind !== 'erase') throw new Error('Lloji i kërkesës nuk njihet.');
      var existing = read('request-' + kind);
      if (existing) return existing;
      var country = M.activeTenantId() === 'tenant_ks' ? 'KS' : 'MK';
      var at = new Date().toISOString();
      var code = Array.from(crypto.getRandomValues(new Uint8Array(4)), function (byte) {
        return byte.toString(16).padStart(2, '0');
      }).join('').toUpperCase();
      var ref = (kind === 'copy' ? 'KOP' : 'FSH') + '-' + country + '-' + at.slice(0, 4) + '-' + code;
      return write('request-' + kind, { ref: ref, at: at, status: 'Në pritje të shqyrtimit' });
    }
  };
})();
