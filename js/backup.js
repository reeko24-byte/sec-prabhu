/* The second copy of every report (v67).
 *
 * Reports live in IndexedDB. When the phone ends the browser in the middle of a write, that database can be left
 * torn, and at the next start Chrome does not repair it: it DELETES it, whole ("IndexedDB recovering from a corrupted
 * (and deleted) database"). That is how a shift's checks vanished after a crash. Nothing inside IndexedDB can
 * survive it, so a copy is kept in Cache Storage: another part of the browser, with one file per entry, where a torn
 * write costs that entry only.
 *
 *   lap/<day>/<uid>     one report with its photos (the day it was saved)
 *   tanda/<uid>         what changed since: { id, sentAt, exportedAt, closedAt }
 *   cat/<name>/<seq>    a note: the shift, the form on screen. Written new before the old one is removed.
 *
 * It does not survive "hapus data" in the browser's settings, a cleaner app or an uninstall: those take both.
 * Nor does it survive Chrome itself: short of storage, Chrome throws away everything IndexedDB and Cache Storage hold
 * for a site whose storage is not locked (navigator.storage.persist). So the last days' reports also leave a trace in
 * localStorage, which that clean-up does not touch (v80): all their text, and the small picture of each photo.
 *
 *   laporan-jejak:<time>:<uid>     { r: the report without pictures, m: marks, t: [small pictures as data URLs] }
 *   laporan-jejak-pref:<key>       the settings: the running shift and its history
 *
 * localStorage reaches the disk seconds later: a report deleted just before the phone killed the app was still in it. So
 * a deletion is noted in the cache too (hapus/<uid>), until a later start finds the trace gone.
 *
 * Every function here resolves, whatever happens: the copy must never stop a report from being saved.
 */

