/* Security Officer: what goes on the photograph, what the seal binds, and the
 * sheets of the spreadsheet.
 *
 * A Security record looks like:
 *   team 'security', kind 'check' | 'incident' | 'access' | 'body' | 'vehicle' | 'event' | 'shift'
 *   sessionId, post, shift, shiftDate, officers [..], bko, reporter
 *   date, time, timestamp            when it was saved
 *   check:    hour                   the scheduled hour, 0..24
 *             missed (v65): true when it could not be done -- missedReason (S.MISSED_REASONS), missedNote,
 *             and a photo of why
 *   incident: incidentType, otherText, answers {apa..bagaimana, 5W1H; Kapan is 'bilamana'}, tindakan
 *   body:     bodyTime, bodyResult ('none'|'found'), bodyFinding
 *             v68 (Screening Personil; a record with `method`): direction 'Masuk'|'Keluar', category, people (a
 *             number), names (one per line), company, purpose, visiting, method
 *   access:   direction, accessTime, from, to, approvedBy, mirror (v65-v67)
 *             v68 (a record with `items`): items [{name, qty, unit}], manifestNo, carrier, carriedBy, plate
 *   vehicle (v68): direction, vehicleTime, plate, vehicleType, driver, passengers, company, purpose,
 *             mirror (S.vehicleMirror), mirrorReason, mirrorNote, vehicleFinding
 *   convoy (v77, on access and vehicle): { id, no, of } -- one form, several cars, a record per car
 *   event (v68): eventType, timeMode/Start/End, what, why, groups, steps, closing -- as the Manajemen's
 *   close:    closeTime, followUp, ref {..}      closing an Open finding
 *   zone      'North Area' | 'South Area', from the post
 *   findings (incident, body with a find): followUp/tindakan, status -- see findings.js
 *   shift:    checkLines [{hour, done, by, partner, missed, reason}], incidentSummary {type: text},
 *             handover, nextOfficers [..], nextBko, finalSituation
 *   photos [{ blob, thumb, takenAt, sealCode, sealDigest, sealAlgo, lat, long }]
 */

