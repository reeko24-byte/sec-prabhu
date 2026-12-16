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

  SA.backup = {
    ready: ready,

    /** Before the report goes into the database. */
    put: function (record) { return ready ? safe(put(reportName(record), record), false) : Promise.resolve(false); },

    /** Its id, and later: sent, exported, closed. */
    mark: function (records) {
      return ready ? each(records, function (r) { return put(markName(r), marksOf(r)); }) : Promise.resolve();
    },

    /** Deleted on purpose: it must not come back. */
    remove: function (records) {
      return ready ? safe(each(records, function (r) {
        return drop(reportName(r)).then(function () { return drop(markName(r)); });
      })) : Promise.resolve();
    },

    putNote: function (name, value) { return ready ? putNote(name, value) : Promise.resolve(); },
    getNote: function (name) { return ready ? safe(getNote(name), null) : Promise.resolve(null); },
    dropNote: function (name) { return ready ? dropNote(name) : Promise.resolve(); },

    /** At start: every report the database no longer has goes back into it. Resolves with how many. */
    recover: function () {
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