(function (SA) {
  var CACHE = 'laporan-cadangan';            // NOT "superapp-laporan-…": sw.js clears those at every update
  var ROOT = 'cadangan/';
  var DAY = 24 * 60 * 60 * 1000;
  var KEEP_EXPORTED = 3 * DAY;
  var KEEP_LONGEST = 14 * DAY;
  var SLOW = 10000;                          // a cache that does not answer must not hold up Simpan
  var MAGIC = 'LTC1';

  var ready = !!(window.caches && window.Response && window.Blob);

  /* -- One value with Blobs anywhere in it <-> one Blob --------------------- */

  function pack(value) {
    var blobs = [];
    function walk(v) {
      if (v instanceof Blob) { blobs.push(v); return { $blob: [v.size, v.type] }; }
      if (Array.isArray(v)) return v.map(walk);
      if (v && typeof v === 'object') {
        var copy = {};
        Object.keys(v).forEach(function (k) { copy[k] = walk(v[k]); });
        return copy;
      }
      return v;
    }
    var head = new TextEncoder().encode(JSON.stringify({ v: walk(value) }));
    var size = ('00000000' + head.length.toString(16)).slice(-8);
    return new Blob([MAGIC + size, head].concat(blobs));
  }

  function unpack(blob) {
    return blob.slice(0, 12).text().then(function (start) {
      if (start.slice(0, 4) !== MAGIC) throw new Error('bukan cadangan');
      var at = 12 + parseInt(start.slice(4), 16);
      return blob.slice(12, at).text().then(function (text) {
        function walk(v) {
          if (Array.isArray(v)) return v.map(walk);
          if (v && typeof v === 'object') {
            if (v.$blob) {
              var part = blob.slice(at, at + v.$blob[0], v.$blob[1]);
              at += v.$blob[0];
              if (part.size !== v.$blob[0]) throw new Error('cadangan terpotong');
              return part;
            }
            Object.keys(v).forEach(function (k) { v[k] = walk(v[k]); });
          }
          return v;
        }
        return walk(JSON.parse(text).v);
      });
    });
  }

  /* -- The cache ------------------------------------------------------------ */

  function cache() { return caches.open(CACHE); }
  function urlOf(name) { return new URL(ROOT + name, location.href.split('#')[0].split('?')[0]).href; }

  function names() {
    var root = urlOf('');
    return cache().then(function (c) { return c.keys(); }).then(function (requests) {
      return requests.map(function (r) { return r.url; }).filter(function (u) { return u.indexOf(root) === 0; })
        .map(function (u) { return u.slice(root.length); });
    });
  }
  function put(name, value) {
    return cache().then(function (c) { return c.put(urlOf(name), new Response(pack(value))); });
  }
  function read(name) {
    return cache().then(function (c) { return c.match(urlOf(name)); }).then(function (response) {
      if (!response) throw new Error('tidak ada');
      return response.blob();
    }).then(unpack);
  }
  function drop(name) { return cache().then(function (c) { return c.delete(urlOf(name)); }); }

  /** Never rejects and never waits longer than SLOW. */
  function safe(promise, fallback) {
    return Promise.race([
      promise.catch(function () { return fallback; }),
      new Promise(function (resolve) { setTimeout(function () { resolve(fallback); }, SLOW); })
    ]);
  }

  function each(list, work) {
    return list.reduce(function (chain, item) {
      return chain.then(function () { return work(item); }).catch(function () {});
    }, Promise.resolve());
  }

  /* -- Reports -------------------------------------------------------------- */

  /** A report's own name. Reports saved before v67 have no uid: their id and time stand in. */
  function keyOf(record) {
    return record.uid || 'lama-' + record.id + '-' + String(record.timestamp || '').replace(/\D/g, '');
  }
  function dayOf(record) { return /^\d{4}-\d\d-\d\d/.test(record.timestamp || '') ? record.timestamp.slice(0, 10) : record.date; }
  function reportName(record) { return 'lap/' + dayOf(record) + '/' + encodeURIComponent(keyOf(record)); }
  function marksOf(record) {
    return { id: record.id, sentAt: record.sentAt, exportedAt: record.exportedAt, closedAt: record.closedAt };
  }
  function markName(record) { return 'tanda/' + encodeURIComponent(keyOf(record)); }

  function goneName(record) { return 'hapus/' + encodeURIComponent(keyOf(record)); }

  function expired(record, now) {
    var age = now - SA.parseDate(dayOf(record)).getTime();
    return age > KEEP_LONGEST || (record.exportedAt && age > KEEP_EXPORTED);
  }

  /* -- Notes ---------------------------------------------------------------- */

  var queue = Promise.resolve();      // one note at a time, in the order they were written
  var lastSeq = 0;

  function notes(name) {
    var prefix = 'cat/' + encodeURIComponent(name) + '/';
    return names().then(function (all) {
      return all.filter(function (n) { return n.indexOf(prefix) === 0; }).sort().reverse();    // newest first
    });
  }

  function putNote(name, value) {
    lastSeq = Math.max(lastSeq + 1, Date.now());
    var mine = 'cat/' + encodeURIComponent(name) + '/' + ('0000000000000000' + lastSeq).slice(-16);
    queue = queue.then(function () {
      return put(mine, value).then(function () { return notes(name); }).then(function (list) {
        return each(list.filter(function (n) { return n < mine; }), drop);
      });
    }).catch(function () {});
    return queue;
  }

  function getNote(name) {
    return queue.then(function () { return notes(name); }).then(function (list) {
      // The newest that can be read: one torn by a crash leaves the one before it
      return list.reduce(function (found, n) {
        return found.then(function (value) { return value !== undefined ? value : read(n).catch(function () {}); });
      }, Promise.resolve(undefined));
    }).then(function (value) { return value === undefined ? null : value; }).catch(function () { return null; });
  }

  function dropNote(name) {
    queue = queue.then(function () { return notes(name); }).then(function (list) { return each(list, drop); })
      .catch(function () {});
    return queue;
  }

  /* -- The trace (v80) -------------------------------------------------------- */

  var TRACE = 'laporan-jejak:', TRACE_PREF = 'laporan-jejak-pref:';
  var TRACE_KEEP = 3 * DAY;
  var TRACE_MAX = 2500000;          // characters; localStorage holds about 5 million, shared with this site's other apps

  function traceKeys() {            // oldest first: the name starts with the time
    var list = [];
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var key = localStorage.key(i);
        if (key.indexOf(TRACE) === 0) list.push(key);
      }
    } catch (e) { /* blocked */ }
    return list.sort();
  }
  function traceOf(record, keys) {
    var end = ':' + keyOf(record);
    return (keys || traceKeys()).filter(function (k) { return k.slice(-end.length) === end; })[0] || null;
  }
  function timeOf(record) {
    var t = String(record.timestamp || '').replace(/\D/g, '').slice(0, 14);
    return (t || '0') + '0'.repeat(Math.max(0, 14 - t.length));
  }

  /** Room for what is about to be written: the oldest go first. */
  function traceRoom(need) {
    var keys = traceKeys(), sizes = keys.map(function (k) { return (localStorage.getItem(k) || '').length; });
    var total = sizes.reduce(function (a, b) { return a + b; }, 0);
    for (var i = 0; i < keys.length && total + need > TRACE_MAX; i++) { localStorage.removeItem(keys[i]); total -= sizes[i]; }
  }
  function traceSize() {
    return traceKeys().reduce(function (sum, k) { return sum + (localStorage.getItem(k) || '').length; }, 0);
  }
  function traceWrite(key, text) {
    for (var tries = 0; ; tries++) {
      try { localStorage.setItem(key, text); return true; } catch (e) {
        var old = traceKeys().filter(function (k) { return k !== key; });
        if (!old.length || tries > 400) return false;       // full of something else: no trace, nothing lost
        localStorage.removeItem(old[0]);
      }
    }
  }

  function dataUrl(blob) {
    return new Promise(function (resolve) {
      if (!blob) { resolve(''); return; }
      var reader = new FileReader();
      reader.onload = function () { resolve(String(reader.result)); };
      reader.onerror = function () { resolve(''); };
      reader.readAsDataURL(blob);
    });
  }
  function fromDataUrl(url) {
    var raw = atob(url.slice(url.indexOf(',') + 1)), bytes = new Uint8Array(raw.length);
    for (var i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    return new Blob([bytes], { type: 'image/jpeg' });
  }

  /** `spare`: only if there is room, false when there is not. */
  function trace(record, spare) {
    return Promise.all((record.photos || []).map(function (p) { return dataUrl(p.thumb); })).then(function (small) {
      var bare = Object.assign({}, record, { photos: (record.photos || []).map(function (p) {
        return Object.assign({}, p, { blob: null, thumb: null });
      }) });
      var text = JSON.stringify({ r: bare, m: marksOf(record), t: small });
      if (spare && traceSize() + text.length > TRACE_MAX) return false;
      traceRoom(text.length);
      traceWrite(traceOf(record) || TRACE + timeOf(record) + ':' + keyOf(record), text);
    }).catch(function () {});
  }

  /** Sent, exported, closed: the marks of a report that has its trace already; one without gets it now. */
  function traceMark(record) {
    try {
      var key = traceOf(record);
      if (!key) return trace(record);
      var kept = JSON.parse(localStorage.getItem(key));
      kept.m = marksOf(record);
      traceWrite(key, JSON.stringify(kept));
    } catch (e) { /* the trace must never stop anything */ }
    return Promise.resolve();
  }

  function traceDrop(records) {
    try {
      var keys = traceKeys();
      records.forEach(function (r) { var key = traceOf(r, keys); if (key) localStorage.removeItem(key); });
    } catch (e) { /* as above */ }
  }

  /** {uid: true} of the reports deleted on purpose. */
  function deleted() {
    if (!ready) return Promise.resolve({});
    return names().catch(function () { return []; }).then(function (all) {
      var gone = {};
      all.forEach(function (n) { if (n.indexOf('hapus/') === 0) gone[decodeURIComponent(n.slice(6))] = true; });
      return gone;
    });
  }

  /** Only called when the database was found empty and new: what the trace still knows goes back into it. */
  function traceRecover() {
    var restored = 0;
    var prefs = [];
    try {
      for (var i = 0; i < localStorage.length; i++) if (localStorage.key(i).indexOf(TRACE_PREF) === 0) prefs.push(localStorage.key(i));
    } catch (e) { return Promise.resolve(0); }
    return each(prefs, function (k) {
      var name = k.slice(TRACE_PREF.length);
      return SA.db.getPref(name, null).then(function (now) {
        if (now !== null) return;
        var value = JSON.parse(localStorage.getItem(k));
        if (value && name.indexOf('kept:') === 0) value.photos = 0;        // a kept form's photos have no trace
        return SA.db.setPref(name, value);
      });
    }).then(function () { return Promise.all([SA.db.all(), deleted()]); }).then(function (got) {
      var all = got[0], here = got[1], ids = {};       // deleted on purpose: as if it were here
      all.forEach(function (r) { here[keyOf(r)] = true; ids[r.id] = true; });
      return each(traceKeys(), function (key) {
        var kept = JSON.parse(localStorage.getItem(key)), record = kept.r;
        if (here[keyOf(record)]) return null;
        record.uid = record.uid || keyOf(record);
        record.photos = (record.photos || []).map(function (p, n) {
          if (!kept.t[n]) return null;
          var small = fromDataUrl(kept.t[n]);
          return Object.assign(p, { blob: small, thumb: small, small: true });
        }).filter(Boolean);
        ['sentAt', 'exportedAt', 'closedAt'].forEach(function (k) { if (kept.m[k]) record[k] = kept.m[k]; });
        if (kept.m.id && !ids[kept.m.id]) record.id = kept.m.id; else delete record.id;
        return SA.db.restore(record).then(function (saved) { ids[saved.id] = true; restored += 1; });
      });
    }).then(function () { return restored; }, function () { return restored; });
  }

  /** In the background: the last days' reports without a trace get one (the update to v80), old ones go. */
  function traceTidy(records) {
    var now = Date.now(), keys = traceKeys();
    function age(r) { return now - SA.parseDate(dayOf(r)).getTime(); }
    traceDrop(records.filter(function (r) { return age(r) > TRACE_KEEP; }));
    return deleted().then(function (gone) {
      var here = {};
      records.forEach(function (r) { here[keyOf(r)] = true; });
      return each(Object.keys(gone), function (uid) {
        // In the database: a save that failed at first and was tried again
        if (here[uid] || !traceOf({ uid: uid }, keys)) return drop('hapus/' + encodeURIComponent(uid));
        traceDrop([{ uid: uid }]);          // its note stays until a start that finds it gone
      });
    }).then(function () {
      // The newest first, and only into free room: one left out for lack of it must not push out a newer one
      var full = false;
      return each(records.filter(function (r) { return age(r) <= TRACE_KEEP && !traceOf(r, keys); }).reverse(), function (r) {
        return full ? null : trace(r, true).then(function (fits) { full = fits === false; });
      });
    });
  }

  SA.backup = {
    ready: ready,
    lostToBrowser: 0,         // reports this start took from the trace: Chrome had thrown the rest away

    /** The shift and the logs, beside their note in the cache. Nothing with pictures in it. */
    tracePref: function (key, value) {
      if (key.indexOf('keptPhotos:') === 0) return;
      try {
        // Full: the oldest reports' traces make room. Still no room: no trace at all rather than yesterday's shift
        if (!traceWrite(TRACE_PREF + key, JSON.stringify(value))) localStorage.removeItem(TRACE_PREF + key);
      } catch (e) { /* blocked: only the trace is lost */ }
    },

    /** Before the report goes into the database. */
    put: function (record) {
      if (!ready) return Promise.resolve(false);
      function again(result) { return drop(goneName(record)).catch(function () {}).then(function () { return result; }); }
      return safe(put(reportName(record), record).then(again, function () { return again(false); }), false);
    },

    /** Its id, and later: sent, exported, closed. */
    mark: function (records) {
      return Promise.all([each(records, traceMark),
        ready ? each(records, function (r) { return put(markName(r), marksOf(r)); }) : null]);
    },

    /** Deleted on purpose: it must not come back. */
    remove: function (records) {
      traceDrop(records);
      return ready ? safe(each(records, function (r) {
        return safe(put(goneName(r), {})).then(function () { return drop(reportName(r)); })
          .then(function () { return drop(markName(r)); });
      })) : Promise.resolve();
    },

    putNote: function (name, value) { return ready ? putNote(name, value) : Promise.resolve(); },
    getNote: function (name) { return ready ? safe(getNote(name), null) : Promise.resolve(null); },
    dropNote: function (name) { return ready ? dropNote(name) : Promise.resolve(); },

    /** At start: every report the database no longer has goes back into it. Resolves with how many. */
    recover: function () {
      // `dataSince` is written at the first start: without it the database is new, or was thrown away
      return SA.db.getPref('dataSince', null).catch(function () { return true; }).then(function (known) {
        return SA.backup.recoverCopies().then(function (n) {
          if (known) return n;
          return traceRecover().then(function (more) { SA.backup.lostToBrowser = more; return n + more; });
        });
      });
    },

    recoverCopies: function () {
      if (!ready) return Promise.resolve(0);
      var restored = 0;
      return names().then(function (all) {
        if (!all.length) return 0;
        return Promise.all([SA.db.getPref('dataSince', null), SA.db.all()]).then(function (got) {
          var prefs = {};
          all.forEach(function (n) {
            var part = n.split('/');
            if (part[0] === 'cat') prefs[decodeURIComponent(part[1])] = true;
          });
          // `dataSince` is written at the first start: without it the database is new, or was thrown away
          var lostPrefs = got[0] ? [] : Object.keys(prefs).filter(function (n) { return n.indexOf('pref:') === 0; });
          var here = {}, ids = {};
          got[1].forEach(function (r) { here[keyOf(r)] = true; ids[r.id] = true; });
          var gone = all.filter(function (n) {
            return n.indexOf('lap/') === 0 && !here[decodeURIComponent(n.split('/')[2])];
          });
          return each(lostPrefs, function (n) {
            return getNote(n).then(function (value) {
              if (value !== null) return SA.db.setPref(n.slice(5), value, true);
            });
          }).then(function () {
            return Promise.all(gone.map(function (n) {
              return read('tanda/' + n.split('/')[2]).catch(function () { return {}; }).then(function (m) {
                return { name: n, marks: m };
              });
            }));
          }).then(function (list) {
            /* A convoy (v77) is saved whole or not at all, but its copies are written one by one before that. Some of
               them, with no sign that the saving was finished: it was not, and its form is still there. */
            function halfConvoy(record) {
              if (!record.convoy) return false;
              var cars = all.filter(function (n) {
                return n.indexOf('lap/') === 0 && decodeURIComponent(n.split('/')[2]).indexOf(record.convoy.id + '-') === 0;
              });
              return cars.length < record.convoy.of && !cars.some(function (n) {
                return here[decodeURIComponent(n.split('/')[2])] || all.indexOf('tanda/' + n.split('/')[2]) !== -1;
              });
            }
            list.sort(function (a, b) { return (a.marks.id || Infinity) - (b.marks.id || Infinity) || (a.name < b.name ? -1 : 1); });
            return each(list, function (one) {
              return read(one.name).then(function (record) {
                if (halfConvoy(record)) return drop(one.name);
                record.uid = record.uid || decodeURIComponent(one.name.split('/')[2]);
                ['sentAt', 'exportedAt', 'closedAt'].forEach(function (k) { if (one.marks[k]) record[k] = one.marks[k]; });
                var id = one.marks.id;
                // Its old number, if free: a Tutup temuan names the finding by it
                if (id && !ids[id] && SA.db.badIds.indexOf(id) === -1) record.id = id; else delete record.id;
                return SA.db.restore(record).then(function (saved) { ids[saved.id] = true; restored += 1; });
              });
            });
          }).then(function () { return restored; });
        });
      }).catch(function () { return restored; });
    },

    /** Later, in the background: reports without a copy get one, old copies go. */
    tidy: function (records, hard) {
      if (!hard) traceTidy(records);
      if (!ready) return Promise.resolve();
      var now = Date.now();
      return names().then(function (all) {
        var have = {};
        all.forEach(function (n) { have[n] = true; });
        return each(records, function (r) {
          var name = reportName(r);
          if (expired(r, now) || (hard && r.exportedAt)) {
            return have[name] ? drop(name).then(function () { return drop(markName(r)); }) : null;
          }
          if (have[name] || hard) return null;
          return put(name, r).then(function () { return put(markName(r), marksOf(r)); });
        });
      }).catch(function () {});
    }
  };
}(window.SA));