(function (SA) {

  var S = SA.SECURITY;

  var KIND_TITLE = {
    check: 'LAPORAN PENGECEKAN',
    incident: 'LAPORAN KEJADIAN',
    shift: 'LAPORAN SHIFT',
    access: 'LAPORAN ACCESS CONTROL',
    body: 'LAPORAN BODY CHECK',
    vehicle: 'LAPORAN ACCESS CONTROL KENDARAAN',
    close: 'UPDATE TEMUAN'
  };

  function zoneOf(record) {
    return record.zone || (SA.postByName(record.post) || {}).zone || '';
  }

  function trim(value) { return String(value || '').trim(); }
  function lines(text) { return String(text || '').split(/\r?\n/).map(trim).filter(Boolean); }

  /** A screening since v68 says the way, who and how; a Body Check before it does not. */
  function screening(record) { return record.method !== undefined; }
  function people(record) { return Number(record.people) || lines(record.names).length; }
  function screeningText(record) {
    return (record.category || '-') + ' · ' + people(record) + ' orang · ' + (record.method || '-');
  }

  function bodyResult(record) { return record.bodyResult === 'found' ? 'Ada temuan' : 'Nihil temuan'; }

  function crewLine(report) {
    var names = (report.officers || []).join(', ');
    var bko = report.bko && String(report.bko).trim();
    return (names ? 'Petugas: ' + names : '') + (bko ? ' · BKO TNI: ' + bko : '');
  }

  SA.secRecords = {

    KIND_TITLE: KIND_TITLE,

    lines: lines,

    /** "Pipa 6 inch — 10 batang" */
    itemText: function (item) {
      var amount = [trim(item.qty), trim(item.unit)].filter(Boolean).join(' ');
      return (trim(item.name) || '-') + (amount ? ' — ' + amount : '');
    },

    /** Why the mirror was not used: "Sepeda motor", or what was typed under Lainnya. */
    mirrorReason: function (record) {
      var note = trim(record.mirrorNote);
      return !record.mirrorReason ? '-' : record.mirrorReason === 'Lainnya' ? note || '-'
        : record.mirrorReason + (note ? ' — ' + note : '');
    },

    /** "konvoi 2/3": which car of a convoy (v77) this report is; '' for one on its own. */
    convoyText: function (record) {
      return record.convoy ? 'konvoi ' + record.convoy.no + '/' + record.convoy.of : '';
    },

    /** "Aman", "Tidak dilakukan — Sepeda motor" */
    mirrorText: function (record) {
      return (record.mirror || '-') + (record.mirror === S.MIRROR_NOT_DONE ? ' — ' + SA.secRecords.mirrorReason(record) : '');
    },

    /** "LAPORAN MWT", "LAPORAN VISIT", "LAPORAN GIAT" */
    eventTitle: function (record) {
      return 'LAPORAN ' + (record.eventType === 'Giat lain' || !record.eventType ? 'GIAT' : record.eventType.toUpperCase());
    },

    /** "Backup MWT — ke Pos SPO 13.00–14.30" */
    missedText: function (record) {
      return [String(record.missedReason || '').trim(), String(record.missedNote || '').trim()].filter(Boolean).join(' — ');
    },

    /** Short label for lists: "Pengecekan 02:00", "Kejadian · VANDALISME". */
    label: function (record) {
      if (record.kind === 'check') return 'Pengecekan ' + SA.hourText(record.hour) + ' WIB' + (record.missed ? ' (tidak dilakukan)' : '');
      if (record.kind === 'incident') return 'Kejadian · ' + SA.secCaption.incidentName(record);
      if (record.kind === 'access') {
        return (record.items ? record.direction : 'Access Control') + ' ' + (record.accessTime || '') +
          (record.convoy ? ' · ' + (record.plate || '-') + ' (' + SA.secRecords.convoyText(record) + ')' : '');
      }
      if (record.kind === 'body' && screening(record)) {
        return 'Screening ' + record.direction + ' ' + (record.bodyTime || '') + ' · ' + record.category + ' ' + people(record) + ' orang';
      }
      if (record.kind === 'body') return 'Body Check ' + (record.bodyTime || '');
      if (record.kind === 'vehicle') {
        return 'Kendaraan ' + record.direction + ' ' + (record.vehicleTime || '') + ' · ' + (record.plate || '-') +
          (record.convoy ? ' (' + SA.secRecords.convoyText(record) + ')' : '');
      }
      if (record.kind === 'event') return (record.eventType || 'Giat') + ' · ' + (lines(record.what)[0] || '-');
      if (record.kind === 'close') return 'Tutup Temuan · ' + ((record.ref || {}).label || '');
      return 'Laporan Shift ' + record.shift;
    },

    /**
     * The band's lines, minus time and place (the photo pipeline adds those).
     * `report` is the draft on screen, shaped like a record.
     */
    stampLines: function (report) {
      var first;
      var place = report.post + ' · Shift ' + report.shift;
      if (report.kind === 'check' && report.missed) {
        return [KIND_TITLE.check + ' TIDAK DILAKUKAN · Pukul ' + SA.hourText(report.hour) + ' WIB', place,
          crewLine(report), ('Kendala: ' + SA.secRecords.missedText(report)).slice(0, 96)];
      }
      if (report.kind === 'check') {
        first = KIND_TITLE.check + ' · Pukul ' + SA.hourText(report.hour) + ' WIB';
      } else if (report.kind === 'incident') {
        first = KIND_TITLE.incident + ' · ' + SA.secCaption.incidentName(report);
      } else if (report.kind === 'access') {
        first = KIND_TITLE.access + (report.items ? ' BARANG' : '') + ' · Pukul ' + (report.accessTime || '') + ' WIB';
        return [first, place, crewLine(report),
          (report.direction || '') + ': ' + (report.from || report.post) + ' → ' + (report.to || '')]
          // In a convoy: whose goods these are
          .concat((report.cars || []).length > 1 ? ['Kendaraan: ' + (trim(report.plate) || '-')] : []);
      } else if (report.kind === 'close') {
        return [KIND_TITLE.close + ' · Pukul ' + (report.closeTime || '') + ' WIB', place, crewLine(report),
          'Menutup: ' + ((report.ref || {}).label || '')];
      } else if (report.kind === 'body' && screening(report)) {
        return ['LAPORAN SCREENING PERSONIL · ' + (report.direction || '-') + ' · Pukul ' + (report.bodyTime || '') + ' WIB',
          place, crewLine(report), screeningText(report)];
      } else if (report.kind === 'vehicle') {
        // Not the mirror's result: the plate is photographed before anyone has looked underneath
        return ['ACCESS CONTROL KENDARAAN · ' + (report.direction || '-') + ' · Pukul ' + (report.vehicleTime || '') + ' WIB',
          place, crewLine(report), (report.plate || '-') + ' · ' + (report.vehicleType || '-')];
      } else if (report.kind === 'event') {
        return [SA.secRecords.eventTitle(report), place, crewLine(report), ('Kegiatan: ' + (lines(report.what)[0] || '-')).slice(0, 96)];
      } else if (report.kind === 'body') {
        first = KIND_TITLE.body + ' · Pukul ' + (report.bodyTime || '') + ' WIB';
        return [first, place, crewLine(report), 'Metal detector · ' + bodyResult(report)];
      } else {
        first = KIND_TITLE.shift + ' · ' + SA.shiftText(report.shift);
        place = report.post;
      }
      return [first, place, crewLine(report),
        report.kind === 'check' ? 'Situasi aman dan terkendali' : ''];
    },

    /** What the seal is bound to, in a fixed order. Append only. */
    sealFacts: function (report, timestamp, fix) {
      var detail = report.kind === 'check' ? SA.hourText(report.hour) + (report.missed ? ' MISSED ' + SA.secRecords.missedText(report) : '')
        : report.kind === 'incident' ? SA.secCaption.incidentName(report)
        : report.kind === 'access' ? report.accessTime + ' ' + report.direction + ' ' + report.to
        : report.kind === 'body' && screening(report) ? [report.bodyTime, report.direction, screeningText(report)].join(' ')
        : report.kind === 'body' ? report.bodyTime + ' ' + report.bodyResult
        : report.kind === 'vehicle' ? [report.vehicleTime, report.direction, report.plate, report.vehicleType].join(' ')
        : report.kind === 'event' ? (report.eventType || '') + ' ' + (lines(report.what)[0] || '')
        : report.kind === 'close' ? report.closeTime + ' ' + ((report.ref || {}).label || '') : '';
      return [
        'SEC1', timestamp, report.kind, report.post, report.shift, report.shiftDate,
        detail, (report.officers || []).join('+'), report.bko || '',
        fix ? fix.latitude.toFixed(6) : '', fix ? fix.longitude.toFixed(6) : ''
      ];
    },

    /**
     * The workbook: one sheet per kind, always all of them, in report order, each
     * headed the way Prabhu's own daily report is (see xlsx.js).
     */
    sheets: function (records) {
      var theme = SA.EXCEL_THEMES.security;
      var posts = SA.sheets.unique(records.map(function (r) { return r.post; }));
      var period = SA.sheets.period(records.map(function (r) { return r.shiftDate; }));
      var now = new Date();
      var titles = { Pengecekan: 'PENGECEKAN PER JAM', Kejadian: 'LAPORAN KEJADIAN',
        'Access Control': 'ACCESS CONTROL BARANG', 'Body Check': 'SCREENING PERSONIL', Shift: 'LAPORAN SHIFT',
        'Access Kendaraan': 'ACCESS CONTROL KENDARAAN', 'Giat MWT Visit': 'GIAT, MWT DAN VISIT',
        'Update Temuan': 'UPDATE TEMUAN' };

      var incidents = records.filter(function (r) { return r.kind === 'incident'; });
      /* Until v12 an incident had a seventh question, "Dengan apa". 5W1H dropped
         it; incidents saved before still carry the answer, so the column comes
         back whenever one of them is exported. */
      var legacy = incidents.some(function (r) { return ((r.answers || {}).denganApa || '').trim(); })
        ? [col('Dengan apa (lama)', 20, 'text', function (r) { return (r.answers || {}).denganApa || ''; })]
        : [];

      return build().map(function (sheet) {
        sheet.title = theme.title + ' — ' + titles[sheet.name];
        sheet.subtitle = 'PT Prabhu · Pos ' + (posts.join(', ') || '-');
        sheet.meta = [
          ['Periode', period],
          ['Pos', posts.join(', ') || '-'],
          ['Jumlah', sheet.rows.length + ' laporan'],
          ['Diexport', SA.sheets.exported(now)]
        ];
        sheet.note = SA.sheets.PHOTO_NOTE;
        return sheet;
      });

      function build() { return [
        sheet('Pengecekan', records.filter(function (r) { return r.kind === 'check'; }), [
          col('Tanggal', 12, 'center', function (r) {
            return SA.dateOf(SA.shiftHourDate(r.shiftDate, r.hour));
          }),
          col('Pukul', 9, 'center', function (r) { return SA.hourText(r.hour); }),
          col('Pos', 22, 'center', 'post'),
          col('Zona', 12, 'center', zoneOf),
          col('Shift', 9, 'center', 'shift'),
          col('Tanggal Shift', 13, 'center', 'shiftDate'),
          col('Petugas', 34, 'text', function (r) { return (r.officers || []).join(', '); }),
          col('BKO TNI', 18, 'text', 'bko'),
          col('Situasi', 26, 'text', function (r) { return r.missed ? 'Tidak dilakukan' : 'Aman dan terkendali'; }),
          // v65: an hour not checked, reported with its reason and a photo
          col('Dilakukan', 10, 'center', function (r) { return r.missed ? 'Tidak' : 'Ya'; }),
          col('Kendala', 36, 'text', function (r) { return r.missed ? SA.secRecords.missedText(r) : ''; }),
          col('Pelapor', 20, 'text', 'reporter'),
          col('Waktu Simpan', 19, 'center', 'timestamp')
        ], 2),

        sheet('Kejadian', incidents, [
          col('Tanggal', 12, 'center', 'date'),
          col('Waktu', 10, 'center', 'time'),
          col('Pos', 22, 'center', 'post'),
          col('Zona', 12, 'center', zoneOf),
          col('Shift', 9, 'center', 'shift'),
          col('Tanggal Shift', 13, 'center', 'shiftDate'),
          col('Kejadian', 16, 'center', 'incidentType'),
          col('Keterangan Other', 22, 'text', 'otherText')
        ].concat(S.questions.map(function (q) {
          return col(q.label, 24, 'text', function (r) { return (r.answers || {})[q.key] || ''; });
        })).concat(legacy).concat([
          col('Tindakan', 30, 'text', 'tindakan'),
          col('Status', 10, 'center', SA.findings.status),
          col('Petugas', 34, 'text', function (r) { return (r.officers || []).join(', '); }),
          col('BKO TNI', 18, 'text', 'bko'),
          col('Pelapor', 20, 'text', 'reporter')
        ]), 2),

        sheet('Access Control', records.filter(function (r) { return r.kind === 'access'; }), [
          col('Tanggal', 12, 'center', 'date'),
          col('Pukul', 9, 'center', 'accessTime'),
          col('Pos', 22, 'center', 'post'),
          col('Zona', 12, 'center', zoneOf),
          col('Shift', 9, 'center', 'shift'),
          col('Tanggal Shift', 13, 'center', 'shiftDate'),
          col('Arah', 15, 'center', 'direction'),
          col('Dari', 20, 'text', 'from'),
          col('Menuju', 20, 'text', 'to'),
          col('ACC oleh', 18, 'text', 'approvedBy'),
          col('Mirror', 16, 'center', 'mirror'),        // v65-v67 only; since v68 on Access Kendaraan
          col('Barang', 36, 'text', function (r) { return (r.items || []).map(SA.secRecords.itemText).join('\n'); }),
          col('No Manifest', 18, 'text', 'manifestNo'),
          col('Pembawa', 20, 'text', 'carrier'),
          col('Dibawa Dengan', 14, 'center', 'carriedBy'),
          col('Plat Nomor', 15, 'center', 'plate'),
          col('Konvoi', 12, 'center', SA.secRecords.convoyText),      // v77: "konvoi 2/3"
          col('Petugas', 34, 'text', function (r) { return (r.officers || []).join(', '); }),
          col('BKO TNI', 18, 'text', 'bko'),
          col('Pelapor', 20, 'text', 'reporter'),
          col('Waktu Simpan', 19, 'center', 'timestamp')
        ], 2, S.accessPhotosExcel, S.accessPhotosShort),

        sheet('Body Check', records.filter(function (r) { return r.kind === 'body'; }), [
          col('Tanggal', 12, 'center', 'date'),
          col('Pukul', 9, 'center', 'bodyTime'),
          col('Pos', 22, 'center', 'post'),
          col('Zona', 12, 'center', zoneOf),
          col('Shift', 9, 'center', 'shift'),
          col('Tanggal Shift', 13, 'center', 'shiftDate'),
          col('Arah', 10, 'center', 'direction'),       // v68: from here to Metode
          col('Kategori', 10, 'center', 'category'),
          col('Jumlah Orang', 10, 'number', function (r) { return screening(r) ? people(r) : null; }),
          col('Nama', 30, 'text', function (r) { return lines(r.names).join('\n'); }),
          col('Perusahaan', 24, 'text', 'company'),
          col('Keperluan', 28, 'text', 'purpose'),
          col('Bertemu', 20, 'text', 'visiting'),
          col('Metode', 18, 'center', function (r) { return screening(r) ? r.method : S.METHOD_DETECTOR; }),
          col('Hasil', 14, 'center', bodyResult),
          col('Temuan', 36, 'text', 'bodyFinding'),
          col('Tindak Lanjut', 30, 'text', 'followUp'),
          col('Status', 10, 'center', SA.findings.status),
          col('Petugas', 34, 'text', function (r) { return (r.officers || []).join(', '); }),
          col('BKO TNI', 18, 'text', 'bko'),
          col('Pelapor', 20, 'text', 'reporter'),
          col('Waktu Simpan', 19, 'center', 'timestamp')
        ], 2),

        sheet('Access Kendaraan', records.filter(function (r) { return r.kind === 'vehicle'; }), [
          col('Tanggal', 12, 'center', 'date'),
          col('Pukul', 9, 'center', 'vehicleTime'),
          col('Pos', 22, 'center', 'post'),
          col('Zona', 12, 'center', zoneOf),
          col('Shift', 9, 'center', 'shift'),
          col('Tanggal Shift', 13, 'center', 'shiftDate'),
          col('Arah', 10, 'center', 'direction'),
          col('Plat Nomor', 15, 'center', 'plate'),
          col('Jenis Kendaraan', 13, 'center', 'vehicleType'),
          col('Pengemudi', 22, 'text', 'driver'),
          col('Penumpang', 11, 'number', function (r) { return Number(r.passengers) || 0; }),
          col('Perusahaan', 24, 'text', 'company'),
          col('Keperluan', 28, 'text', 'purpose'),
          col('Konvoi', 12, 'center', SA.secRecords.convoyText),
          col('Mirror', 16, 'center', 'mirror'),
          col('Alasan Tanpa Mirror', 26, 'text', function (r) {
            return r.mirror === S.MIRROR_NOT_DONE ? SA.secRecords.mirrorReason(r) : '';
          }),
          col('Temuan', 36, 'text', 'vehicleFinding'),
          col('Tindak Lanjut', 30, 'text', 'followUp'),
          col('Status', 10, 'center', SA.findings.status),
          col('Petugas', 34, 'text', function (r) { return (r.officers || []).join(', '); }),
          col('BKO TNI', 18, 'text', 'bko'),
          col('Pelapor', 20, 'text', 'reporter'),
          col('Waktu Simpan', 19, 'center', 'timestamp')
        ], 2, S.vehiclePhotos, S.vehiclePhotosShort),

        sheet('Giat MWT Visit', records.filter(function (r) { return r.kind === 'event'; }), [
          col('Tanggal', 12, 'center', 'date'),
          col('Pukul', 16, 'center', function (r) { return SA.mgmtRecords.hours(r).replace(' WIB', ''); }),
          col('Pos', 22, 'center', 'post'),
          col('Zona', 12, 'center', zoneOf),
          col('Shift', 9, 'center', 'shift'),
          col('Tanggal Shift', 13, 'center', 'shiftDate'),
          col('Jenis', 11, 'center', 'eventType'),
          col('Kegiatan', 40, 'text', 'what'),
          col('Yang Hadir', 50, 'text', function (r) { return SA.mgmtRecords.whoText(r); }),
          col('Jumlah Hadir', 11, 'number', function (r) { return SA.mgmtRecords.attendees(r); }),
          col('Tujuan', 36, 'text', 'why'),
          col('Urutan Kegiatan', 60, 'text', function (r) { return SA.mgmtRecords.howLines(r).join('\n'); }),
          col('Petugas', 34, 'text', function (r) { return (r.officers || []).join(', '); }),
          col('BKO TNI', 18, 'text', 'bko'),
          col('Pelapor', 20, 'text', 'reporter'),
          col('Waktu Simpan', 19, 'center', 'timestamp')
        ], 2),

        sheet('Update Temuan', records.filter(function (r) { return r.kind === 'close'; }), [
          col('Tanggal', 12, 'center', 'date'),
          col('Pukul', 9, 'center', 'closeTime'),
          col('Pos', 22, 'center', 'post'),
          col('Zona', 12, 'center', zoneOf)
        ].concat(SA.findings.closeColumns()).concat([
          col('Petugas', 34, 'text', function (r) { return (r.officers || []).join(', '); }),
          col('Pelapor', 20, 'text', 'reporter'),
          col('Waktu Simpan', 19, 'center', 'timestamp')
        ]), 2),

        sheet('Shift', records.filter(function (r) { return r.kind === 'shift'; }), [
          col('Tanggal Shift', 13, 'center', 'shiftDate'),
          col('Pos', 22, 'center', 'post'),
          col('Zona', 12, 'center', zoneOf),
          col('Shift', 9, 'center', 'shift'),
          col('Petugas', 34, 'text', function (r) { return (r.officers || []).join(', '); }),
          col('BKO TNI', 18, 'text', 'bko'),
          col('Pengecekan Terkirim', 26, 'text', function (r) { return hours(r, 'own'); }),
          col('Dikirim Rekan', 26, 'text', function (r) { return hours(r, 'partner'); }),
          col('Pengecekan Kosong', 26, 'text', function (r) { return hours(r, 'none'); }),
          col('Tidak Dilakukan (foto)', 36, 'text', function (r) { return hours(r, 'missed'); })
        ].concat(S.incidentTypes.map(function (type) {
          return col(type, 22, 'text', function (r) {
            return (r.incidentSummary || {})[type] || 'None';
          });
        })).concat([
          col('Jam Serah Terima', 12, 'center', 'handover'),
          col('Shift Lanjut', 34, 'text', function (r) { return (r.nextOfficers || []).join(', '); }),
          col('BKO Lanjut', 18, 'text', 'nextBko'),
          col('Situasi Akhir', 34, 'text', 'finalSituation'),
          col('Pelapor', 20, 'text', 'reporter'),
          col('Waktu Simpan', 19, 'center', 'timestamp')
        ]), 3)
      ]; }
    }
  };

  /** 'own' = sent from this phone, 'partner' = marked as the partner's (with
      the name), 'none' = nobody sent it. */
  function hours(record, which) {
    return (record.checkLines || [])
      .filter(function (c) {
        return which === 'missed' ? c.missed : which === 'none' ? !c.done && !c.missed
          : which === 'partner' ? c.done && c.partner : c.done && !c.partner;
      })
      .map(function (c) {
        return SA.hourText(c.hour) + (which === 'partner' && c.by ? ' (' + c.by + ')' : '') +
          (which === 'missed' && c.reason ? ' (' + c.reason + ')' : '');
      })
      .join(', ');
  }

  var col = SA.sheets.col;

  function sheet(name, records, fixed, freeze, photoNames, shortNames) {
    return SA.sheets.build(name, records, fixed, {
      label: SA.secRecords.label, freeze: freeze,
      photoNames: photoNames, shortNames: shortNames
    });
  }
}(window.SA));
