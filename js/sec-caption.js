/* The Security Officer's WhatsApp reports.
 *
 * These are the deliverable. Their wording was agreed line by line with Billy
 * on 2026-10-01 and is recorded in the README; change it there first.
 *
 * Rules shared by all of them:
 *
 *   - Names are the full names from the personnel list, no ID numbers.
 *   - The BKO is always the LAST numbered line of an officer list, and reads
 *     "-" when there is none. The number is counted, never typed: two officers
 *     make it 3., three make it 4.
 *   - Colons line up within each block. The padding is computed from the
 *     labels, so no width is written down anywhere.
 *   - The post is the Excel post name, everywhere in the text.
 */

(function (SA) {

  var S = SA.SECURITY;

  /** "1. RAFILINDO", "2. YONDA RAFANA", "3. BKO TNI : -" */
  function numbered(names, bkoLabel, bko, indent) {
    var lead = indent || '';
    var lines = (names || []).map(function (name, index) {
      return lead + (index + 1) + '. ' + name;
    });
    lines.push(lead + ((names || []).length + 1) + '. ' + bkoLabel + ' : ' +
      (bko && String(bko).trim() ? String(bko).trim() : '-'));
    return lines;
  }

  /** To / Cc / Hal, then a blank line. */
  function header(hal) {
    var line = SA.aligner(['To', 'Cc', 'Hal']);
    return [line('To', S.TO), line('Cc', S.CC), line('Hal', hal), ''];
  }

  function officerBlock(record) {
    return ['NAMA PETUGAS SECURITY :']
      .concat(numbered(record.officers, 'BKO TNI', record.bko));
  }

  /**
   * "Bagaimana : first line" with each further line typed in the box set under
   * the value, not flush left where it would read as a line of its own.
   */
  function block(line, label, text) {
    var rows = String(text || '').split(/\r?\n/)
      .map(function (row) { return row.trim(); })
      .filter(function (row, i) { return row || i === 0; });
    // The width of "Bagaimana : " (an empty value would print '-', so measure 'x').
    var indent = new Array(line(label, 'x').length).join(' ');
    return [line(label, rows[0])].concat(rows.slice(1).map(function (row) { return indent + row; }));
  }

  function hasBko(record) { return !!(record.bko && String(record.bko).trim()); }

  function trim(value) { return String(value || '').trim(); }

  /** The three Access Control reports (v68) share one frame: header, crew, a sentence, the facts, the outcome. */
  function accessFrame(record, title, body) {
    var line = SA.aligner(['Hari/Tgl', 'Shift']);
    return header(title + ' ' + record.post)
      .concat([line('Hari/Tgl', SA.longDate(SA.parseDate(record.date))), line('Shift', SA.shiftText(record.shift)), ''])
      .concat(officerBlock(record)).concat(['']).concat(body).concat(['', 'Salam,'])
      .concat(record.officers || []).join('\n');
  }

  /** [label, value] lines with their colons in line; the empty ones are left out. */
  function facts(pairs) {
    var filled = pairs.filter(function (p) { return trim(p[1]); });
    var line = SA.aligner(filled.map(function (p) { return p[0]; }));
    return filled.map(function (p) { return line(p[0], trim(p[1])); });
  }

  function findingLines(record, text) {
    return ['Temuan: ' + SA.sentence(text), 'Tindak lanjut: ' + SA.sentence(record.followUp),
      'Status: ' + SA.findings.status(record)];
  }

  SA.secCaption = {

    numbered: numbered,
    header: header,
    block: block,

    /** The hourly check. The date is the date of the scheduled hour, so the
        00:00 check of a Sore shift is dated the next day, as it happened. */
    check: function (record) {
      var when = SA.shiftHourDate(record.shiftDate, record.hour);
      var line = SA.aligner(['Hari/Tgl', 'Shift']);
      var post = record.post;

      var sentence = record.missed
        // v65: the hour that could not be checked, and why -- the photo shows it
        ? 'Pukul ' + SA.hourText(record.hour) + ' WIB, Petugas Security Pos ' + post +
          ' mohon izin melaporkan bahwa pengecekan jam ini TIDAK DAPAT DILAKUKAN. Kendala: ' +
          (String(record.missedReason || '').trim() || '-') + '. ' + SA.sentence(record.missedNote) +
          ' Dokumentasi kendala terlampir.'
        : 'Pukul ' + SA.hourText(record.hour) + ' WIB, Petugas Security Pos ' + post +
        (hasBko(record) ? ' bersama BKO TNI' : '') +
        ' mohon izin untuk melaporkan situasi ' + post + ' saat ini. ' +
        'Petugas standby di pos penjagaan setelah melaksanakan patroli dan ' +
        'Guard Tour Point. Situasi dan kondisi ' + post + ' saat ini terpantau ' +
        'dalam keadaan aman dan terkendali.';

      return header('LAPORAN PETUGAS ' + post)
        .concat([
          line('Hari/Tgl', SA.longDate(when)),
          line('Shift', SA.shiftText(record.shift)),
          ''
        ])
        .concat(officerBlock(record))
        .concat([
          '',
          sentence,
          '',
          'Demikian Komandan, laporan dari Petugas Pos ' + post + '.',
          '',
          'Salam hormat,'
        ])
        .concat(record.officers || [])
        .join('\n');
    },

    /**
     * Access Control: goods going in or out, checked against the Cargo Manifest.
     * "Pukul" is the actual time the check happened, typed or picked -- not a
     * scheduled hour. "Dari" defaults to the post; "menuju" and the approver are
     * typed.
     */
    access: function (record) {
      if (record.items) return SA.secCaption.goods(record);          // v68
      var line = SA.aligner(['Hari/Tgl', 'Shift']);
      var direction = String(record.direction || S.accessDirections[0]).toLowerCase();
      var sentence =
        'Pukul ' + (record.accessTime || '-') + ' WIB, petugas melakukan access control ' +
        direction + ' dari ' + (record.from || record.post).trim() + ' menuju ' +
        ((record.to || '').trim() || '-') + '. Barang tertera di Cargo Manifest dan telah di-ACC oleh ' +
        ((record.approvedBy || '').trim() || '-') + '.' +
        // v65: the mirror check under the vehicle (screening)
        (record.mirror ? ' Pemeriksaan kolong kendaraan (mirror): ' + record.mirror + '.' : '');

      return header('LAPORAN ACCESS CONTROL ' + record.post)
        .concat([
          line('Hari/Tgl', SA.longDate(SA.parseDate(record.date))),
          line('Shift', SA.shiftText(record.shift)),
          ''
        ])
        .concat(officerBlock(record))
        .concat(['', sentence, S.CLEAR_SITUATION, '', 'Salam,'])
        .concat(record.officers || [])
        .join('\n');
    },

    /**
     * Body check with a metal detector on the staff coming in and going out at
     * shift change. "Pukul" is the actual time, typed. One sentence, then the
     * situation line -- or, when something was found, what was found.
     */
    body: function (record) {
      if (record.method !== undefined) return SA.secCaption.screening(record);      // v68
      var line = SA.aligner(['Hari/Tgl', 'Shift']);
      var post = record.post;
      var sentence =
        'Pukul ' + (record.bodyTime || '-') + ' WIB, saat pergantian shift, petugas melakukan ' +
        'body check menggunakan metal detector terhadap karyawan yang masuk dan keluar ' + post + '.';
      var outcome = record.bodyResult === 'found'
        // One full stop at the end, whether or not the guard typed one.
        ? ['Temuan: ' + SA.sentence(record.bodyFinding),
           'Tindak lanjut: ' + SA.sentence(record.followUp),
           'Status: ' + SA.findings.status(record)]
        : [S.CLEAR_SITUATION];

      return header('LAPORAN BODY CHECK ' + post)
        .concat([
          line('Hari/Tgl', SA.longDate(SA.parseDate(record.date))),
          line('Shift', SA.shiftText(record.shift)),
          ''
        ])
        .concat(officerBlock(record))
        .concat(['', sentence]).concat(outcome).concat(['', 'Salam,'])
        .concat(record.officers || [])
        .join('\n');
    },

    /** v68: goods in or out -- what, how many, the manifest, who carries it and in what. */
    goods: function (record) {
      var direction = trim(record.direction).toLowerCase() || 'barang -';
      var byHand = record.carriedBy === S.CARRIED_BY_HAND;
      // The manifest is optional since v76: only said when there is one, by number or by photo
      var photo = function (slot) { return (record.photos || []).some(function (p) { return p.slot === slot; }); };
      var manifest = trim(record.manifestNo) || photo(0);
      var items = (record.items || []).map(function (i, n) { return (n + 1) + '. ' + SA.secRecords.itemText(i); });
      return accessFrame(record, 'LAPORAN ACCESS CONTROL BARANG', [
        'Pukul ' + (record.accessTime || '-') + ' WIB, petugas melakukan access control ' + direction + ' dari ' +
          (trim(record.from) || '-') + ' menuju ' + (trim(record.to) || '-') + '.',
        '', 'BARANG :'
      ].concat(items.length ? items : [photo(2) ? '(lihat foto)' : '-']).concat(['']).concat(facts([
        ['No. manifest', record.manifestNo],
        ['Pembawa', record.carrier],
        ['Dibawa dengan', byHand ? 'Dijinjing (tanpa kendaraan)' : 'Kendaraan ' + trim(record.plate)],
        ['ACC oleh', record.approvedBy],
        ['Mirror', record.mirror]        // only a form begun on v65-v67 has one here
      ])).concat(['', (manifest ? 'Barang sesuai Cargo Manifest. ' : '') + S.CLEAR_SITUATION]));
    },

    /** v68: people in or out, with a metal detector or by hand. */
    screening: function (record) {
      var out = record.direction === 'Keluar';
      var names = SA.secRecords.lines(record.names);
      var people = Number(record.people) || names.length;
      var body = ['Pukul ' + (record.bodyTime || '-') + ' WIB, petugas melakukan screening personil terhadap ' +
        people + ' orang ' + (trim(record.category) || '-').toLowerCase() + ' yang ' + (out ? 'keluar dari ' : 'masuk ke ') +
        record.post + ', ' + (record.method === S.METHOD_DETECTOR ? 'menggunakan metal detector.'
          : 'secara manual (tanpa metal detector).')];
      var about = facts([['Perusahaan / asal', record.company], ['Keperluan', record.purpose], ['Bertemu', record.visiting]]);
      if (about.length) body = body.concat(['']).concat(about);
      if (names.length) {
        body = body.concat(['', 'NAMA :']).concat(names.map(function (n, i) { return (i + 1) + '. ' + n; }));
        if (people > names.length) body.push('dan ' + (people - names.length) + ' orang lainnya');
      }
      return accessFrame(record, 'LAPORAN SCREENING PERSONIL', body.concat(['']).concat(
        record.bodyResult === 'found' ? findingLines(record, record.bodyFinding) : [S.CLEAR_SITUATION]));
    },

    /** v68: a vehicle in or out, with the inspection mirror under it. */
    vehicle: function (record) {
      var found = record.mirror === S.MIRROR_FOUND;
      var notDone = record.mirror === S.MIRROR_NOT_DONE;
      var body = ['Pukul ' + (record.vehicleTime || '-') + ' WIB, petugas melakukan access control kendaraan ' +
        (record.direction === 'Keluar' ? 'keluar dari ' : 'masuk ke ') + record.post + '.', '']
        .concat(facts([
          ['Plat nomor', record.plate], ['Jenis', record.vehicleType], ['Pengemudi', record.driver],
          ['Penumpang', (Number(record.passengers) || 0) + ' orang'],
          ['Perusahaan', record.company], ['Keperluan', record.purpose],
          ['Mirror (kolong)', SA.secRecords.mirrorText(record)]
        ])).concat([''])
        .concat(found ? findingLines(record, record.vehicleFinding)
          // "nihil temuan" only when someone looked
          : [notDone ? 'Situasi aman dan terkendali.' : S.CLEAR_SITUATION]);
      return accessFrame(record, 'LAPORAN ACCESS CONTROL KENDARAAN', body);
    },

    /**
     * v77: a convoy, one message for all its cars (`list`: a report per car). One line per car, each thing in it with
     * its label, so it stays short enough to read in the group -- and the office tool can read it back.
     */
    convoy: function (list) {
      var first = list[0];
      var goods = first.kind === 'access';
      function same(key) { return list.every(function (r) { return trim(r[key]) === trim(first[key]); }); }
      function photo(r, slot) { return (r.photos || []).some(function (p) { return p.slot === slot; }); }
      var cars = [];
      list.forEach(function (r, i) {
        var said = goods
          ? [r.carriedBy === S.CARRIED_BY_HAND ? 'Dijinjing' : r.plate || '-', ['Pembawa', r.carrier], ['Manifest', r.manifestNo]]
          : [r.plate || '-', r.vehicleType || '-', ['Pengemudi', r.driver], ['Penumpang', Number(r.passengers) || ''],
            ['Perusahaan', same('company') ? '' : r.company], ['Keperluan', same('purpose') ? '' : r.purpose],
            ['Mirror', SA.secRecords.mirrorText(r)]];
        cars.push((i + 1) + '. ' + said.map(function (x) {
          return !Array.isArray(x) ? trim(x) : trim(x[1]) ? x[0] + ': ' + trim(x[1]) : '';
        }).filter(Boolean).join(' · '));
        if (goods) {
          var items = (r.items || []).filter(function (item) { return trim(item.name); }).map(SA.secRecords.itemText);
          if (!items.length && photo(r, 2)) items = ['(lihat foto)'];
          items.forEach(function (text) { cars.push('- ' + text); });
        } else if (r.mirror === S.MIRROR_FOUND) {
          cars = cars.concat(findingLines(r, r.vehicleFinding));
        }
      });
      var head = 'Pukul ' + ((goods ? first.accessTime : first.vehicleTime) || '-') + ' WIB, petugas melakukan access control ';
      if (goods) {
        var manifest = list.some(function (r) { return trim(r.manifestNo) || photo(r, 0); });
        return accessFrame(first, 'LAPORAN ACCESS CONTROL BARANG', [
          head + (trim(first.direction).toLowerCase() || 'barang -') + ' dari ' + (trim(first.from) || '-') + ' menuju ' +
            (trim(first.to) || '-') + '.', '', 'KONVOI ' + list.length + ' KENDARAAN :'
        ].concat(cars).concat(['']).concat(facts([['ACC oleh', first.approvedBy]]))
          .concat(['', (manifest ? 'Barang sesuai Cargo Manifest. ' : '') + S.CLEAR_SITUATION]));
      }
      var found = list.some(function (r) { return r.mirror === S.MIRROR_FOUND; });
      var unseen = list.some(function (r) { return r.mirror === S.MIRROR_NOT_DONE; });
      var about = facts([['Perusahaan', same('company') ? first.company : ''], ['Keperluan', same('purpose') ? first.purpose : '']]);
      return accessFrame(first, 'LAPORAN ACCESS CONTROL KENDARAAN', [
        head + 'kendaraan ' + (first.direction === 'Keluar' ? 'keluar dari ' : 'masuk ke ') + first.post + '.', '',
        'KONVOI ' + list.length + ' KENDARAAN :'
      ].concat(cars).concat(about.length ? [''].concat(about) : [])
        .concat(found ? [] : ['', unseen ? 'Situasi aman dan terkendali.' : S.CLEAR_SITUATION]));
    },

    /** v68: an MWT, a visit or another event at the post. */
    event: function (record) {
      var M = SA.mgmtRecords;
      var line = SA.aligner(['Hari/Tgl', 'Shift', 'Pukul', 'Jenis']);
      var groups = M.groupsOf(record);
      var how = M.howLines(record);
      var out = header(SA.secRecords.eventTitle(record) + ' ' + record.post).concat([
        line('Hari/Tgl', SA.longDate(SA.parseDate(record.date))),
        line('Shift', SA.shiftText(record.shift)),
        line('Pukul', M.hours(record)),
        line('Jenis', record.eventType), ''
      ]).concat(officerBlock(record)).concat(['', 'KEGIATAN :']);
      out = out.concat(SA.secRecords.lines(record.what).length ? SA.secRecords.lines(record.what) : ['-']);
      out.push('', 'YANG HADIR' + (groups.length ? ' (' + M.attendees(record) + ' orang)' : '') + ' :');
      if (!groups.length) out.push('-');
      groups.forEach(function (g) {
        out.push(g.party || '-');
        out = out.concat(g.names.map(function (n) { return '- ' + n; }));
      });
      // Both optional at a post
      if (trim(record.why)) out = out.concat(['', 'TUJUAN :']).concat(SA.secRecords.lines(record.why));
      if (how.length) out = out.concat(['', 'URUTAN KEGIATAN :']).concat(how.map(function (h) { return '- ' + h; }));
      return out.concat(['', SA.sentence(record.closing || SA.MGMT.CLOSING), '', 'Salam,'])
        .concat(record.officers || []).join('\n');
    },

    /** One incident, sent the moment it is written. */
    incident: function (record) {
      var labels = ['Hari/Tgl', 'Shift', 'Kejadian', 'Tindakan', 'Status'];
      S.questions.forEach(function (q) { labels.push(q.label); });
      var line = SA.aligner(labels);
      var answers = record.answers || {};

      var lines = header('LAPORAN KEJADIAN ' + record.post).concat([
        line('Hari/Tgl', SA.longDate(SA.parseDate(record.date))),
        line('Shift', SA.shiftText(record.shift)),
        line('Kejadian', SA.secCaption.incidentName(record)),
        ''
      ]);

      S.questions.forEach(function (q) {
        lines = lines.concat(block(line, q.label, answers[q.key]));
      });

      lines.push('');
      lines = lines.concat(block(line, 'Tindakan', record.tindakan));
      lines.push(line('Status', SA.findings.status(record)));
      lines.push('');
      lines.push('Pelapor :');
      lines = lines.concat(numbered(record.officers, 'BKO TNI', record.bko));
      lines.push('');
      lines.push('Salam..');
      return lines.join('\n');
    },

    /** Closing an Open finding later: "UPDATE TEMUAN <POS>". */
    close: function (record) {
      return SA.findings.closeCaption(record,
        header('UPDATE TEMUAN ' + record.post),
        ['Pelapor :'].concat(numbered(record.officers, 'BKO TNI', record.bko)).concat(['', 'Salam..']));
    },

    /** "VANDALISME", or "OTHER - pagar dirusak" when it was typed. */
    incidentName: function (record) {
      var type = String(record.incidentType || '').toUpperCase();
      var other = (record.otherText || '').trim();
      return record.incidentType === SA.otherTypeOf(record.team) && other ? type + ' - ' + other : type;
    },

    /** The end-of-shift report. Sections A and B were frozen onto the record
        when it was saved, so re-sending it later prints the same thing. */
    shift: function (record) {
      var line = SA.aligner(['Hari/Tgl', 'Shift']);
      var lines = header('LAPORAN PETUGAS ' + record.post).concat([
        line('Hari/Tgl', SA.longDate(SA.parseDate(record.shiftDate))),
        line('Shift', SA.shiftText(record.shift)),
        ''
      ]).concat(officerBlock(record));

      lines.push('');
      lines.push('A. PEMERIKSAAN DAN CEK LIST :');
      var checks = record.checkLines || [];
      if (!checks.length) lines.push('   -');
      checks.forEach(function (check) {
        // Who sent it: two guards on two phones take turns (v17). Records from
        // before carry no name and print the bare tick.
        lines.push('   - Pukul ' + SA.hourText(check.hour) + ' WIB' +
          (check.done ? ' ✓' + (check.by ? ' (' + check.by + ')' : '')
            : check.missed ? ' — tidak dilakukan: ' + (check.reason || '-') + ' (foto terlampir)'
            : ' — tidak ada laporan'));
      });

      lines.push('');
      lines.push('B. KEJADIAN (apa, siapa, kapan, dimana, mengapa, bagaimana) :');
      var incidentLine = SA.aligner(S.incidentTypes);
      var summary = record.incidentSummary || {};
      S.incidentTypes.forEach(function (type) {
        lines.push('   ' + incidentLine(type, summary[type] || 'None'));
      });

      lines.push('');
      lines.push('C. SITUASI AKHIR SERAH TERIMA :');
      var cLine = SA.aligner(['Jam serah terima', 'Shift lanjut']);
      lines.push('   - ' + cLine('Jam serah terima', record.handover ? record.handover + ' WIB' : '-'));
      lines.push('   - ' + cLine.head('Shift lanjut'));
      lines = lines.concat(numbered(record.nextOfficers, 'BKO', record.nextBko, '     '));
      lines.push('   - ' + (record.finalSituation || S.FINAL_SITUATION).trim());

      lines.push('');
      lines.push('Salam..');
      return lines.join('\n');
    }
  };
}(window.SA));
