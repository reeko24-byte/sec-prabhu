/* IndexedDB -- every report the phone has written, photographs included.
 *
 * One store for all teams. Each record carries `team` ('security', later
 * 'patrol' and 'walkthrough') and `kind` ('check', 'incident', 'shift' for
 * Security), so one phone can hold more than one kind without them mixing.
 *
 * Two marks, and they mean different things:
 *   sentAt      the report went to WhatsApp
 *   exportedAt  it was included in a spreadsheet
 */

(function (SA) {
  var DB_NAME = 'superapp-laporan';
  /* 2: adds the bySession index, so the main screen reads one shift's
     reports instead of every report the phone has ever stored. */
  var DB_VERSION = 2;
  var RECORDS = 'records';
  var PREFS = 'prefs';

  var dbPromise = null;

  /* The connection can be closed under the app: Chrome closes it when the phone is short of storage or the
     site's data is cleared, and another copy of the app opening a newer version asks it to close. It used to be
     kept forever, so every save after that failed ("The database connection is closing", WT TIM 6, 28 Nov
     2026) until the app was reopened. Now a closed connection is forgotten and the next call opens a new one. */
  function forget(db) {
    if (dbPromise && dbPromise.db === db) dbPromise = null;
  }

  /* Reopened right after a crash, the files can still be held by the copy that is dying: "Internal error opening
     backing store". The app then started on the team screen as if it knew nothing. Tried again for 3 seconds. */
  var OPEN_TRIES = 8;

  function open(tries) {
    if (dbPromise) return dbPromise;
    var promise = new Promise(function (resolve, reject) {
      var request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = function (event) {
        var db = event.target.result;
        var store = db.objectStoreNames.contains(RECORDS)
          ? event.target.transaction.objectStore(RECORDS)
          : db.createObjectStore(RECORDS, { keyPath: 'id', autoIncrement: true });
        if (!store.indexNames.contains('byDate')) {
          store.createIndex('byDate', 'date', { unique: false });
        }
        if (!store.indexNames.contains('bySession')) {
          store.createIndex('bySession', 'sessionId', { unique: false });
        }
        if (!db.objectStoreNames.contains(PREFS)) {
          db.createObjectStore(PREFS, { keyPath: 'key' });
        }
      };
      request.onsuccess = function () {
        var db = request.result;
        // Given up on (blocked) while it waited: never left open beside the next connection
        if (dbPromise !== promise) { db.close(); return; }
        promise.db = db;
        db.onclose = function () { forget(db); };
        db.onversionchange = function () { db.close(); forget(db); };
        resolve(db);
      };
      // A failed open is not kept either: the next call tries again.
      request.onerror = function () {
        if (dbPromise === promise) dbPromise = null;
        var n = typeof tries === 'number' ? tries : OPEN_TRIES;
        if (n > 1 && request.error && request.error.name === 'UnknownError') {
          setTimeout(function () { open(n - 1).then(resolve, reject); }, 400);
          return;
        }
        reject(request.error);
      };
      request.onblocked = function () {
        if (dbPromise === promise) dbPromise = null;
        reject(new Error('Database is blocked by another open copy of the app'));
      };
    });
    dbPromise = promise;
    return promise;
  }

  /* A write is asked to reach the phone's storage before it counts as done (v67). Since Chrome 121 "complete"
     otherwise only means "handed to Android": a phone that dies a moment later could lose a report the guard
     had already seen saved. */
  function begin(db, storeName, mode) {
    if (mode !== 'readwrite') return db.transaction(storeName, mode);
    try { return db.transaction(storeName, mode, { durability: 'strict' }); } catch (e) {
      if (e && e.name === 'InvalidStateError') throw e;
      return db.transaction(storeName, mode);       // a browser that does not know the option
    }
  }

  /** `storeName`: one store, handed to `work`; or several, and `work` gets a function that gives each by name. */
  function tx(storeName, mode, work, retried) {
    return open().then(function (db) {
      var transaction;
      try {
        transaction = begin(db, storeName, mode);
      } catch (e) {
        // Closed since it was opened (onclose comes late, or not at all): open again, once.
        if (retried || !e || e.name !== 'InvalidStateError') throw e;
        forget(db);
        return tx(storeName, mode, work, true);
      }
      return new Promise(function (resolve, reject) {
        var store = Array.isArray(storeName) ? function (name) { return transaction.objectStore(name); }
          : transaction.objectStore(storeName);
        var result;
        // Resolve on commit, not on the request: a write is durable only then.
        transaction.oncomplete = function () { resolve(result); };
        // A failed request aborts its transaction, and onabort below decides: retry or reject. (Rejecting here
        // came first, with an empty error, when the connection closed mid-write.)
        transaction.onabort = function () {
          // Aborted with no error of its own: the connection was closed under it (Chrome closing the
          // database mid-write). Nothing was committed, so it runs once more on a new connection.
          var error = transaction.error;
          if (!retried && (!error || error.name === 'AbortError')) {
            forget(db);
            resolve(tx(storeName, mode, work, true));
            return;
          }
          reject(error || new Error('Transaction aborted'));
        };
        result = work(store, function (value) { result = value; });
      });
    });
  }

  /* Every record of `source` (a store or an index), oldest first. One report that cannot be read -- its file gone
     or damaged, or the phone short of memory -- makes the whole getAll fail, and the shift looked empty. Then
     they are read one at a time, and only the unreadable one is missing (v67). */
  function readAll(store, source, range, set) {
    function sorted(list) { return list.sort(function (a, b) { return a.id - b.id; }); }
    var request = source.getAll(range);
    request.onsuccess = function () { set(sorted(request.result)); };
    request.onerror = function (event) {
      event.preventDefault();
      var found = [], bad = 0;
      set(found);
      var keys = source.getAllKeys(range);
      keys.onsuccess = function () {
        keys.result.forEach(function (key) {
          var one = store.get(key);
          one.onsuccess = function () { if (one.result) { found.push(one.result); sorted(found); } };
          one.onerror = function (e) { e.preventDefault(); bad += 1; SA.db.unreadable = bad; SA.db.badIds.push(key); };
        });
      };
    };
  }

  function stamp(ids, field, when) {
    var stamped = [];
    return tx(RECORDS, 'readwrite', function (store) {
      stamped = [];
      ids.forEach(function (id) {
        var request = store.get(id);
        request.onsuccess = function () {
          var record = request.result;
          if (record && !record[field]) {
            record[field] = when;
            store.put(record);
            stamped.push(record);
          }
        };
      });
    }).then(function () { SA.backup.mark(stamped); });      // not waited for: the share must not wait
  }

  /* Told whenever reports are added or removed (the version line's count). */
  var listeners = [];
  function changed(result) {
    listeners.forEach(function (fn) { fn(); });
    return result;
  }

  /** Some reports by id, for their names in the second copy. */
  function some(ids) {
    var found = [];
    return tx(RECORDS, 'readonly', function (store) {
      found = [];
      ids.forEach(function (id) {
        var request = store.get(id);
        request.onsuccess = function () { if (request.result) found.push(request.result); };
        request.onerror = function (event) { event.preventDefault(); };
      });
    }).then(function () { return found; });
  }

  function forgetCopies(ids) {
    return some(ids).then(function (records) { return SA.backup.remove(records); }).catch(function () {});
  }

  /* The settings that go into the second copy too: the shift, its history, the logs, the kept long forms. */
  var COPIED = /^(team|session|\w+Session|pastSessions:.*|patrolAreas|dataSince|deleteLog|crashLog|restoreLog|kept(Photos)?:.*)$/;

  SA.db = {
    onChange: function (fn) { listeners.push(fn); },

    unreadable: 0,           // reports the last read had to leave out
    badIds: [],

    /**
     * Saves a report. With `form` ({ uid, clear: [pref keys] }) the unsaved form it came from is cleared in the SAME
     * transaction: the phone can die at any moment and there is either the form or the report, never neither and
     * never both. A form saved once already (double tap, a second tab) gives back the report it made.
     */
    add: function (record, form) {
      if (form && form.uid) record.uid = form.uid;
      if (!record.uid) record.uid = Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
      // The second copy FIRST: if the phone dies in the next line and Chrome throws the database away, it is there.
      return SA.backup.put(record).then(function () { return SA.db.restore(record, form); }).catch(function (error) {
        // Storage full: the copies of reports already in an Excel make room, once
        if (!error || error.name !== 'QuotaExceededError') throw error;
        return SA.db.all().then(function (all) { return SA.backup.tidy(all, true); })
          .then(function () { return SA.db.restore(record, form); });
      }).then(function (saved) {
        SA.backup.mark([saved]);
        return saved;
      }, function (error) {
        // Not saved, and the guard is told so: no copy that would bring it back later
        return SA.backup.remove([record]).then(function () { throw error; });
      });
    },

    /**
     * The cars of one convoy (v77), each a report of its own with its own uid: all of them or none, in one
     * transaction. One that is there already (a double tap, or put back from its second copy) is not made twice.
     */
    addAll: function (records, form) {
      function copies() { return Promise.all(records.map(function (r) { return SA.backup.put(r); })); }
      function write() {
        return tx([RECORDS, PREFS], 'readwrite', function (store, set) {
          var saved = [];
          var known = store(PREFS).get('savedForms');
          known.onsuccess = function () {
            var list = known.result && known.result.value || [], fresh = [];
            function next(i) {
              if (i === records.length) {
                set(saved);                          // here, not at the start: tx takes what its work returned first
                fresh.push({ uid: form.uid, id: saved[0].id });
                store(PREFS).put({ key: 'savedForms', value: list.concat(fresh).slice(-400) });
                (form.clear || []).forEach(function (key) { store(PREFS).delete(key); });
                return;
              }
              var record = records[i];
              function add() {
                delete record.id;                  // of a try that was rolled back
                var request = store(RECORDS).add(record);
                request.onsuccess = function () {
                  record.id = request.result;
                  saved.push(record);
                  fresh.push({ uid: record.uid, id: record.id });
                  next(i + 1);
                };
              }
              var before = list.filter(function (f) { return f.uid === record.uid; })[0];
              if (!before) { add(); return; }
              var old = store(RECORDS).get(before.id);
              old.onsuccess = function () { if (old.result) { saved.push(old.result); next(i + 1); } else add(); };
            }
            next(0);
          };
        });
      }
      return copies().then(write).catch(function (error) {
        if (!error || error.name !== 'QuotaExceededError') throw error;
        return SA.db.all().then(function (all) { return SA.backup.tidy(all, true); }).then(write);
      }).then(function (saved) {
        SA.backup.mark(saved);
        return changed(saved);
      }, function (error) {
        return SA.backup.remove(records).then(function () { throw error; });
      });
    },

    /** Into the database only: `add` without its second copy, and what the second copy puts back. */
    restore: function (record, form) {
      form = form || { uid: record.uid };
      return tx([RECORDS, PREFS], 'readwrite', function (store, set) {
        function write(done) {
          var request = store(RECORDS).add(record);
          request.onsuccess = function () { record.id = request.result; set(record); if (done) done(); };
        }
        if (!form || !form.uid) { write(); return; }
        var known = store(PREFS).get('savedForms');
        known.onsuccess = function () {
          var list = known.result && known.result.value || [];
          function fresh() {
            write(function () {
              var made = [{ uid: form.uid, id: record.id }];
              // A car of a convoy put back: the form all its cars came from is saved too
              if (record.convoy) made.push({ uid: record.convoy.id, id: record.id });
              store(PREFS).put({ key: 'savedForms', value: list.concat(made).slice(-400) });
              (form.clear || []).forEach(function (key) { store(PREFS).delete(key); });
            });
          }
          var before = list.filter(function (f) { return f.uid === form.uid; })[0];
          if (!before) { fresh(); return; }
          var old = store(RECORDS).get(before.id);
          old.onsuccess = function () { if (old.result) set(old.result); else fresh(); };
        };
      }).then(changed);
    },

    /** Forgets the unsaved form, if it is still the one named: another tab may have its own by now. */
    dropForm: function (uid, keys) {
      return tx(PREFS, 'readwrite', function (store) {
        keys.forEach(function (key) {
          var request = store.get(key);
          request.onsuccess = function () {
            if (request.result && request.result.value && request.result.value.uid === uid) store.delete(key);
          };
        });
      });
    },

    remove: function (id) {
      return forgetCopies([id]).then(function () {
        return tx(RECORDS, 'readwrite', function (store) { store.delete(id); });
      }).then(changed);
    },

    removeMany: function (ids) {
      return forgetCopies(ids).then(function () {
        return tx(RECORDS, 'readwrite', function (store) { ids.forEach(function (id) { store.delete(id); }); });
      }).then(changed);
    },

    /** Every record, oldest first. */
    all: function () {
      return tx(RECORDS, 'readonly', function (store, set) {
        SA.db.unreadable = 0;
        SA.db.badIds = [];
        readAll(store, store, undefined, set);
      });
    },

    /** How many reports this copy of the app holds (the version line says it). */
    count: function () {
      return tx(RECORDS, 'readonly', function (store, set) {
        var request = store.count();
        request.onsuccess = function () { set(request.result); };
      });
    },

    /** The reports filed under a session, and every other one of the days from..to; oldest first. The caller
        picks the ones of its shift: they can carry another session's id (see shiftKey in app.js). */
    ofShift: function (sessionId, from, to) {
      var own = [], near = [];
      return tx(RECORDS, 'readonly', function (store) {
        readAll(store, store.index('bySession'), sessionId, function (list) { own = list; });
        readAll(store, store.index('byDate'), IDBKeyRange.bound(from, to), function (list) { near = list; });
      }).then(function () {
        var seen = {};
        return own.concat(near).filter(function (r) { return seen[r.id] ? false : (seen[r.id] = true); })
          .sort(function (a, b) { return a.id - b.id; });
      });
    },

    markSent: function (ids, when) { return stamp(ids, 'sentAt', when); },
    markExported: function (ids, when) { return stamp(ids, 'exportedAt', when); },
    /** An Open finding closed later by an UPDATE TEMUAN report (findings.js). */
    markClosed: function (id, when) { return stamp([id], 'closedAt', when); },

    getPref: function (key, fallback) {
      return tx(PREFS, 'readonly', function (store, set) {
        var request = store.get(key);
        request.onsuccess = function () {
          set(request.result ? request.result.value : fallback);
        };
      });
    },

    /** `only`: not into the second copy (it comes from there). */
    setPref: function (key, value, only) {
      if (!only && COPIED.test(key)) SA.backup.putNote('pref:' + key, value);
      if (COPIED.test(key)) SA.backup.tracePref(key, value);
      return tx(PREFS, 'readwrite', function (store) {
        store.put({ key: key, value: value });
      });
    }
  };
}(window.SA));
