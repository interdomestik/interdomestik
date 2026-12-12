/* One synthetic intake ledger for tabs of the same browser origin. */
(function () {
  'use strict';

  var key = 'radha-submitted-v2';
  var lockName = 'radha-intake-write-v2';
  var lockDatabase;

  function parseList(value) {
    var parsed = JSON.parse(value);
    if (parsed == null) return [];
    if (Array.isArray(parsed) && parsed.every(function (record) { return typeof record?.ref === 'string' && record.ref; })) return parsed;
    if (typeof parsed?.ref === 'string' && parsed.ref) return [parsed];
    throw new Error('Regjistri i kërkesave nuk u lexua.');
  }

  function load(storage, name, strict) {
    try { return parseList(storage.getItem(name)); }
    catch (error) { if (strict) throw error; return []; }
  }

  function readShared(strict) {
    return load(localStorage, key, strict);
  }

  function read(strict) {
    var shared = readShared(strict);
    var known = new Set(shared.map(function (record) { return record.ref; }));
    return shared.concat(load(sessionStorage, 'radha-submitted', strict).filter(function (record) {
      return !known.has(record.ref);
    }));
  }

  function write(list) {
    var serialized = JSON.stringify(list);
    try { localStorage.setItem(key, serialized); }
    catch (error) { if (localStorage.getItem(key) !== serialized) throw error; }
    if (localStorage.getItem(key) !== serialized) throw new Error('Ruajtja nuk u konfirmua.');
  }

  function upsert(record) {
    var list = readShared(true);
    var index = list.findIndex(function (item) { return item.ref === record.ref; });
    if (index === -1) list.unshift(record);
    else {
      var previous = list[index];
      if (previous.memberId !== record.memberId || previous.tenantId !== record.tenantId) {
        throw new Error('Referenca nuk përputhet me dosjen e ruajtur.');
      }
      list[index] = record;
    }
    write(list);
  }

  function openLockDatabase() {
    if (!lockDatabase) {
      lockDatabase = new Promise(function (resolve, reject) {
        var request = indexedDB.open('radha-intake-serialization', 1);
        request.onupgradeneeded = function () { request.result.createObjectStore('lock'); };
        request.onsuccess = function () { resolve(request.result); };
        request.onerror = function () { reject(request.error); };
        request.onblocked = function () { reject(new Error('Ruajtja po pret një skedë tjetër.')); };
      }).catch(function (error) { lockDatabase = null; throw error; });
    }
    return lockDatabase;
  }

  // A read/write transaction on one object store queues other tabs on browsers
  // where the page cannot use Web Locks, including ordinary HTTP previews.
  function runWithDatabaseLock(action) {
    return openLockDatabase().then(function (database) {
      return new Promise(function (resolve, reject) {
        var transaction = database.transaction('lock', 'readwrite');
        var request = transaction.objectStore('lock').get(lockName);
        var result, failure;
        request.onsuccess = function () {
          try { result = action(); }
          catch (error) { failure = error; transaction.abort(); }
        };
        transaction.oncomplete = function () { resolve(result); };
        transaction.onabort = function () { reject(failure || transaction.error || new Error('Ruajtja nuk u konfirmua.')); };
      });
    });
  }

  // The action must be synchronous so the lock covers the complete read–write.
  // Optional success/error callbacks support the existing intake controls.
  function runLocked(action, complete, failed) {
    var operation;
    if (navigator.locks?.request) operation = navigator.locks.request(lockName, action);
    else if (typeof indexedDB !== 'undefined') operation = runWithDatabaseLock(action);
    else if (typeof isSecureContext === 'boolean') {
      operation = Promise.reject(new Error('Ruajtja e përbashkët nuk është në dispozicion. Drafti mbetet i ruajtur.'));
    }
    if (operation) return operation.then(complete, failed);
    // DOM-only fixtures have one JavaScript runner and no native storage lock.
    var result;
    try { result = action(); }
    catch (error) { if (failed) return failed(error); throw error; }
    return complete ? complete(result) : result;
  }

  window.RadhaIntakeStore = { storageKey: key, read: read, readShared: readShared, write: write, upsert: upsert, runLocked: runLocked };
})();
