/* Laporan Tim -- screen wiring.
 *
 * One app, three teams. Only Security Officer is built; Patrol and Walkthrough
 * show on the first screen as "segera" so the shape of the super app is visible.
 *
 * SECURITY'S DAY is a shift: the post, who is on duty, the BKO and the shift
 * are asked ONCE at the start and then stay on every report of the shift. Three
 * reports are written from it:
 *
 *   Pengecekan  every hour -- "Pukul" is the scheduled hour, not the minute
 *   Kejadian    immediately, one report per incident
 *   Shift       at handover -- sections A and B fill themselves from the two
 *               above, so nothing is typed twice
 *
 * The share, the export and the diagnostics are WT's, unchanged in behaviour:
 * photos and caption go to WhatsApp in one tap, Android saves the Excel instead
 * of sharing it (Chrome refuses .xlsx), and the version marker prints both the
 * running code and the downloaded cache.
 */

(function (SA) {

  var S = SA.SECURITY;

  var state = {
    team: '',
    sessions: {},        // per team: Security's shift, Walkthrough's day
    wtSetup: { teamNo: 0, officers: [], routeId: '', others: false, allRoutes: false },
    oSetup: { post: '', officer: '' },
    mSetup: { unit: '', officers: [], others: false },
    pSetup: { patrolId: '', officers: [], tni: '', vehicle: '', ownVehicle: false, km: '', shift: '', date: '', others: false },
    setup: { post: '', officers: [], bko: '', shift: '', date: '', others: false },
    gps: { state: 'waiting' },
    draft: null,         // the report being written
    nextOthers: false,   // "Tampilkan pos lain" on the Shift lanjut picker
    photos: [],
    processing: 0,       // photos still being stamped; saving waits for them
    saving: false,       // a report on its way into the database: no second one from the same form
    lastAddress: null,
    sessionRecords: [],
    sending: null,
    built: null,
    chosen: [],
    includeExported: false,
    olderOnly: false        // Export: only the shifts before the one running on this phone
  };

  /* Every team's current session lives in state.sessions[team]. These two
     names are shorthands for the code written for one team:
       state.session    Security's shift  { id, post, shift, shiftDate, officers, bko }
       state.wtSession  Walkthrough's day { id, teamNo, zone, routeId, date, officers } */
  Object.defineProperty(state, 'session', {
    get: function () { return state.sessions.security || null; },
    set: function (value) { state.sessions.security = value; }
  });
  Object.defineProperty(state, 'wtSession', {
    get: function () { return state.sessions.walkthrough || null; },
    set: function (value) { state.sessions.walkthrough = value; }
  });

  var addressCache = {};

  function $(id) { return document.getElementById(id); }

  var XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  var SCREENS = ['team', 'setup', 'main', 'wt-setup', 'wt-main', 'p-setup', 'p-main', 'o-setup', 'o-main', 'm-setup', 'm-main',
    'report', 'send', 'list', 'export', 'cases', 'gate'];

  function show(name) {
    SCREENS.forEach(function (screen) {
      $('screen-' + screen).classList.toggle('active', screen === name);
    });
    if (name !== 'report') dropForm();
    renderLate();
    noteAlive();
    window.scrollTo(0, 0);
  }

  var toastTimer;
  function toast(message) {
    var element = $('toast');
    element.textContent = message;
    element.classList.add('show');
    clearTimeout(toastTimer);
    // A long message (what went wrong) stays long enough to be read (v80)
    toastTimer = setTimeout(function () { element.classList.remove('show'); }, Math.max(2600, String(message).length * 70));
  }

  function describe(error) {
    if (!error) return 'unknown';
    var name = error.name || 'Error';
    return error.message ? name + ': ' + error.message : name;
  }

  function isAndroid() { return /Android/.test(navigator.userAgent); }

  /* Chrome on Android will not share an .xlsx, ever -- its allowlist is checked
     after canShare() has said yes. So the download is the real path there. */
  function fileShareLikelyBlocked() { return isAndroid(); }

  function hhmm(d) { return SA.pad2(d.getHours()) + ':' + SA.pad2(d.getMinutes()); }

  /* ── 1. Team ─────────────────────────────────────────────────────────── */

  function buildTeamChips() {
    var container = $('team-chips');
    container.innerHTML = '';
    SA.TEAMS.forEach(function (team) {
      var chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'team';
      chip.innerHTML =
        '<span class="t-icon"><svg width="22" height="22" aria-hidden="true"><use href="#' + team.icon + '"/></svg></span>' +
        '<span class="t-text"><b></b><small></small></span>' +
        (team.ready ? '<svg class="t-go" width="20" height="20" aria-hidden="true"><use href="#i-chevron"/></svg>' : '');
      chip.querySelector('b').textContent = team.label;
      if (!team.ready) {
        var soon = document.createElement('span');
        soon.className = 'soon';
        soon.textContent = 'segera';
        chip.querySelector('b').appendChild(soon);
      }
      chip.querySelector('small').textContent = team.note;
      chip.disabled = !team.ready;
      chip.setAttribute('aria-pressed', String(state.team === team.id));
      chip.addEventListener('click', function () {
        state.team = team.id;
        SA.db.setPref('team', team.id);
        buildTeamChips();
        goMain();
      });
      container.appendChild(chip);
    });
  }

  $('main-team').addEventListener('click', function () { buildTeamChips(); show('team'); });
  $('wt-main-team').addEventListener('click', function () { buildTeamChips(); show('team'); });
  $('wt-setup-back').addEventListener('click', function () { buildTeamChips(); show('team'); });

  /** The current team's home: its main screen, or its start screen if there
      is no shift/day yet. Every "back to the start" goes through here. */
  function goMain() {
    var team = currentTeam();
    var session = state.sessions[team];
    if (session && moduleOf(team).fresh(session)) moduleOf(team).home();
    else moduleOf(team).setup();
  }

  function currentTeam() { return MODULES[state.team] ? state.team : 'security'; }

  function currentSession() { return state.sessions[currentTeam()] || null; }
  $('setup-back').addEventListener('click', function () { buildTeamChips(); show('team'); });

  /* ── Name picker (used for the officers on duty and for Shift lanjut) ── */

  /**
   * Tick rows: this post's people first, the rest behind "Tampilkan pos lain".
   * The order ticked is the order printed, so a tick appends and an untick
   * removes without reshuffling the others.
   */
  /* `directory` = { noun, groups: [{ name, members }] }; Security's posts by
     default. The noun is what the list is grouped by: "pos" or "tim". */
  function renderPicker(container, post, selected, expanded, onExpand, onChange, directory) {
    container.innerHTML = '';
    var noun = directory ? directory.noun : 'pos';
    var dir = directory ? directory.groups : S.posts.map(function (p) {
      return { name: p.name, members: S.roster[p.name] || [] };
    });
    function membersOf(name) {
      var found = null;
      dir.forEach(function (g) { if (g.name === name) found = g; });
      return found ? found.members : [];
    }

    function heading(text) {
      var head = document.createElement('div');
      head.className = 'pick-head';
      head.textContent = text;
      container.appendChild(head);
    }

    function row(name) {
      var at = selected.indexOf(name);
      var button = document.createElement('button');
      button.type = 'button';
      button.className = 'pick';
      button.setAttribute('aria-pressed', String(at !== -1));
      // The circle carries the print order: 1, 2, 3 in the order ticked.
      var box = document.createElement('span');
      box.className = 'box';
      box.textContent = at === -1 ? '' : String(at + 1);
      button.appendChild(box);
      var who = document.createElement('span');
      who.className = 'who-name';
      var b = document.createElement('b');
      b.textContent = name;
      who.appendChild(b);
      button.appendChild(who);
      button.addEventListener('click', function () {
        var index = selected.indexOf(name);
        if (index === -1) selected.push(name); else selected.splice(index, 1);
        onChange();
      });
      container.appendChild(button);
    }

    if (!post) {
      heading('Pilih ' + noun + ' dulu');
      return;
    }

    heading(post);
    membersOf(post).forEach(row);

    // Names already ticked from another post stay visible even when collapsed.
    var fromElsewhere = selected.filter(function (name) {
      return membersOf(post).indexOf(name) === -1;
    });

    if (expanded) {
      dir.forEach(function (other) {
        if (other.name === post) return;
        heading(other.name);
        other.members.forEach(row);
      });
    } else if (fromElsewhere.length) {
      heading('Dari ' + noun + ' lain');
      fromElsewhere.forEach(row);
    }

    var toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'pick-more';
    toggle.textContent = (expanded ? 'Sembunyikan ' : 'Tampilkan ') + noun + ' lain';
    toggle.addEventListener('click', onExpand);
    container.appendChild(toggle);
  }

  /* ── 2. Start of shift ──────────────────────────────────────────────── */

  function buildPostChips() {
    var container = $('s-post');
    container.innerHTML = '';
    S.posts.forEach(function (post) {
      var chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'chip';
      chip.textContent = post.name;
      chip.addEventListener('click', function () {
        if (state.setup.post !== post.name) {
          state.setup.post = post.name;
          // Names picked for another post are almost certainly wrong here.
          state.setup.officers = state.setup.officers.filter(function (name) {
            return (S.roster[post.name] || []).indexOf(name) !== -1;
          });
        }
        renderSetup();
      });
      container.appendChild(chip);
    });

    var shifts = $('s-shift');
    shifts.innerHTML = '';
    S.shifts.forEach(function (shift) {
      var chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'chip';
      chip.innerHTML = '';
      var b = document.createElement('b');
      b.textContent = shift.id;
      var small = document.createElement('small');
      small.textContent = SA.hourText(shift.start) + '–' + SA.hourText(shift.end);
      chip.appendChild(b);
      chip.appendChild(small);
      chip.addEventListener('click', function () {
        state.setup.shift = shift.id;
        malamDate(state.setup);
        renderSetup();
      });
      shifts.appendChild(chip);
    });
  }

  /* MALAM runs 00:00-08:00, so its date is the morning's. A crew starting it in
     the evening and tapping MALAM kept the evening's date: the night of the 27th
     filed as MALAM 27, its km fitting only after SORE 27 (11 Patrol reports in
     October). From 20:00, MALAM takes tomorrow's date; another shift puts it back. */
  function malamDate(setup) {
    var now = new Date();
    var today = SA.dateOf(now);
    var tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    if (setup.shift === 'MALAM' && now.getHours() >= 20 && setup.date === today) {
      setup.date = SA.dateOf(tomorrow);
      setup.malamAhead = true;
    } else if (setup.shift !== 'MALAM' && setup.malamAhead) {
      setup.date = today;
      setup.malamAhead = false;
    }
  }
  function malamNote(setup) {
    return setup.malamAhead && setup.shift === 'MALAM'
      ? 'MALAM dimulai sebelum tengah malam — tanggal shift besok, ' + SA.longDate(SA.parseDate(setup.date)) + '.'
      : '';
  }

  /** Opens the start-of-shift screen, from the session or from a fresh default. */
  function openSetup(prefill) {
    var now = new Date();
    var current = SA.shiftFor(now);
    var session = state.session;

    if (prefill) {
      state.setup = prefill;
    } else if (session && !sessionOver(session, now)) {
      state.setup = {
        post: session.post, officers: session.officers.slice(), bko: session.bko || '',
        shift: session.shift, date: session.shiftDate, others: false
      };
    } else {
      // A finished shift keeps its post (the phone lives at one post) but not
      // its people or its time.
      state.setup = {
        post: session ? session.post : '', officers: [], bko: '',
        shift: current.shift, date: current.date, others: false
      };
    }
    renderSetup();
    show('setup');
  }

  function renderSetup() {
    var setup = state.setup;

    Array.prototype.forEach.call($('s-post').children, function (chip, index) {
      chip.setAttribute('aria-pressed', String(S.posts[index].name === setup.post));
    });
    Array.prototype.forEach.call($('s-shift').children, function (chip, index) {
      chip.setAttribute('aria-pressed', String(S.shifts[index].id === setup.shift));
    });

    $('s-officers-label').textContent = 'Petugas jaga (' + setup.officers.length + ' dipilih)';
    renderPicker($('s-officers'), setup.post, setup.officers, setup.others,
      function () { setup.others = !setup.others; renderSetup(); },
      renderSetup);

    if (document.activeElement !== $('s-bko')) $('s-bko').value = setup.bko;
    $('s-date').value = setup.date;
    $('s-date-note').textContent = malamNote(setup);
    $('s-date-note').classList.toggle('hidden', !malamNote(setup));

    var ready = !!(setup.post && setup.officers.length && setup.shift && setup.date);
    $('s-start').disabled = !ready;
    $('s-blocker').textContent = ready ? ''
      : !setup.post ? 'Pilih pos dulu.'
      : !setup.officers.length ? 'Centang petugas yang jaga.'
      : !setup.shift ? 'Pilih shift.'
      : 'Isi tanggal shift.';
  }

  $('s-bko').addEventListener('input', function () { state.setup.bko = this.value; });
  $('s-date').addEventListener('change', function () {
    state.setup.date = this.value;
    state.setup.malamAhead = false;
    renderSetup();
  });

  $('s-start').addEventListener('click', function () {
    if (this.disabled) return;
    var setup = state.setup;
    var old = knownSession('security', { post: setup.post, shift: setup.shift, shiftDate: setup.date });
    /* Changing who is on duty mid-shift is a correction, not a new shift: the
       hourly checks already sent still count towards this shift's report. */
    var same = !!old;

    state.session = {
      id: same ? old.id : 's' + Date.now().toString(36),
      post: setup.post,
      shift: setup.shift,
      shiftDate: setup.date,
      officers: setup.officers.slice(),
      bko: setup.bko.trim(),
      // What the partner sent from their own phone (see partnerMarks).
      partner: same && old.partner ? old.partner : { hours: {}, incidents: {} }
    };
    saveSession('security');
    SA.photo.preload(badgeOf(state.session.post));
    renderMain();
    show('main');
    afterStart();
  });

  /** A Tutup temuan that had to wait for the start screen. */
  function afterStart() {
    askPersist();
    if (!pendingClose) return;
    var ref = pendingClose;
    pendingClose = null;
    openReport('close', null, ref);
  }

  function badgeOf(postName) {
    var post = SA.postByName(postName);
    return post ? post.badge : null;
  }

  /* ── 3. The shift ───────────────────────────────────────────────────── */

  function sessionOver(session, now) {
    var window_ = SA.shiftWindow(session.shiftDate, session.shift);
    // An hour's grace: the shift report is written at handover, often late.
    return !window_ || now.getTime() > window_.end.getTime() + 60 * 60 * 1000;
  }

  /* ── Which shift a report belongs to (v67) ────────────────────────────
     A shift is its post, shift and date; a patrol's its patrol, shift and date; a WT day its team and date -- not the
     id the phone made up when Mulai was pressed. Choosing another shift and coming back used to make a NEW id, and
     every check already sent vanished from the screen and the shift report though it was still on the phone. */
  function shiftKey(team, s) {
    if (!s) return '';
    var day = s.shiftDate || s.date;
    var parts = team === 'patrol' ? [s.patrolId, s.shift, day]
      : team === 'walkthrough' ? [s.teamNo, s.date]
      : team === 'office' ? [s.post, (s.officers || [])[0], day]
      : team === 'mgmt' ? [s.unit, s.date]
      : [s.post && SA.canonicalPost(s.post), s.shift, day];
    return parts.every(Boolean) ? team + '|' + parts.join('|') : '';
  }

  function inShift(record, session, team) {
    if (!session) return false;
    if (record.sessionId === session.id) return true;
    // A Tutup temuan is filed where the finding was, which can be another post: only its id counts
    var key = shiftKey(team, session);
    return record.kind !== 'close' && !!key && (record.team || 'security') === team && shiftKey(team, record) === key;
  }

  var PAST_SESSIONS = 15;
  var pastSessions = {};      // per team: { shiftKey: session }, the newest last

  /** The session this phone already has for a shift: the running one, or one it was on before. */
  function knownSession(team, wanted) {
    var key = shiftKey(team, wanted);
    var now = state.sessions[team];
    return now && shiftKey(team, now) === key ? now : (pastSessions[team] || {})[key] || null;
  }

  function rememberSession(team) {
    var past = pastSessions[team] = pastSessions[team] || {};
    var key = shiftKey(team, state.sessions[team]);
    if (!key) return;
    delete past[key];
    past[key] = state.sessions[team];
    Object.keys(past).slice(0, -PAST_SESSIONS).forEach(function (k) { delete past[k]; });
  }

  function saveSession(team) {
    rememberSession(team);
    return Promise.all([SA.db.setPref(MODULES[team].prefKey, state.sessions[team]),
      SA.db.setPref('pastSessions:' + team, pastSessions[team])]).catch(function (error) {
      toast('Data shift gagal disimpan: ' + describe(error));
    });
  }

  /* Only this shift's reports, through the indexes -- this runs every
     minute on the main screen and on every report opened or saved. */
  function loadSessionRecords() {
    var session = currentSession();
    if (!session) { state.sessionRecords = []; return Promise.resolve([]); }
    var team = currentTeam();
    var day = SA.parseDate(session.shiftDate || session.date);
    function near(n) { return SA.dateOf(new Date(day.getFullYear(), day.getMonth(), day.getDate() + n)); }
    return SA.db.ofShift(session.id, near(-1), near(2)).then(function (records) {
      state.sessionRecords = records.filter(function (r) {
        return (r.team || 'security') === team && inShift(r, session, team);
      });
      return state.sessionRecords;
    });
  }

  /** The checks THIS phone sent, by hour (the record, so its reporter is known). */
  function hoursDone() {
    var done = {};
    state.sessionRecords.forEach(function (r) {
      if (r.kind === 'check') done[r.hour] = r;
    });
    return done;
  }

  /*
   * Two guards a shift, each on their own phone, often take turns: one phone
   * cannot see what the other sent. So a guard marks what the partner sent --
   * an hour (on the timeline's check form, or in section A at handover) or an
   * incident type (section B). The marks live on the shift session:
   *   session.partner = { hours: { 2: 'ALAM ILAHI' }, incidents: { Theft: '…' } }
   * The partner is anyone on the shift but the first name (this phone's owner,
   * the reporter). A check this phone sent always wins over a mark.
   */
  function partnerMarks() {
    var session = state.session;
    if (!session.partner) session.partner = { hours: {}, incidents: {} };
    return session.partner;
  }

  function partnersOf(session) { return (session.officers || []).slice(1); }

  function setPartnerMark(group, key, name) {
    var marks = partnerMarks()[group];
    if (name) marks[key] = name; else delete marks[key];
    saveSession('security');
  }

  /** Tapping a mark steps through the partners and back to none. */
  function nextPartner(current) {
    var list = partnersOf(state.session);
    var i = list.indexOf(current);
    return i + 1 < list.length ? list[i + 1] : null;
  }

  /** Every hour that is covered: sent by this phone, or marked as the partner's. */
  function hoursCovered() {
    var covered = {};
    var own = hoursDone();
    var marks = partnerMarks().hours;
    Object.keys(marks).forEach(function (h) { covered[h] = true; });
    Object.keys(own).forEach(function (h) { covered[h] = true; });
    return covered;
  }

  /** `tick` is the once-a-minute refresh: it redraws the timeline only, and
      leaves the whole-phone counters to the moments a person opens the screen. */
  function renderMain(tick) {
    var session = state.session;
    if (!session) return;
    var now = new Date();

    var badge = badgeOf(session.post);
    if (badge && $('main-badge').getAttribute('src') !== badge) $('main-badge').src = badge;
    $('main-badge').alt = 'Lokasi ' + session.post;

    var shift = SA.shiftById(session.shift);
    var line = $('main-session');
    line.textContent = session.post;
    var when = document.createElement('small');
    when.className = 'when';
    when.textContent = session.shift + ' · ' + SA.hourText(shift.start) + '–' +
      SA.hourText(shift.end) + ' WIB · ' + SA.longDate(SA.parseDate(session.shiftDate));
    var who = document.createElement('small');
    who.textContent = session.officers.join(', ') +
      ' · BKO TNI: ' + (session.bko || '-');
    line.appendChild(when);
    line.appendChild(who);

    var over = sessionOver(session, now);
    $('main-over').textContent = over
      ? 'Shift ini sudah selesai. Kirim Laporan Shift bila belum, lalu tekan Ubah untuk memulai shift baru.'
      : '';
    $('main-over').classList.toggle('hidden', !over);

    loadSessionRecords().then(function () {
      renderDue(now);
      if (!tick) return SA.db.all().then(renderCount);
    });
  }

  /**
   * The shift timeline: one cell per reporting hour.
   *
   *   done     a check was sent for that hour            (leaf, tick)
   *   missed   the hour has passed and nothing was sent  (amber, "!")
   *   now      the hour we are in                        (sky ring)
   *   future   not yet due                               (dashed)
   *
   * Each state carries a mark as well as a colour, so it reads without colour.
   */
  function renderDue(now) {
    var session = state.session;
    var own = hoursDone();
    var marks = partnerMarks().hours;
    var done = hoursCovered();
    var hours = SA.checkHours(session.shift);
    var end = SA.shiftById(session.shift).end;
    var window_ = SA.shiftWindow(session.shiftDate, session.shift);
    var current = defaultHour(session, now);
    var handedOver = state.sessionRecords.some(function (r) { return r.kind === 'shift'; });
    var HOUR = 60 * 60 * 1000;
    var list = $('timeline');
    list.innerHTML = '';

    var missing = [];
    function cell(h, isHandover) {
      var at = SA.shiftHourDate(session.shiftDate, h).getTime();
      var inHour = now.getTime() >= at && now.getTime() < at + HOUR;
      var past = at <= now.getTime();
      var sent = isHandover ? handedOver : done[h];
      var byPartner = !isHandover && !own[h] && marks[h];
      var status = sent ? 'done' : past && !inHour ? 'missed' : inHour ? 'now' : 'future';
      if (status === 'missed') missing.push(isHandover ? 'serah terima ' + SA.hourText(h) : SA.hourText(h));

      var item = document.createElement('li');
      if (isHandover) item.className = 'handover';
      var button = document.createElement('button');
      button.type = 'button';
      button.className = status + (inHour && sent ? ' now' : '') + (byPartner ? ' partner' : '');
      var icon = status === 'done' ? 'i-check' : status === 'missed' ? 'i-bang'
        : isHandover ? 'i-clipboard' : 'i-dot';
      button.innerHTML = '<span>' + SA.pad2(h % 24) + '</span>' +
        '<svg class="mark" aria-hidden="true"><use href="#' + icon + '"/></svg>';
      button.setAttribute('aria-label', (isHandover ? 'Serah terima ' : 'Pukul ') + SA.hourText(h) + ': ' +
        (byPartner ? 'dikirim ' + byPartner + ' (rekan)'
          : status === 'done' ? 'sudah dikirim' : status === 'missed' ? 'belum dikirim'
          : status === 'now' ? 'jam sekarang' : 'belum waktunya'));
      button.addEventListener('click', function () {
        // A sent cell opens the report that was sent (to read or re-send it);
        // making a second one would send a duplicate to the group. A cell marked
        // as the partner's opens its check form, where the mark can be undone.
        var already = latestRecord(isHandover ? 'shift' : 'check', isHandover ? null : h);
        if (already) { openSend(already); return; }
        if (isHandover) openReport('shift'); else openReport('check', h);
      });
      item.appendChild(button);
      list.appendChild(item);
    }
    hours.forEach(function (h) { cell(h, false); });
    cell(end, true);

    var sentCount = hours.filter(function (h) { return done[h]; }).length + (handedOver ? 1 : 0);
    $('tl-count').textContent = sentCount + ' / ' + (hours.length + 1) + ' terkirim';
    $('go-check-sub').textContent = 'Pukul ' + SA.hourText(current) + ' WIB' +
      (own[current] ? ' · sudah dikirim' : marks[current] ? ' · dikirim rekan' : '');

    var first = SA.shiftHourDate(session.shiftDate, hours[0]).getTime();
    var due = $('main-due');
    due.textContent = now.getTime() < window_.start.getTime()
      ? 'Shift belum mulai — pengecekan pertama pukul ' + SA.hourText(hours[0]) + ' WIB.'
      : now.getTime() < first
      ? 'Serah terima sudah dilaporkan shift sebelumnya. Pengecekan pertama pukul ' +
        SA.hourText(hours[0]) + ' WIB.'
      : '';
    if (missing.length) {
      var warn = document.createElement('b');
      warn.textContent = 'Belum dikirim: ' + missing.join(', ') + '. ';
      due.appendChild(warn);
      due.appendChild(document.createTextNode('Ketuk jamnya untuk mengirim.'));
    }
  }

  /** The newest report of a kind in this shift (for a check: of that hour). */
  function latestRecord(kind, hour) {
    var found = null;
    state.sessionRecords.forEach(function (r) {
      if (r.kind === kind && (hour == null || r.hour === hour)) found = r;
    });
    return found;
  }

  /** The footer counters and the export button of a team's main screen. */
  /** Mulai Shift goes into no sheet -- its photo travels with Akhir Shift (v41).
      It is still marked exported with the rest, so clearing removes it too. */
  function inExcel(r) { return r.kind !== 'pstart'; }

  function renderCount(records, team, countId, exportId) {
    team = team || 'security';
    countId = countId || 'today-count';
    exportId = exportId || 'go-export';
    var mine = records.filter(function (r) { return (r.team || 'security') === team; });
    var today = SA.dateOf(new Date());
    var todayCount = mine.filter(function (r) { return r.date === today; }).length;
    var unsent = mine.filter(function (r) { return !r.sentAt; }).length;
    var unexported = mine.filter(function (r) { return !r.exportedAt && inExcel(r); }).length;

    $(countId).textContent =
      (todayCount ? todayCount + ' laporan hari ini' : 'Belum ada laporan hari ini') +
      (unsent ? ' · ' + unsent + ' belum dikirim' : '');
    $(exportId).disabled = !mine.some(inExcel);
    $(exportId).textContent = unexported ? 'Export ke Excel (' + unexported + ')' : 'Export ke Excel';
  }

  $('main-edit').addEventListener('click', function () { openSetup(); });
  $('go-check').addEventListener('click', function () { openReport('check'); });
  $('go-shift').addEventListener('click', function () {
    var sent = latestRecord('shift', null);
    if (sent && !confirm('Laporan shift sudah dikirim pukul ' + String(sent.time).slice(0, 5) +
        '. Buat laporan shift lagi?')) return;
    openReport('shift');
  });
  $('go-gate').addEventListener('click', openGate);
  $('gate-back').addEventListener('click', function () { goMain(); });
  $('go-access').addEventListener('click', function () { openReport('access'); });
  $('go-body').addEventListener('click', function () { openReport('body'); });
  $('go-vehicle').addEventListener('click', function () { openReport('vehicle'); });
  $('go-visit').addEventListener('click', function () { openReport('event'); });

  /* ── 4. One report ──────────────────────────────────────────────────── */

  var TITLES = { check: 'Pengecekan', incident: 'Laporan Kejadian', shift: 'Laporan Shift',
    access: 'Access Control Barang', body: 'Screening Personil', vehicle: 'Access Control Kendaraan',
    social: 'Sosialisasi', wtkp: 'Laporan KP', lds: 'Laporan LDS',
    close: 'Tutup Temuan', patrol: 'Guard Tour', pend: 'Akhir Shift Patroli', office: 'Laporan Harian',
    pstart: 'Mulai Shift — KM Awal', giat: 'Laporan Giat', event: 'Laporan Kegiatan' };
  /* ── Security Perkantoran: start of day ─────────────────────────────── */

  var O = SA.OFFICE;

  function officePost(name) {
    return O.posts.filter(function (p) { return p.name === name; })[0] || null;
  }

  function openOfficeSetup() {
    var s = state.sessions.office;
    state.oSetup = s ? { post: s.post, officer: s.officers[0] } : { post: '', officer: '' };
    renderOfficeSetup();
    show('o-setup');
  }

  function renderOfficeSetup() {
    var setup = state.oSetup;
    renderChoice($('o-post'), O.posts.map(function (p) { return { value: p.name, text: p.name }; }), setup.post,
      function (value) {
        setup.post = value;
        var post = officePost(value);
        if (post && post.officers.indexOf(setup.officer) === -1) setup.officer = post.officers[0] || '';
        renderOfficeSetup();
      });
    // This post's officer first; the other office's, for a day one covers for the other.
    var post = officePost(setup.post);
    var names = (post ? post.officers : []).concat(O.posts.filter(function (p) { return p !== post; })
      .reduce(function (all, p) { return all.concat(p.officers); }, []));
    renderChoice($('o-officer'), names.map(function (n) { return { value: n, text: n }; }), setup.officer,
      function (value) { setup.officer = value; renderOfficeSetup(); });
    $('o-date').textContent = SA.longDate(new Date());
    var ready = !!(setup.post && setup.officer);
    $('o-start').disabled = !ready;
    $('o-blocker').textContent = ready ? '' : !setup.post ? 'Pilih pos dulu.' : 'Pilih petugas.';
  }

  $('o-start').addEventListener('click', function () {
    if (this.disabled) return;
    var setup = state.oSetup;
    var today = SA.dateOf(new Date());
    // Same officer, post and day: a correction -- the visitors already counted stay.
    var old = knownSession('office', { post: setup.post, officers: [setup.officer], date: today });
    var same = !!old;
    state.sessions.office = {
      id: same ? old.id : 'o' + Date.now().toString(36),
      post: setup.post,
      zone: (SA.postByName(setup.post) || {}).zone || '',
      officers: [setup.officer],
      shift: O.SHIFT,
      shiftDate: today,
      date: today,
      visits: same ? (old.visits || []) : []
    };
    saveSession('office');
    SA.photo.preload(badgeOf(setup.post));
    renderOfficeMain();
    show('o-main');
    afterStart();
  });

  $('o-setup-back').addEventListener('click', function () { buildTeamChips(); show('team'); });
  $('o-main-team').addEventListener('click', function () { buildTeamChips(); show('team'); });
  $('o-edit').addEventListener('click', openOfficeSetup);

  /* ── Security Perkantoran: the day ──────────────────────────────────── */

  function renderOfficeMain() {
    var s = state.sessions.office;
    if (!s) return;
    var badge = badgeOf(s.post);
    if (badge && $('o-badge').getAttribute('src') !== badge) $('o-badge').src = badge;
    $('o-badge').alt = 'Lokasi ' + s.post;
    var shift = SA.shiftById(s.shift);
    var line = $('o-session');
    line.textContent = s.post + ' · ' + s.zone;
    var when = document.createElement('small');
    when.className = 'when';
    when.textContent = s.shift + ' · ' + SA.hourText(shift.start) + '–' + SA.hourText(shift.end) + ' WIB · ' +
      SA.longDate(SA.parseDate(s.date));
    var who = document.createElement('small');
    who.textContent = s.officers.join(', ');
    line.appendChild(when);
    line.appendChild(who);
    renderVisitors();

    var sent = null;
    loadSessionRecords().then(function (records) {
      sent = records.filter(function (r) { return r.kind === 'office'; }).pop() || null;
      return SA.db.getPref(keptKey('office', 'office'), null);
    }).then(function (kept) {
      // What is kept is said first: a second report started after sending is
      // not hidden behind "Sudah dikirim".
      var photos = kept && kept.sessionId === s.id ? kept.photos || 0 : 0;
      var sentText = sent ? 'dikirim pukul ' + String(sent.time).slice(0, 5) : '';
      $('go-office-sub').textContent = photos ? photos + ' foto tersimpan, belum dikirim' + (sent ? ' · ' + sentText : '')
        : sent ? 'Sudah ' + sentText : 'Foto dan isian tersimpan sampai Simpan';
      return SA.db.all();
    }).then(function (all) {
      renderCount(all, 'office', 'o-today', 'o-go-export');
    });
    offerKept('office', 'office');
  }

  function renderVisitors() {
    var visits = state.sessions.office.visits || [];
    $('o-visitors').textContent = String(visits.length);
    $('o-minus').disabled = !visits.length;
    $('o-times').textContent = visits.length ? 'Jam: ' + visits.join(', ') : 'Belum ada tamu hari ini.';
  }

  /** A screen left open past midnight must not count on yesterday. */
  function officeDayOver() {
    var s = state.sessions.office;
    if (s && s.date === SA.dateOf(new Date())) return false;
    toast('Hari baru — mulai hari dulu.');
    goMain();
    return true;
  }

  /* Every tap is stored at once: the count survives closing the app. */
  $('o-plus').addEventListener('click', function () {
    if (officeDayOver()) return;
    var s = state.sessions.office;
    s.visits = (s.visits || []).concat([hhmm(new Date())]);
    saveSession('office');
    renderVisitors();
  });
  $('o-minus').addEventListener('click', function () {
    if (officeDayOver()) return;
    var s = state.sessions.office;
    if (!s.visits || !s.visits.length) return;
    if (!confirm('Hapus tamu terakhir (pukul ' + s.visits[s.visits.length - 1] + ')?')) return;
    s.visits = s.visits.slice(0, -1);
    saveSession('office');
    renderVisitors();
  });

  $('go-office').addEventListener('click', function () {
    var sent = latestRecord('office', null);
    if (sent && !confirm('Laporan hari ini sudah dikirim pukul ' + String(sent.time).slice(0, 5) +
        '. Buat lagi?')) return;
    openReport('office');
  });
  $('o-view-list').addEventListener('click', function () { openList(); });
  $('o-go-export').addEventListener('click', openExport);

  /* ── Security Perkantoran: the report, kept until Simpan ────────────── */

  function officeDraft(kind, s, now, ref) {
    var taps = (s.visits || []).length;
    return {
      kind: kind, team: 'office', date: SA.dateOf(now),
      post: s.post, zone: s.zone, shift: s.shift, shiftDate: s.shiftDate,
      officers: s.officers.slice(), reporter: s.officers[0] || '',
      // A correction is kept as a difference from the taps, so visitors
      // counted after it still reach the report.
      visitTimes: (s.visits || []).slice(), visitorsAdjust: 0, visitors: String(taps),
      situation: O.SITUATION,
      followUp: '', status: 'Open', closeTime: hhmm(now), ref: ref || null
    };
  }

  function applyOfficeKept(d, fields) {
    if (fields.situation) d.situation = fields.situation;
    d.visitorsAdjust = Number(fields.visitorsAdjust) || 0;
    d.visitors = String(Math.max(0, d.visitTimes.length + d.visitorsAdjust));
  }

  function renderOfficeFields() {
    var d = state.draft;
    function fill() {
      $('r-o-visitors').value = d.visitors;
      $('r-o-situation').value = d.situation;
      var taps = d.visitTimes.length;
      $('r-o-times').textContent = (taps ? 'Dari tombol +1 Tamu: ' + taps + ', pukul ' + d.visitTimes.join(', ')
        : 'Belum ada tamu yang dicatat dengan tombol +1 Tamu.') +
        (d.visitorsAdjust ? ' · koreksi ' + (d.visitorsAdjust > 0 ? '+' : '') + d.visitorsAdjust : '');
    }
    fill();
    restoreKept(d, function (fields) { applyOfficeKept(d, fields); fill(); });
  }

  $('r-o-visitors').addEventListener('input', function () {
    var d = state.draft;
    if (!d) return;
    this.value = this.value.replace(/\D/g, '').slice(0, 4);
    d.visitors = this.value;
    if (this.value !== '') d.visitorsAdjust = Number(this.value) - d.visitTimes.length;
    updateReport();
  });
  wireText('r-o-situation', 'situation');

  $('r-o-reset').addEventListener('click', function () {
    var d = state.draft;
    if (!d || !confirm('Hapus semua foto dan isian laporan ini? Jumlah tamu kembali ke hitungan tombol.')) return;
    releasePhotoUrls(state.photos);
    state.photos = [];
    d.situation = O.SITUATION;
    d.visitorsAdjust = 0;
    d.visitors = String(d.visitTimes.length);
    $('r-o-visitors').value = d.visitors;
    $('r-o-situation').value = d.situation;
    renderPhotoStrip();
    updateReport();
    saveKept(true);
    toast('Foto dan isian direset.');
  });

  /* ── Kept drafts: a report written over a whole shift ─────────────────
     A module that lists a kind in `keep` (the fields to keep) gets: the form
     saved on the phone as it changes, restored when the form opens again,
     Batal that keeps it, and -- once a new day or shift has started -- an
     offer to send the earlier one or throw it away. Photos are written only
     when they change; text a moment after typing stops. Per team and kind:
       kept:<team>:<kind>        { sessionId, session, fields, photos (count), touched }
       keptPhotos:<team>:<kind>  { sessionId, photos }                           */

  function keptFields(draft) {
    var module = draft && MODULES[draft.team];
    return module && module.keep ? module.keep[draft.kind] || null : null;
  }
  function keptKey(team, kind) { return 'kept:' + team + ':' + kind; }
  function keptPhotosKey(team, kind) { return 'keptPhotos:' + team + ':' + kind; }

  var keptTimer = null;
  var keptPhotoSig = '';
  function photoSigOf(photos) {
    return (photos || []).map(function (p) { return p.sealCode || p.takenAt; }).join('|');
  }

  function saveKept(now) {
    var d = state.draft;
    var fields = keptFields(d);
    if (!fields || !d.restored) return;
    var sig = photoSigOf(state.photos);
    if (sig !== keptPhotoSig) {
      keptPhotoSig = sig;
      SA.db.setPref(keptPhotosKey(d.team, d.kind), { sessionId: d.session.id,
        photos: state.photos.map(function (p) { return Object.assign({}, p, { url: null }); }) });
    }
    clearTimeout(keptTimer);
    function write() {
      var values = {};
      var touched = state.photos.length > 0;
      fields.forEach(function (f) {
        values[f] = d[f];
        if (d.keptInitial && d[f] !== d.keptInitial[f]) touched = true;
      });
      SA.db.setPref(keptKey(d.team, d.kind), { sessionId: d.session.id, session: d.session, fields: values,
        photos: state.photos.length, touched: touched });
    }
    if (now) write(); else keptTimer = setTimeout(write, 600);
  }

  /** Reads the kept form back; nothing is saved over it before that. */
  function restoreKept(d, apply) {
    d.keptInitial = {};
    keptFields(d).forEach(function (f) { d.keptInitial[f] = d[f]; });
    Promise.all([SA.db.getPref(keptKey(d.team, d.kind), null),
                 SA.db.getPref(keptPhotosKey(d.team, d.kind), null)]).then(function (got) {
      if (state.draft !== d) return;
      var kept = got[0];
      var photos = got[1] && got[1].sessionId === d.session.id ? got[1].photos || [] : [];
      if (kept && kept.sessionId === d.session.id) apply(kept.fields || {});
      // Photos taken earlier first, then any taken while this was loading.
      state.photos = photos.concat(state.photos);
      keptPhotoSig = photoSigOf(photos);
      d.restored = true;
      renderPhotoStrip();
      updateReport();
    });
  }

  function clearKept(team, kind) {
    clearTimeout(keptTimer);
    keptPhotoSig = '';
    SA.db.setPref(keptKey(team, kind), null);
    SA.db.setPref(keptPhotosKey(team, kind), null);
  }

  /* ── The form on screen, kept until Simpan (v67) ──────────────────────
     Android ends the browser when the camera or WhatsApp needs its memory, and a form that lived only on the screen
     went with it, photos included. Every form is written down as it is filled in and opened again at the next
     start -- into the second copy (backup.js), not the database: a typing pause must not be a moment it can break at. (Security Perkantoran's and Manajemen's long forms have their own way: the kept drafts above.)
       form        { uid, at, team, kind, sessionId, redo, touched, draft, fields, others }
       formPhotos  { uid, photos }                                                         */
  var FORM_KEYS = ['form', 'formPhotos'];
  var formStore = SA.backup.ready ? {
    put: SA.backup.putNote,
    get: SA.backup.getNote,
    drop: function (uid) {
      return SA.backup.getNote('form').then(function (form) {
        if (form && form.uid !== uid) return;         // another tab's by now
        return Promise.all(FORM_KEYS.map(SA.backup.dropNote));
      });
    }
  } : {
    put: function (key, value) { return SA.db.setPref(key, value); },
    get: function (key) { return SA.db.getPref(key, null); },
    drop: function (uid) { return SA.db.dropForm(uid, FORM_KEYS); }
  };
  var FORM_MAX_AGE = 10 * 60 * 60 * 1000;      // a longer gap is another shift: its hour and place are no longer true
  var FORM_EMPTY_AGE = 15 * 60 * 1000;         // nothing filled in yet: only worth reopening right after a crash
  var formTimer = null;
  var formSig = '';
  var formStart = '';      // the form as it opened, to know whether anything was filled in
  var formTextStart = '';  // the same, only what a person fills in (mayLeave)
  var formUid = '';        // the form this tab has written down, '' when none

  /** Every named part of the form on screen: what is typed in it and whether it is shown. */
  function formFields() {
    var parts = {};
    [FORMS[state.draft.kind][0], 'r-finding'].forEach(function (id) {
      Array.prototype.forEach.call($(id).querySelectorAll('[id]'), function (e) {
        parts[e.id] = { hidden: e.classList.contains('hidden') };
        if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.tagName)) parts[e.id].value = e.value;
      });
    });
    return parts;
  }

  function saveForm(now) {
    var d = state.draft;
    if (!d || !d.uid || state.saving || keptFields(d) || !$('screen-report').classList.contains('active')) return;
    formUid = d.uid;
    var sig = photoSigOf(state.photos);
    if (sig !== formSig) {
      formSig = sig;
      formStore.put('formPhotos', { uid: d.uid, photos: state.photos.map(function (p) {
        return Object.assign({}, p, { url: null });
      }) }).catch(function () { formSig = ''; });     // storage full: tried again at the next change
    }
    clearTimeout(formTimer);
    function write() {
      if (state.draft !== d || state.saving) return;
      var taken = state.photos.some(function (p) { return p.source !== 'start'; });
      formStore.put('form', { uid: d.uid, at: Date.now(), team: d.team, kind: d.kind, sessionId: d.session.id,
        redo: redoStart, touched: taken || JSON.stringify(d) !== formStart, draft: d, fields: formFields(),
        others: state.nextOthers }).catch(function () {});
    }
    if (now) write(); else formTimer = setTimeout(write, 400);
  }

  function dropForm() {
    if (!formUid || state.saving) return;
    var uid = formUid;
    formUid = '';
    formSig = '';
    clearTimeout(formTimer);
    formStore.drop(uid).catch(function () {});
  }

  /** At start: opens the form the app died with. False when there is none, or it is of another shift. */
  function reopenForm() {
    return Promise.all([formStore.get('form'), formStore.get('formPhotos'), SA.db.getPref('savedForms', [])]).then(function (got) {
      var form = got[0];
      if (!form) return false;
      // Saved already, and died before the form was cleared
      if ((got[2] || []).some(function (f) { return f.uid === form.uid; })) {
        formStore.drop(form.uid).catch(function () {});
        return false;
      }
      var session = state.sessions[form.team];
      var age = Date.now() - form.at;
      if (form.team !== state.team || !FORMS[form.kind] || !session || session.id !== form.sessionId ||
          !moduleOf(form.team).fresh(session) || age > (form.touched ? FORM_MAX_AGE : FORM_EMPTY_AGE)) {
        formStore.drop(form.uid).catch(function () {});
        if (form.touched) toast('Laporan yang belum disimpan dari shift sebelumnya dibuang.');
        return false;
      }
      form.photos = got[1] && got[1].uid === form.uid ? got[1].photos || [] : [];
      redoStart = !!form.redo;
      openReport(form.kind, null, null, null, form);
      return true;
    }).catch(function () { return false; });
  }

  /* A report kept from an earlier day or shift: send it now, or throw it away
     -- asked once per app start, never silently lost (code review, v26). */
  var keptOffered = {};
  function offerKept(team, kind) {
    var current = state.sessions[team];
    SA.db.getPref(keptKey(team, kind), null).then(function (kept) {
      if (!kept || !kept.session || (current && kept.sessionId === current.id)) return;
      if (!kept.touched || keptOffered[kept.sessionId]) return;
      keptOffered[kept.sessionId] = true;
      var when = SA.longDate(SA.parseDate(kept.session.shiftDate || kept.session.date));
      if (confirm('Laporan ' + when + ' belum dikirim (' + (kept.photos || 0) + ' foto). Kirim sekarang?')) {
        openReport(kind, null, null, kept.session);
      } else if (confirm('Buang laporan ' + when + ' yang belum dikirim itu? Foto dan isiannya dihapus.')) {
        clearKept(team, kind);
        toast('Laporan ' + when + ' dibuang.');
      }
    });
  }


  /* ── Manajemen: start of day (Billy, 2026-11-17) ─────────────────────────
     ARCO North, ARCO South or the PM. Picking a unit ticks all its people --
     the two ARCOs of an area report together ("A. Nama Arco : 1. 2."). One
     day per session, like Walkthrough: tomorrow starts at the start screen. */

  var MG = SA.MGMT;

  function openMgmtSetup() {
    var s = state.sessions.mgmt;
    state.mSetup = s ? { unit: s.unit, officers: s.officers.slice(), others: false }
      : { unit: '', officers: [], others: false };
    renderMgmtSetup();
    show('m-setup');
  }

  function renderMgmtSetup() {
    var setup = state.mSetup;
    renderChoice($('m-unit'), MG.units.map(function (u) { return { value: u.name, text: u.name }; }), setup.unit,
      function (value) {
        if (value !== setup.unit) {
          var unit = SA.mgmtRecords.unitOf(value);
          setup.officers = unit ? unit.members.slice() : [];
        }
        setup.unit = value;
        renderMgmtSetup();
      });
    $('m-officers-label').textContent = 'Nama (' + setup.officers.length + ' dipilih)';
    renderPicker($('m-officers'), setup.unit, setup.officers, setup.others,
      function () { setup.others = !setup.others; renderMgmtSetup(); }, renderMgmtSetup,
      { noun: 'unit', groups: MG.units.map(function (u) { return { name: u.name, members: u.members }; }) });
    $('m-date').textContent = SA.longDate(new Date());
    var ready = !!(setup.unit && setup.officers.length);
    $('m-start').disabled = !ready;
    $('m-blocker').textContent = ready ? '' : !setup.unit ? 'Pilih unit dulu.' : 'Centang nama.';
  }

  $('m-start').addEventListener('click', function () {
    if (this.disabled) return;
    var setup = state.mSetup;
    var today = SA.dateOf(new Date());
    var unit = SA.mgmtRecords.unitOf(setup.unit);
    // Same unit, same day: names corrected -- the reports kept so far stay with it.
    var old = knownSession('mgmt', { unit: setup.unit, date: today });
    var same = !!old;
    state.sessions.mgmt = {
      id: same ? old.id : 'm' + Date.now().toString(36),
      unit: setup.unit,
      zone: unit ? unit.zone : '',
      officers: setup.officers.slice(),
      date: today,
      shiftDate: today
    };
    saveSession('mgmt');
    renderMgmtMain();
    show('m-main');
    afterStart();
  });

  $('m-setup-back').addEventListener('click', function () { buildTeamChips(); show('team'); });
  $('m-main-team').addEventListener('click', function () { buildTeamChips(); show('team'); });
  $('m-edit').addEventListener('click', openMgmtSetup);

  /* ── Manajemen: the day ─────────────────────────────────────────────── */

  var MGMT_SUBS = { giat: 'Supervisi hari ini, A sampai J',
    event: 'TBM, MWT, visit, housekeeping, giat lain · 5W1H' };

  function renderMgmtMain() {
    var s = state.sessions.mgmt;
    if (!s) return;
    var line = $('m-session');
    line.textContent = s.unit + (s.zone ? ' · ' + s.zone : '');
    var when = document.createElement('small');
    when.className = 'when';
    when.textContent = SA.longDate(SA.parseDate(s.date));
    var who = document.createElement('small');
    who.textContent = s.officers.join(', ');
    line.appendChild(when);
    line.appendChild(who);

    loadSessionRecords().then(function (records) {
      return Promise.all(['giat', 'event'].map(function (kind) {
        return SA.db.getPref(keptKey('mgmt', kind), null).then(function (kept) {
          var sent = records.filter(function (r) { return r.kind === kind; }).length;
          var parts = [];
          if (kept && kept.sessionId === s.id && kept.touched) parts.push('ada isian tersimpan, belum dikirim');
          if (sent) parts.push(sent + ' dikirim hari ini');
          $('go-' + kind + '-sub').textContent = parts.length ? parts.join(' · ') : MGMT_SUBS[kind];
        });
      }));
    }).then(function () { return SA.db.all(); }).then(function (all) {
      renderCount(all, 'mgmt', 'm-today', 'm-go-export');
    });
    offerKept('mgmt', 'giat');
    offerKept('mgmt', 'event');
  }

  $('go-giat').addEventListener('click', function () {
    var sent = latestRecord('giat', null);
    if (sent && !confirm('Laporan giat hari ini sudah dikirim pukul ' + String(sent.time).slice(0, 5) +
        '. Buat lagi?')) return;
    openReport('giat');
  });
  $('go-event').addEventListener('click', function () { openReport('event'); });
  $('m-view-list').addEventListener('click', function () { openList(); });
  $('m-go-export').addEventListener('click', openExport);

  /* ── Manajemen: the two reports, kept on the phone until Simpan ──────── */

  function blankPersonil() { return { place: '', typed: false, picked: [], extra: '' }; }

  function mgmtDraft(kind, s, now, ref) {
    var d = {
      kind: kind, team: 'mgmt', date: s.date || SA.dateOf(now),
      unit: s.unit, zone: s.zone, officers: s.officers.slice(), reporter: s.officers[0] || '',
      // v60: one time ("15:21 WIB"), a range, or "s/d selesai"
      timeMode: 'one', timeStart: '', timeEnd: ''
    };
    if (kind === 'giat') {
      // v60: E grouped by post (picked from its roster), F as timed entries
      Object.assign(d, { supervisi: '', lokasi: '', personilGroups: [blankPersonil()], entries: [{ time: '', text: '' }],
        temuan: '', eventNote: '', aght: '', kendala: '' });
    } else if (kind === 'event') {
      Object.assign(d, { eventType: '', where: '', what: '', why: '', closing: MG.CLOSING, demikian: MG.DEMIKIAN.event,
        groups: [{ party: '', names: '' }], steps: [{ time: '', text: '' }] });
    } else {
      // v60: an incident on the form every team uses (the PM picks the area), or Tutup temuan
      Object.assign(d, { incidentType: '', otherText: '', answers: { bilamana: 'Pukul ' + hhmm(now) + ' WIB' },
        tindakan: '', demikian: MG.DEMIKIAN.incident, followUp: '', status: 'Open', closeTime: hhmm(now),
        ref: ref || null });
    }
    return d;
  }

  var GIAT_FIELDS = { 'r-m-start': 'timeStart', 'r-m-end': 'timeEnd', 'r-m-supervisi': 'supervisi',
    'r-m-lokasi': 'lokasi', 'r-m-temuan': 'temuan',
    'r-m-eventnote': 'eventNote', 'r-m-aght': 'aght', 'r-m-kendala': 'kendala' };
  var EVENT_FIELDS = { 'r-e-start': 'timeStart', 'r-e-end': 'timeEnd', 'r-e-where': 'where', 'r-e-what': 'what',
    'r-e-why': 'why', 'r-e-closing': 'closing', 'r-e-demikian': 'demikian' };

  function fillFields(map) {
    var d = state.draft;
    Object.keys(map).forEach(function (id) { $(id).value = d[map[id]] || ''; });
  }

  function fillGiat() { fillFields(GIAT_FIELDS); renderTimeMode('m'); renderPersonil(); renderEntries(); }
  function fillEvent() {
    fillFields(EVENT_FIELDS);
    renderChoice($('r-e-type'), SA.EVENT_TYPES.map(function (t) { return { value: t, text: t }; }), state.draft.eventType,
      function (value) { state.draft.eventType = value; updateReport(); });
    renderTimeMode('e');
    renderGroups();
    renderSteps();
  }

  /* The same form for a Security post (v68): plain words, the post already known, no kept draft. */
  var EVENT_WORDS = {
    mgmt: { when: 'When — pukul', what: 'What', who: 'Who — per pihak, nama satu per baris', why: 'Why', how: 'How — urutan kejadian' },
    security: { when: 'Pukul', what: 'Kegiatan', who: 'Yang hadir — per pihak, nama satu per baris', why: 'Tujuan (opsional)',
      how: 'Urutan kegiatan (opsional)' }
  };

  function renderGiatFields() {
    var d = state.draft;
    fillGiat();
    restoreKept(d, function (fields) {
      // A draft kept by v57-v59 has E and F as plain text: carried into the new shapes.
      if (typeof fields.personil === 'string' && !fields.personilGroups) {
        fields.personilGroups = [Object.assign(blankPersonil(), { typed: true, extra: fields.personil })];
      }
      if (typeof fields.kegiatan === 'string' && !fields.entries) fields.entries = [{ time: '', text: fields.kegiatan }];
      delete fields.personil;
      delete fields.kegiatan;
      Object.assign(d, oldTimeMode(fields));
      fillGiat();
    });
  }

  function renderEventFields() {
    var d = state.draft;
    var words = EVENT_WORDS[d.team];
    Object.keys(words).forEach(function (k) { $('r-e-' + k + '-label').textContent = words[k]; });
    $('r-e-where-field').classList.toggle('hidden', d.team !== 'mgmt');
    $('r-e-mgmt').classList.toggle('hidden', d.team !== 'mgmt');
    fillEvent();
    if (keptFields(d)) restoreKept(d, function (fields) { Object.assign(d, oldTimeMode(fields)); fillEvent(); });
  }

  /** A draft kept before v60 has no timeMode: a start with no end meant "s/d selesai" then. */
  function oldTimeMode(fields) {
    if (!fields.timeMode && fields.timeStart) fields.timeMode = fields.timeEnd ? 'range' : 'open';
    return fields;
  }

  /* Pukul: one time, a range, or "s/d selesai" (v60). `p` is the form: 'm' giat, 'e' event. */
  function renderTimeMode(p) {
    var d = state.draft;
    if (!d.timeMode) d.timeMode = d.timeEnd ? 'range' : 'one';
    var endField = $('r-' + p + '-end-field');
    renderChoice($('r-' + p + '-timemode'), MG.TIME_MODES.map(function (m) { return { value: m[0], text: m[1] }; }),
      d.timeMode, function (value) {
        state.draft.timeMode = value;
        endField.classList.toggle('hidden', value !== 'range');
        updateReport();
      });
    endField.classList.toggle('hidden', d.timeMode !== 'range');
  }

  /* Giat E: one card per post / patrol / WT team -- picked from the area's list (or typed), its
     people tapped from its roster, anyone else typed (Billy, 2026-11-23). */
  function renderPersonil() {
    var d = state.draft;
    var box = $('r-m-personil-groups');
    box.innerHTML = '';
    var places = SA.mgmtRecords.personilPlaces(d.zone);
    d.personilGroups.forEach(function (g, i) {
      var card = document.createElement('div');
      card.className = 'group-card';
      var head = document.createElement('div');
      head.className = 'group-head';
      var select = document.createElement('select');
      select.setAttribute('aria-label', 'Pos, patrol atau tim WT ' + (i + 1));
      var none = document.createElement('option');
      none.value = '';
      none.textContent = 'Pilih pos / patrol / tim WT…';
      select.appendChild(none);
      ['Pos', 'Patrol', 'WT'].forEach(function (kind) {
        var group = document.createElement('optgroup');
        group.label = kind === 'Pos' ? 'Pos Security' : kind === 'WT' ? 'Walkthrough' : 'Patrol';
        places.filter(function (p) { return p.kind === kind; }).forEach(function (p) {
          var o = document.createElement('option');
          o.value = p.name;
          o.textContent = p.name;
          group.appendChild(o);
        });
        if (group.children.length) select.appendChild(group);
      });
      var typed = document.createElement('option');
      typed.value = '__typed';
      typed.textContent = 'Lainnya — ketik sendiri';
      select.appendChild(typed);
      select.value = g.typed ? '__typed' : g.place;
      select.addEventListener('change', function () {
        var v = select.value;
        changeItem('personilGroups', i, v === '__typed' ? { typed: true, place: '', picked: [] }
          : { typed: false, place: v, picked: [] });
        renderPersonil();
      });
      head.appendChild(select);
      if (d.personilGroups.length > 1) {
        head.appendChild(removeButton('Hapus ' + (g.place || 'pos ' + (i + 1)), function () {
          removeItem('personilGroups', i, renderPersonil);
        }));
      }
      card.appendChild(head);
      if (g.typed) {
        var place = document.createElement('input');
        place.type = 'text';
        place.autocomplete = 'off';
        place.className = 'group-place';
        place.setAttribute('aria-label', 'Nama pos atau tempat ' + (i + 1));
        place.placeholder = 'mis. Batang HOOU';
        place.value = g.place;
        place.addEventListener('input', function () { changeItem('personilGroups', i, { place: place.value }); });
        card.appendChild(place);
      }
      var spot = places.filter(function (p) { return p.name === g.place; })[0];
      if (spot && spot.members.length) {
        var chips = document.createElement('div');
        chips.className = 'chips wrap roster';
        chips.setAttribute('role', 'group');
        chips.setAttribute('aria-label', 'Personil ' + g.place);
        spot.members.forEach(function (name) {
          var chip = document.createElement('button');
          chip.type = 'button';
          chip.className = 'chip';
          chip.textContent = name;
          chip.setAttribute('aria-pressed', String(g.picked.indexOf(name) !== -1));
          chip.addEventListener('click', function () {
            var now = state.draft.personilGroups[i].picked;
            var on = now.indexOf(name) === -1;
            // in roster order, whatever order they were tapped in
            var next = spot.members.filter(function (n) { return n === name ? on : now.indexOf(n) !== -1; });
            changeItem('personilGroups', i, { picked: next });
            chip.setAttribute('aria-pressed', String(on));
          });
          chips.appendChild(chip);
        });
        card.appendChild(chips);
      }
      var extra = document.createElement('textarea');
      extra.rows = 2;
      extra.setAttribute('aria-label', 'Nama lain di ' + (g.place || 'pos ' + (i + 1)) + ', satu per baris');
      extra.placeholder = spot ? 'Nama lain (tidak ada di daftar), satu per baris' : 'Satu nama per baris';
      extra.value = g.extra;
      extra.addEventListener('input', function () { changeItem('personilGroups', i, { extra: extra.value }); });
      card.appendChild(extra);
      box.appendChild(card);
    });
  }

  $('r-m-add-personil').addEventListener('click', function () {
    addItem('personilGroups', blankPersonil(), renderPersonil, 'r-m-personil-groups', 'select');
  });

  Object.keys(GIAT_FIELDS).forEach(function (id) { wireText(id, GIAT_FIELDS[id]); });
  Object.keys(EVENT_FIELDS).forEach(function (id) { wireText(id, EVENT_FIELDS[id]); });
  ['r-m-temuan', 'r-m-eventnote', 'r-m-aght', 'r-m-kendala'].forEach(function (id) { $(id).placeholder = MG.NIHIL; });
  MG.parties.forEach(function (p) {
    var option = document.createElement('option');
    option.value = p;
    $('r-e-parties').appendChild(option);
  });

  function removeButton(label, onClick) {
    var button = document.createElement('button');
    button.type = 'button';
    button.className = 'row-remove';
    button.textContent = '×';
    button.setAttribute('aria-label', label);
    button.addEventListener('click', onClick);
    return button;
  }

  /* Arrays are replaced, never changed in place: the kept draft notices a
     change by comparing with what the form opened with. */
  function changeItem(key, i, change) {
    var d = state.draft;
    d[key] = d[key].map(function (item, k) { return k === i ? Object.assign({}, item, change) : item; });
    updateReport();
  }

  function removeItem(key, i, render) {
    var d = state.draft;
    d[key] = d[key].filter(function (item, k) { return k !== i; });
    render();
    updateReport();
  }

  /* Who: one card per party -- its name (offered list or typed) and its people. */
  function renderGroups() {
    var d = state.draft;
    var box = $('r-e-groups');
    box.innerHTML = '';
    d.groups.forEach(function (g, i) {
      var card = document.createElement('div');
      card.className = 'group-card';
      var head = document.createElement('div');
      head.className = 'group-head';
      var party = document.createElement('input');
      party.type = 'text';
      party.autocomplete = 'off';
      party.setAttribute('list', 'r-e-parties');
      party.setAttribute('aria-label', 'Pihak ' + (i + 1));
      party.placeholder = 'Pihak, mis. PTG';
      party.value = g.party;
      party.addEventListener('input', function () { changeItem('groups', i, { party: party.value }); });
      head.appendChild(party);
      if (d.groups.length > 1) {
        head.appendChild(removeButton('Hapus pihak ' + (g.party || i + 1), function () {
          removeItem('groups', i, renderGroups);
        }));
      }
      var names = document.createElement('textarea');
      names.rows = 3;
      names.setAttribute('aria-label', 'Nama dari pihak ' + (i + 1) + ', satu per baris');
      names.placeholder = 'Satu nama per baris, mis.\nBpk Roby Yasin (GM)';
      names.value = g.names;
      names.addEventListener('input', function () { changeItem('groups', i, { names: names.value }); });
      card.appendChild(head);
      card.appendChild(names);
      box.appendChild(card);
    });
  }

  /* How: the timeline, each step with an optional time. */
  function renderSteps() {
    renderTimeline('steps', 'r-e-steps', 'Urutan', 'mis. Team management Pertamina Gas merapat ke lokasi', 'Lalu…', 2);
  }

  /* Giat F: what was done, hour by hour; "- " lines become points under it (v60). */
  function renderEntries() {
    renderTimeline('entries', 'r-m-entries', 'Kegiatan',
      'mis. Arco cek personil dan pos Warehouse\n- Laksanakan tugas sesuai SOP', 'Kegiatan berikutnya…', 3);
  }

  function renderTimeline(key, boxId, noun, first, next, rows) {
    var d = state.draft;
    var box = $(boxId);
    box.innerHTML = '';
    var again = function () { renderTimeline(key, boxId, noun, first, next, rows); };
    d[key].forEach(function (step, i) {
      var row = document.createElement('div');
      row.className = 'step-row';
      var time = document.createElement('input');
      time.type = 'time';
      time.setAttribute('aria-label', 'Pukul ' + noun.toLowerCase() + ' ' + (i + 1));
      time.value = step.time;
      time.addEventListener('input', function () { changeItem(key, i, { time: time.value }); });
      var text = document.createElement('textarea');
      text.rows = rows;
      text.setAttribute('aria-label', noun + ' ' + (i + 1));
      text.placeholder = i ? next : first;
      text.value = step.text;
      text.addEventListener('input', function () { changeItem(key, i, { text: text.value }); });
      row.appendChild(time);
      row.appendChild(text);
      row.appendChild(d[key].length > 1 ? removeButton('Hapus ' + noun.toLowerCase() + ' ' + (i + 1), function () {
        removeItem(key, i, again);
      }) : document.createElement('span'));
      box.appendChild(row);
    });
  }

  function addItem(key, item, render, boxId, selector) {
    var d = state.draft;
    if (!d) return;
    d[key] = d[key].concat([item]);
    render();
    updateReport();
    var fields = $(boxId).querySelectorAll(selector);
    if (fields.length) fields[fields.length - 1].focus();
  }
  $('r-e-add-group').addEventListener('click', function () {
    addItem('groups', { party: '', names: '' }, renderGroups, 'r-e-groups', 'input');
  });
  $('r-e-add-step').addEventListener('click', function () {
    // A new step starts at the last step's time: the timeline only moves forward.
    var steps = state.draft ? state.draft.steps : [];
    var last = steps.length ? steps[steps.length - 1].time : '';
    addItem('steps', { time: last, text: '' }, renderSteps, 'r-e-steps', 'textarea');
  });
  $('r-m-add-entry').addEventListener('click', function () {
    var entries = state.draft ? state.draft.entries : [];
    var last = entries.length ? entries[entries.length - 1].time : '';
    addItem('entries', { time: last, text: '' }, renderEntries, 'r-m-entries', 'textarea');
  });

  Array.prototype.forEach.call(document.querySelectorAll('.m-reset'), function (button) {
    button.addEventListener('click', function () {
      var d = state.draft;
      if (!d || !confirm('Hapus semua foto dan isian laporan ini?')) return;
      releasePhotoUrls(state.photos);
      state.photos = [];
      var blank = mgmtDraft(d.kind, d.session, new Date());
      keptFields(d).forEach(function (f) { d[f] = blank[f]; });
      if (d.kind === 'giat') fillGiat();
      else fillEvent();
      renderPhotoStrip();
      updateReport();
      saveKept(true);
      toast('Foto dan isian direset.');
    });
  });


  /* ── Walkthrough: start of day ──────────────────────────────────────── */

  var W = SA.WT;

  function wtDirectory() {
    return W.groups.map(function (g) { return { name: g.label, members: g.members }; });
  }

  /** Opens the WT start screen: yesterday's team and people are offered again,
      because a crew is usually the same; the route is picked fresh each day. */
  function openWtSetup() {
    var s = state.wtSession;
    state.wtSetup = s
      ? { teamNo: s.teamNo, officers: s.officers.slice(), routeId: s.routeId, others: false, allRoutes: false }
      : { teamNo: 0, officers: [], routeId: '', others: false, allRoutes: false };
    renderWtSetup();
    show('wt-setup');
  }

  function buildWtTeamChips() {
    var box = $('w-team');
    box.innerHTML = '';
    for (var n = 1; n <= 13; n++) {
      (function (teamNo) {
        var chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'chip';
        chip.textContent = String(teamNo);
        chip.setAttribute('aria-label', 'Tim ' + teamNo);
        chip.addEventListener('click', function () {
          var setup = state.wtSetup;
          var before = SA.wtGroupOfTeam(setup.teamNo);
          var group = SA.wtGroupOfTeam(teamNo);
          setup.teamNo = teamNo;
          // A different group: different routes (pick again, or the only one),
          // and names picked for the other group are almost certainly wrong.
          if (!before || before.id !== group.id) {
            setup.routeId = group.routes.length === 1 ? group.routes[0] : '';
            setup.officers = setup.officers.filter(function (name) {
              return group.members.indexOf(name) !== -1;
            });
          }
          renderWtSetup();
        });
        box.appendChild(chip);
      }(n));
    }
  }

  function renderWtSetup() {
    var setup = state.wtSetup;
    var group = SA.wtGroupOfTeam(setup.teamNo);

    Array.prototype.forEach.call($('w-team').children, function (chip, index) {
      chip.setAttribute('aria-pressed', String(index + 1 === setup.teamNo));
    });
    $('w-group').textContent = group ? group.label + ' · ' + group.zone : 'Pilih nomor tim dulu.';

    $('w-officers-label').textContent = 'Petugas (' + setup.officers.length + ' dipilih)';
    renderPicker($('w-officers'), group ? group.label : '', setup.officers, setup.others,
      function () { setup.others = !setup.others; renderWtSetup(); },
      renderWtSetup, { noun: 'tim', groups: wtDirectory() });

    // A saved day that is not today: the crew confirms today's team and route.
    var previous = state.wtSession;
    var newDay = !!(previous && previous.date !== SA.dateOf(new Date()));
    $('w-newday').classList.toggle('hidden', !newDay);

    // The group's routes first; any route if the crew is lent elsewhere today.
    var box = $('w-route');
    box.innerHTML = '';
    var ids = !group ? [] : setup.allRoutes ? W.routeOrder : group.routes;
    ids.forEach(function (id) {
      var chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'chip';
      chip.textContent = W.routes[id].label;
      chip.setAttribute('aria-pressed', String(id === setup.routeId));
      chip.addEventListener('click', function () { setup.routeId = id; renderWtSetup(); });
      box.appendChild(chip);
    });
    $('w-route-all').classList.toggle('hidden', !group);
    $('w-route-all').textContent = setup.allRoutes ? 'Hanya rute tim ini' : 'Tampilkan semua rute';
    $('w-date').textContent = SA.longDate(new Date());

    var ready = !!(setup.teamNo && setup.officers.length && setup.routeId);
    $('w-start').disabled = !ready;
    $('w-blocker').textContent = ready ? ''
      : !setup.teamNo ? 'Pilih nomor tim dulu.'
      : !setup.officers.length ? 'Centang petugas yang jalan hari ini.'
      : 'Pilih rute hari ini.';
  }

  $('w-route-all').addEventListener('click', function () {
    state.wtSetup.allRoutes = !state.wtSetup.allRoutes;
    renderWtSetup();
  });

  $('w-start').addEventListener('click', function () {
    if (this.disabled) return;
    var setup = state.wtSetup;
    var today = SA.dateOf(new Date());
    // Same team, same day: a correction (people or route), not a new day.
    var old = knownSession('walkthrough', { teamNo: setup.teamNo, date: today });
    var same = !!old;
    state.wtSession = {
      id: same ? old.id : 'w' + Date.now().toString(36),
      teamNo: setup.teamNo,
      zone: SA.wtGroupOfTeam(setup.teamNo).zone,
      routeId: setup.routeId,
      date: today,
      officers: setup.officers.slice()
    };
    saveSession('walkthrough');
    SA.photo.preload(SA.wtBadge(setup.teamNo));
    renderWtMain();
    show('wt-main');
    afterStart();
  });

  /* ── Walkthrough: the day ───────────────────────────────────────────── */

  function renderWtMain() {
    var s = state.wtSession;
    if (!s) return;
    var badge = SA.wtBadge(s.teamNo);
    if ($('wt-badge').getAttribute('src') !== badge) $('wt-badge').src = badge;
    $('wt-badge').alt = 'Team Walkthrough ' + s.teamNo;

    var line = $('wt-session');
    line.textContent = 'TIM ' + s.teamNo + ' · ' + s.zone;
    var when = document.createElement('small');
    when.className = 'when';
    when.textContent = (W.routes[s.routeId] || {}).label + ' · ' + SA.longDate(SA.parseDate(s.date));
    var who = document.createElement('small');
    who.textContent = s.officers.join(', ');
    line.appendChild(when);
    line.appendChild(who);

    var stale = s.date !== SA.dateOf(new Date());
    $('wt-over').textContent = stale
      ? 'Ini data tim tanggal ' + SA.longDate(SA.parseDate(s.date)) + '. Tekan Ubah untuk memulai hari ini.'
      : '';
    $('wt-over').classList.toggle('hidden', !stale);

    loadSessionRecords().then(function (records) {
      var kps = records.filter(function (r) { return r.kind === 'wtkp'; });
      var lds = records.filter(function (r) { return r.kind === 'lds'; });
      var last = kps[kps.length - 1];
      $('go-wtkp-sub').textContent = last
        ? kps.length + ' KP hari ini · terakhir KP ' + SA.kpPrint(last.kp)
        : 'Belum ada KP hari ini';
      $('go-lds-sub').textContent = lds.length ? lds.length + ' laporan LDS hari ini' : 'Saat ada tiket dari SPO';
      return SA.db.all();
    }).then(function (all) {
      renderCount(all, 'walkthrough', 'wt-count', 'wt-go-export');
    });
  }

  $('wt-edit').addEventListener('click', openWtSetup);
  $('go-wtkp').addEventListener('click', function () { openReport('wtkp'); });
  $('go-lds').addEventListener('click', function () { openReport('lds'); });

  /* ── Patrol: start of shift ─────────────────────────────────────────── */

  var P = SA.PATROL;

  function patrolDirectory() {
    return P.units.map(function (u) { return { name: u.id, members: u.members }; });
  }

  /** Opens the Patrol start screen; `prefill` is the next shift after an end
      of shift report (same patrol and vehicle, the km carried over). */
  function openPatrolSetup(prefill) {
    var s = state.sessions.patrol;
    var now = new Date();
    var current = SA.shiftFor(now);
    if (prefill) {
      state.pSetup = prefill;
    } else if (s && !sessionOver(s, now)) {
      state.pSetup = { patrolId: s.patrolId, officers: s.officers.slice(), tni: s.tni || '', vehicle: s.vehicle,
        // A started shift keeps its KM awal (p-start); a different shift chosen
        // here starts empty, never with this shift's KM awal (v41).
        ownVehicle: P.vehicles.indexOf(s.vehicle) === -1, km: patrolStarted(s) ? '' : s.kmStart || '',
        shift: s.shift, date: s.shiftDate, others: false };
    } else {
      // A finished shift keeps its patrol and vehicle, not its people or its time
      // (a car from the former list becomes the patrol's new one, v58).
      var lastCar = s ? SA.currentPlate(s.vehicle, s.patrolId, s.shiftDate) : '';
      state.pSetup = { patrolId: s ? s.patrolId : '', officers: [], tni: '', vehicle: lastCar,
        ownVehicle: !!(s && P.vehicles.indexOf(lastCar) === -1), km: '',
        shift: current.shift, date: current.date, others: false };
    }
    renderPatrolSetup();
    show('p-setup');
  }

  function buildPatrolChips() {
    var units = $('p-unit');
    units.innerHTML = '';
    P.units.forEach(function (u) {
      var chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'chip';
      chip.textContent = u.id;
      chip.addEventListener('click', function () {
        var setup = state.pSetup;
        if (setup.patrolId !== u.id) {
          // The patrol's own vehicle, unless the crew already picked another.
          if (!setup.vehicle || setup.vehicle === SA.patrolVehicle(setup.patrolId)) {
            setup.vehicle = SA.patrolVehicle(u.id);
            setup.ownVehicle = false;
          }
          setup.patrolId = u.id;
          // Names picked for another patrol are almost certainly wrong here.
          setup.officers = setup.officers.filter(function (name) { return u.members.indexOf(name) !== -1; });
        }
        renderPatrolSetup();
      });
      units.appendChild(chip);
    });

    var shifts = $('p-shift');
    shifts.innerHTML = '';
    S.shifts.forEach(function (shift) {
      var chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'chip';
      var b = document.createElement('b');
      b.textContent = shift.id;
      var small = document.createElement('small');
      small.textContent = SA.hourText(shift.start) + '–' + SA.hourText(shift.end);
      chip.appendChild(b);
      chip.appendChild(small);
      chip.addEventListener('click', function () {
        state.pSetup.shift = shift.id;
        malamDate(state.pSetup);
        renderPatrolSetup();
      });
      shifts.appendChild(chip);
    });
  }

  function renderPatrolSetup() {
    var setup = state.pSetup;
    var u = SA.patrolUnit(setup.patrolId);
    Array.prototype.forEach.call($('p-unit').children, function (chip, i) {
      chip.setAttribute('aria-pressed', String(P.units[i].id === setup.patrolId));
    });
    $('p-unit-note').textContent = u ? u.segments + ' · ' + u.area + ' (' + u.sheetZone + ' di Database Personil)'
      : 'Pilih patrol dulu.';

    $('p-officers-label').textContent = 'Personil patroli (' + setup.officers.length + ' dipilih)';
    renderPicker($('p-officers'), setup.patrolId, setup.officers, setup.others,
      function () { setup.others = !setup.others; renderPatrolSetup(); },
      renderPatrolSetup, { noun: 'patrol', groups: patrolDirectory() });

    if (document.activeElement !== $('p-tni')) $('p-tni').value = setup.tni;
    renderChoice($('p-vehicle'), P.vehicles.map(function (v, i) { return { value: v, text: 'Patrol ' + (i + 1) + ' · ' + v }; })
      .concat([{ value: '__own', text: 'Ketik sendiri' }]),
      setup.ownVehicle ? '__own' : setup.vehicle, function (value) {
        var wasOwn = setup.ownVehicle;
        setup.ownVehicle = value === '__own';
        if (setup.ownVehicle && !wasOwn) $('p-vehicle-own').value = '';
        setup.vehicle = setup.ownVehicle ? $('p-vehicle-own').value.trim() : value;
        renderPatrolSetup();
      });
    $('p-vehicle-own-field').classList.toggle('hidden', !setup.ownVehicle);
    if (setup.ownVehicle && document.activeElement !== $('p-vehicle-own')) $('p-vehicle-own').value = setup.vehicle;
    if (!setup.ownVehicle) $('p-vehicle-own').value = '';
    if (document.activeElement !== $('p-km')) $('p-km').value = setup.km;

    Array.prototype.forEach.call($('p-shift').children, function (chip, i) {
      chip.setAttribute('aria-pressed', String(S.shifts[i].id === setup.shift));
    });
    $('p-date').value = setup.date;
    $('p-date-note').textContent = malamNote(setup);
    $('p-date-note').classList.toggle('hidden', !malamNote(setup));

    var ready = !!(setup.patrolId && setup.officers.length && String(setup.vehicle).trim() && setup.shift && setup.date);
    $('p-start').disabled = !ready;
    $('p-blocker').textContent = ready ? ''
      : !setup.patrolId ? 'Pilih patrol dulu.'
      : !setup.officers.length ? 'Centang personil patroli.'
      : !String(setup.vehicle).trim() ? 'Pilih atau ketik kendaraan.'
      : !setup.shift ? 'Pilih shift.'
      : 'Isi tanggal shift.';
  }

  $('p-tni').addEventListener('input', function () { state.pSetup.tni = this.value; });
  $('p-vehicle-own').addEventListener('input', function () {
    state.pSetup.vehicle = this.value.trim();
    renderPatrolSetup();
  });
  $('p-km').addEventListener('input', function () {
    this.value = this.value.replace(/\D/g, '').slice(0, 7);
    state.pSetup.km = this.value;
  });
  $('p-date').addEventListener('change', function () {
    state.pSetup.date = this.value;
    state.pSetup.malamAhead = false;
    renderPatrolSetup();
  });
  $('p-setup-back').addEventListener('click', function () { buildTeamChips(); show('team'); });
  $('p-main-team').addEventListener('click', function () { buildTeamChips(); show('team'); });

  $('p-start').addEventListener('click', function () {
    if (this.disabled) return;
    var setup = state.pSetup;
    var u = SA.patrolUnit(setup.patrolId);
    // Same patrol, shift and date: a correction, not a new shift.
    var old = knownSession('patrol', { patrolId: setup.patrolId, shift: setup.shift, shiftDate: setup.date });
    var same = !!old;
    // A new shift begins with its KM awal and speedometer photo (v41, Billy
    // 2026-10-20); a correction of a started shift does not ask again.
    var started = same && old.started !== false;
    state.sessions.patrol = {
      id: same ? old.id : 'p' + Date.now().toString(36),
      patrolId: setup.patrolId,
      zone: u.area,
      segments: u.segments,
      officers: setup.officers.slice(),
      tni: setup.tni.trim(),
      vehicle: String(setup.vehicle).trim(),
      kmStart: started ? old.kmStart : setup.km,
      shift: setup.shift,
      shiftDate: setup.date,
      started: started,
      fieldInterview: same && old.fieldInterview ? old.fieldInterview : P.FIELD_INTERVIEW
    };
    saveSession('patrol');
    SA.photo.preload(SA.patrolBadge(setup.patrolId));
    renderPatrolMain();
    show('p-main');
    if (!started) { openReport('pstart'); return; }
    afterStart();
  });

  /** A shift saved before v41 has no `started`: it counts as started. */
  function patrolStarted(s) { return !s || s.started !== false; }

  $('go-pstart').addEventListener('click', function () { openReport('pstart'); });

  /* ── Patrol: the shift ──────────────────────────────────────────────── */

  /** `light`: the minute tick -- skips counting every record for Export. */
  function renderPatrolMain(light) {
    var s = state.sessions.patrol;
    if (!s) return;
    var shift = SA.shiftById(s.shift);
    var badge = SA.patrolBadge(s.patrolId);
    if (badge && $('p-badge').getAttribute('src') !== badge) $('p-badge').src = badge;
    $('p-badge').alt = 'Team ' + SA.patrolRecords.teamLabel(s);
    var line = $('p-session');
    line.textContent = s.patrolId + ' · ' + s.segments + ' · ' + s.zone;
    var when = document.createElement('small');
    when.className = 'when';
    when.textContent = s.shift + ' · ' + SA.hourText(shift.start) + '–' + SA.hourText(shift.end) +
      ' WIB · ' + SA.longDate(SA.parseDate(s.shiftDate));
    var who = document.createElement('small');
    who.textContent = s.officers.join(', ') + ' · TNI: ' + (s.tni || '-');
    var car = document.createElement('small');
    car.textContent = s.vehicle + (s.kmStart ? ' · KM awal ' + s.kmStart : '');
    line.appendChild(when);
    line.appendChild(who);
    line.appendChild(car);

    var waiting = !patrolStarted(s);
    $('go-pstart').classList.toggle('hidden', !waiting);
    var over = sessionOver(s, new Date());
    $('p-over').textContent = over
      ? (patrolStarted(s) ? 'Shift ini sudah selesai. Laporan Akhir Shift dan Tutup temuan masih bisa dikirim; ' +
          'laporan lain membuka Mulai shift dengan shift sekarang.'
        : 'Shift ini sudah lewat dan belum dimulai. Tekan Ubah, atau buka laporan apa saja, untuk memulai shift sekarang.')
      : '';
    $('p-over').classList.toggle('hidden', !over);

    loadSessionRecords().then(function (records) {
      var tours = records.filter(function (r) { return r.kind === 'patrol'; });
      var last = tours[tours.length - 1];
      var points = SA.patrolRecords.points(s.patrolId, records, s.shiftDate);
      var left = points.filter(function (p) { return !SA.patrolRecords.done(p); });
      var twice = SA.patrolTwoPass(s.shiftDate);
      $('go-patrol-sub').textContent = (points.length
        ? (points.length - left.length) + ' dari ' + points.length + ' titik dicek' + (twice ? ' 2×' : '')
        : tours.length + ' titik') +
        (last ? ' · terakhir ' + String(last.time).slice(0, 5) : ' · belum ada shift ini');
      renderPointsLeft(points.filter(function (p) { return !SA.patrolRecords.settled(p); }), s,
        SA.patrolRecords.allowed(s.patrolId, records, s.shiftDate), points);
      var ended = records.filter(function (r) { return r.kind === 'pend'; }).length;
      var talks = records.filter(function (r) { return r.kind === 'social'; }).length;
      $('go-social-sub').textContent = talks ? talks + ' dikirim shift ini' : 'Ke warga di sekitar jalur';
      $('go-pend-sub').textContent = ended ? 'Sudah dikirim' : 'KM akhir, titik belum dicek';
      return light ? null : SA.db.all();
    }).then(function (all) {
      if (all) renderCount(all, 'patrol', 'p-count', 'p-go-export');
    });
  }

  /**
   * The checkpoints not yet checked this shift (Billy, 2026-10-05): a notice,
   * never a block. Amber in the shift's last two hours and after it.
   */
  function renderPointsLeft(left, s, open, all) {
    var box = $('p-points');
    box.innerHTML = '';
    box.classList.toggle('hidden', !left.length);
    if (!left.length) return;
    var window_ = SA.shiftWindow(s.shiftDate, s.shift);
    var late = !window_ || Date.now() > window_.end.getTime() - 2 * 60 * 60 * 1000;
    box.classList.toggle('late', late);
    var title = document.createElement('b');
    title.textContent = (SA.patrolTwoPass(s.shiftDate) ? 'Belum dicek 2× (berangkat dan kembali) shift ini ('
      : 'Belum dicek shift ini (') + left.length + ')';
    box.appendChild(title);
    if (open) {
      // v65: the order -- which point is next
      var next = document.createElement('p');
      next.className = 'next-point';
      next.textContent = 'Berikutnya (' + (open.pass === 1 ? 'berangkat' : 'kembali') + '): ' + open.names.join(' / ');
      box.appendChild(next);
    }
    // Numbered as on the patrol's route list (the order sent to the crews, 13 Dec 2026)
    var list = document.createElement('ol');
    left.forEach(function (p) {
      var item = document.createElement('li');
      if (all && all.indexOf(p) !== -1) item.value = all.indexOf(p) + 1;
      item.textContent = p.name + (SA.patrolRecords.once(p) ? ' — kembali belum (berangkat ' + p.times.join(', ') + ')' : '');
      if (p.rawan) {
        var tag = document.createElement('span');
        tag.className = 'tag-rawan';
        tag.textContent = 'Titik rawan';
        item.appendChild(tag);
      }
      list.appendChild(item);
    });
    box.appendChild(list);
  }

  $('p-edit').addEventListener('click', function () { openPatrolSetup(); });
  $('go-patrol').addEventListener('click', function () { openReport('patrol'); });
  $('go-p-lds').addEventListener('click', function () { openReport('lds'); });
  $('go-social').addEventListener('click', function () { openReport('social'); });
  $('go-pend').addEventListener('click', function () {
    var sent = latestRecord('pend', null);
    if (sent && !confirm('Laporan akhir shift sudah dikirim pukul ' + String(sent.time).slice(0, 5) +
        '. Buat lagi?')) return;
    openReport('pend');
  });

  /* ── Patrol: the forms ──────────────────────────────────────────────── */

  function patrolDraft(kind, s, now, ref) {
    return {
      kind: kind,
      team: 'patrol',
      date: SA.dateOf(now),
      patrolId: s.patrolId, zone: s.zone, segments: s.segments,
      shift: s.shift, shiftDate: s.shiftDate,
      officers: s.officers.slice(), tni: s.tni, vehicle: s.vehicle,
      reporter: s.officers[0] || '',
      // guard tour: a point on the patrol's list, or a typed area
      point: '', typing: false, area: '', facility: '', check: '',
      // v65: the point could not be checked -- skipped with a reason and a photo
      skipped: false, skipReason: '', skipNote: '',
      weather: P.weather[0], road: P.road[0], traffic: P.NIHIL, crash: P.NIHIL,
      gangguanSummary: {}, patrolResult: 'none', patrolFinding: '',
      fieldInterview: s.fieldInterview || P.FIELD_INTERVIEW,
      // end of shift
      kmStart: s.kmStart || '', kmEnd: '', points: [], reasons: {}, tours: [], findingList: [],
      nextOfficers: [], nextTni: '',
      // incident (5W1H), as Security's
      incidentType: '', otherText: '', answers: { bilamana: 'Pukul ' + hhmm(now) + ' WIB' }, tindakan: '',
      // LDS, as Walkthrough's -- any segment, the patrol's first by default
      routeId: null, ldsTime: hhmm(now), ldsSegment: SA.patrolFirstSegment(s.patrolId), ldsKp: '',
      landmark: '', radius: W.LDS_RADIUS, result: 'none', finding: '',
      // Sosialisasi (v68)
      socialTime: hhmm(now), place: '', socialSegment: SA.patrolFirstSegment(s.patrolId), socialKp: '',
      audience: [], audienceOther: '', people: '', keyPerson: '', topics: [], topicOther: '', response: '',
      // findings and closing
      followUp: '', status: 'Open', closeTime: hhmm(now), ref: ref || null
    };
  }

  /** E. Gangguan: Nihil, or where to find the incident report(s) of this shift. */
  function gangguanSummary() {
    var summary = {};
    P.gangguan.forEach(function (type) {
      var list = state.sessionRecords.filter(function (r) { return r.kind === 'incident' && r.incidentType === type; });
      if (!list.length) return;
      summary[type] = 'Ada, lihat Laporan Kejadian pukul ' +
        list.map(function (r) { return String(r.time || '').slice(0, 5); }).join(' & ') + ' WIB';
    });
    return summary;
  }

  /** The areas typed on this phone before, offered while the list is missing. */
  var patrolAreas = [];

  /**
   * The patrol's checkpoints, each with when it was checked this shift; the
   * last row types a point the list does not have. Nothing is picked for the
   * crew: the point is on the photo and in the report.
   */
  function renderPatrolPoints() {
    var d = state.draft;
    var points = SA.patrolRecords.points(d.patrolId, state.sessionRecords, d.shiftDate);
    var left = points.filter(function (p) { return !SA.patrolRecords.done(p); }).length;
    var twice = SA.patrolTwoPass(d.shiftDate);
    $('r-p-points-label').textContent = points.length
      ? 'Titik — ' + (points.length - left) + ' dari ' + points.length + ' sudah dicek' +
        (twice ? ' 2× (berangkat dan kembali)' : '') + ' shift ini'
      : 'Titik';
    // Which check this report is (v56): the first at a point is Berangkat, the second Kembali.
    var pass = SA.patrolRecords.passFor(d, state.sessionRecords);
    $('r-p-pass').textContent = pass ? 'Laporan ini: pengecekan ke-' + pass.n + ' · ' + pass.name +
      (pass.n === 1 ? ' — titik ini dicek lagi saat kembali, dengan foto baru' : '') : '';
    $('r-p-pass').classList.toggle('hidden', !pass);
    // Checking in order (v65): only the next point (and its site) opens; a point that cannot be
    // checked is skipped with a reason and a photo, which opens the one after it.
    var open = SA.patrolRecords.allowed(d.patrolId, state.sessionRecords, d.shiftDate);
    if (open && d.point && open.names.indexOf(d.point) === -1) { d.point = ''; d.facility = ''; d.skipped = false; }
    $('r-p-lock').textContent = open ? 'Urutan titik: ' + (open.pass === 1 ? 'berangkat' : 'kembali') +
      ' — berikutnya ' + open.names.join(' / ') + '. Titik lain terbuka setelah ini dicek atau dilewati.' : '';
    $('r-p-lock').classList.toggle('hidden', !open);
    var box = $('r-p-points');
    box.innerHTML = '';
    var typing = d.point === '' && d.typing;
    points.forEach(function (p, i) {
      var row = document.createElement('button');
      row.type = 'button';
      var locked = !!open && open.names.indexOf(p.name) === -1;
      row.disabled = locked;
      if (locked) row.classList.add('locked');
      else if (open && !SA.patrolRecords.settled(p)) row.classList.add('next');
      row.setAttribute('aria-pressed', String(d.point === p.name));
      var name = document.createElement('span');
      name.className = 'point-name';
      var no = document.createElement('b');
      no.className = 'point-no';
      no.textContent = (i + 1) + '.';         // the number on the route list the crews were sent
      name.appendChild(no);
      name.appendChild(document.createTextNode(p.name));
      if (p.rawan) {
        var tag = document.createElement('span');
        tag.className = 'tag-rawan';
        tag.textContent = 'Titik rawan';
        name.appendChild(tag);
      }
      var when = document.createElement('small');
      when.className = SA.patrolRecords.done(p) ? 'done' : '';
      var skips = (p.skips || []).map(function (k) { return '✕ ' + k.time + ' dilewati'; });
      when.textContent = (p.time ? p.times.map(function (t) { return '✓ ' + t; }).join(' · ') +
        (SA.patrolRecords.once(p) ? ' · kembali belum' : '') +
        (p.facility === 'Tidak Aktif' ? ' · Tidak Aktif' : '') : skips.length ? '' : 'belum') +
        (skips.length ? (p.time ? ' · ' : '') + skips.join(' · ') : '') +
        (locked ? ' · terkunci' : open && !SA.patrolRecords.settled(p) ? ' · berikutnya' : '');
      row.appendChild(name);
      row.appendChild(when);
      row.addEventListener('click', function () { pickPatrolPoint(p.name); });
      box.appendChild(row);
    });
    var other = document.createElement('button');
    other.type = 'button';
    other.setAttribute('aria-pressed', String(typing || !points.length));
    var label = document.createElement('span');
    label.className = 'other';
    label.textContent = 'Lainnya — ketik sendiri';
    other.appendChild(label);
    other.addEventListener('click', function () { pickPatrolPoint(null); });
    box.appendChild(other);
    $('r-p-area-field').classList.toggle('hidden', !(typing || !points.length));
    // Checked, or skipped: only a listed point can be skipped
    var canSkip = d.point !== '' && SA.rulesOn(d);
    $('r-p-mode-field').classList.toggle('hidden', !canSkip);
    if (!canSkip) d.skipped = false;
    renderChoice($('r-p-mode'), [{ value: false, text: 'Dicek' }, { value: true, text: 'Tidak bisa dicek — lewati', warn: true }],
      d.skipped, function (value) { state.draft.skipped = value; renderPatrolSkip(); updateReport(); });
    renderPatrolSkip();
    $('r-p-facility-field').classList.toggle('hidden', d.point === '');
    // Nothing picked for the crew: Aktif or Tidak Aktif is a tap at each point.
    renderChoice($('r-p-facility'), P.FACILITY_STATES.map(function (v) { return { value: v, text: v }; }),
      d.facility, function (value) { state.draft.facility = value; updateReport(); });
  }

  /** Skipped (v65): its reason and note instead of the check, the facility and the rest. */
  function renderPatrolSkip() {
    var d = state.draft;
    $('r-p-skip-box').classList.toggle('hidden', !d.skipped);
    $('r-p-checked').classList.toggle('hidden', d.skipped);
    $('r-p-rest').classList.toggle('hidden', d.skipped);
    renderChoice($('r-p-skip-reason'), P.SKIP_REASONS.map(function (r) { return { value: r, text: r }; }),
      d.skipReason, function (value) { state.draft.skipReason = value; updateReport(); });
  }

  /** A point from the list (its name is the area), or null to type one. */
  function pickPatrolPoint(name) {
    var d = state.draft;
    if ((name || '') !== d.point) { d.facility = ''; d.skipped = false; }   // another point: look again
    d.point = name || '';
    d.typing = !name;
    d.area = name || String($('r-p-area').value).trim();
    renderPatrolPoints();
    if (!name) $('r-p-area').focus();
    updateReport();
  }

  function renderPatrolFields() {
    var d = state.draft;
    d.gangguanSummary = gangguanSummary();
    $('r-p-area').value = '';
    $('r-p-check').value = '';
    $('r-p-skip-note').value = '';
    $('r-p-traffic').value = d.traffic;
    $('r-p-crash').value = d.crash;
    $('r-p-finding').value = '';
    $('r-p-interview').value = d.fieldInterview;
    $('r-p-areas').innerHTML = '';
    var listed = SA.patrolPoints(d.patrolId, d.shiftDate).map(function (p) { return p.name.toLowerCase(); });
    SA.sheets.unique(patrolAreas).filter(function (area) {
      return listed.indexOf(String(area).toLowerCase()) === -1;
    }).forEach(function (area) {
      var option = document.createElement('option');
      option.value = area;
      $('r-p-areas').appendChild(option);
    });
    renderPatrolPoints();
    renderChoice($('r-p-weather'), P.weather.map(function (w) { return { value: w, text: w }; }), d.weather,
      function (value) { state.draft.weather = value; updateReport(); });
    renderChoice($('r-p-road'), P.road.map(function (w) { return { value: w, text: w }; }), d.road,
      function (value) { state.draft.road = value; updateReport(); });
    $('r-p-gangguan').textContent = P.gangguan.map(function (type) {
      return type + ': ' + (d.gangguanSummary[type] || P.NIHIL);
    }).join(' · ') + '. Ada gangguan? Kirim lewat Laporan kejadian — terhitung di sini.';
    renderChoice($('r-p-result'), [
      { value: 'none', text: 'Nihil' },
      { value: 'found', text: 'Ada temuan' }
    ], d.patrolResult, function (value) {
      state.draft.patrolResult = value;
      $('r-p-finding-field').classList.toggle('hidden', value !== 'found');
      updateReport();
    });
    $('r-p-finding-field').classList.add('hidden');
  }

  // Only shown under "Lainnya". A name that is on the list becomes that point
  // (so its condition is asked), instead of a typed area that happens to match.
  wireText('r-p-area', 'area', function (value) {
    var key = String(value).trim().toLowerCase();
    var match = SA.patrolPoints(state.draft.patrolId, state.draft.shiftDate).filter(function (p) {
      return p.name.toLowerCase() === key;
    })[0];
    if (!match) return;
    $('r-p-area').value = '';
    pickPatrolPoint(match.name);
  });
  wireText('r-p-check', 'check');
  wireText('r-p-skip-note', 'skipNote');
  wireText('r-missed-note', 'missedNote');
  wireText('r-wt-skip-note', 'skipNote');
  wireText('r-p-traffic', 'traffic');
  wireText('r-p-crash', 'crash');
  wireText('r-p-finding', 'patrolFinding');
  wireText('r-p-interview', 'fieldInterview');

  /** What the crew typed is offered next time: the area, the field interview. */
  function rememberPatrol(record) {
    if (record.area && !record.point && patrolAreas.indexOf(record.area) === -1) {
      patrolAreas = patrolAreas.concat([record.area]).slice(-60);
      SA.db.setPref('patrolAreas', patrolAreas);
    }
    var s = state.sessions.patrol;
    if (s && record.fieldInterview && s.fieldInterview !== record.fieldInterview) {
      s.fieldInterview = record.fieldInterview;
      saveSession('patrol');
    }
  }

  /** End of shift: this shift's checkpoints and findings, frozen at saving. */
  function patrolShiftSummary(d) {
    d.tours = state.sessionRecords.filter(function (r) { return r.kind === 'patrol'; }).map(function (r) {
      return { time: String(r.time || '').slice(0, 5), area: r.area || '', check: r.check || '',
        facility: r.facility || '', pass: r.pass || '' };
    });
    d.points = SA.patrolRecords.points(d.patrolId, state.sessionRecords, d.shiftDate);
    d.findingList = state.sessionRecords.filter(function (r) { return SA.findings.is(r); }).map(function (r) {
      return { time: String(r.time || '').slice(0, 5), label: SA.patrolRecords.label(r), status: SA.findings.status(r) };
    });
  }

  /** The incoming crew: this patrol's people first, the rest behind "patrol lain". */
  function renderPendNext() {
    var d = state.draft;
    $('r-pend-next-label').textContent = 'Shift lanjut (masuk) — ' + d.nextOfficers.length + ' dipilih';
    renderPicker($('r-pend-next'), d.patrolId, d.nextOfficers, state.nextOthers,
      function () { state.nextOthers = !state.nextOthers; renderPendNext(); },
      function () { renderPendNext(); updateReport(); },
      { noun: 'patrol', groups: patrolDirectory() });
  }

  $('r-pend-next-tni').addEventListener('input', function () {
    if (!state.draft) return;
    state.draft.nextTni = this.value;
    updateReport();
  });

  /** The start of a shift: KM awal (from the last shift's KM akhir) and its photo. */
  function renderPstartFields() {
    $('r-pstart-km').value = state.draft.kmStart || '';
  }
  $('r-pstart-km').addEventListener('input', function () {
    if (!state.draft) return;
    this.value = this.value.replace(/\D/g, '').slice(0, 7);
    state.draft.kmStart = this.value;
    updateReport();
  });

  function renderPendFields() {
    var d = state.draft;
    patrolShiftSummary(d);
    $('r-pend-next-tni').value = '';
    renderPendNext();
    $('r-pend-km-start').value = d.kmStart;
    // From the start of the shift, with its photo: not typed again (v41). A
    // wrong one is replaced by a new start -- until an Akhir Shift is saved.
    var locked = !!String(d.kmStart).trim();
    $('r-pend-km-start').readOnly = locked;
    $('r-pend-redo-start').classList.toggle('hidden', !locked ||
      state.sessionRecords.some(function (r) { return r.kind === 'pend'; }));
    $('r-pend-km-end').value = '';
    // The checklist, from this shift's guard tours. Unchecked points are
    // named in the report; sending is never blocked by them (Billy).
    var left = d.points.filter(function (p) { return !SA.patrolRecords.done(p); });
    // A point skipped on the way (v65) already has its reason, with a photo: it starts the justification
    left.forEach(function (p) {
      if (!String(d.reasons[p.name] || '').trim() && (p.skips || []).length) {
        d.reasons[p.name] = 'Dilewati ' + p.skips.map(function (k) { return 'pukul ' + k.time + ' (' + k.reason + ')'; })
          .join(', ') + ', foto terlampir';
      }
    });
    $('r-pend-points-note').textContent = left.length
      ? left.length + ' dari ' + d.points.length + ' titik belum dicek' +
        (SA.patrolTwoPass(d.shiftDate) ? ' 2× (berangkat dan kembali)' : '') +
        ' shift ini. Tulis justifikasi tiap titik — alasannya ikut di laporan.'
      : '';
    var box = $('r-pend-points');
    box.innerHTML = '';
    if (!d.points.length) box.textContent = 'Patrol ini belum punya daftar titik.';
    d.points.forEach(function (p) {
      var row = document.createElement('div');
      var done = SA.patrolRecords.done(p), once = SA.patrolRecords.once(p);
      row.className = !done ? 'missing' : p.facility === 'Tidak Aktif' ? 'missing' : 'ok';
      row.textContent = p.name + (p.rawan ? ' (titik rawan)' : '') + ' — ' +
        (p.time ? p.times.map(function (t) { return '✓ ' + t; }).join(' · ') + (once ? ' · kembali belum dicek' : '') +
          (p.facility ? ' · ' + p.facility : '') : 'belum dicek');
      if (!done) {
        // Why it was not checked (Billy, 2026-10-20), or not checked again coming back (v56): required.
        var reason = document.createElement('input');
        reason.type = 'text';
        reason.className = 'reason';
        reason.autocomplete = 'off';
        reason.placeholder = once ? 'Justifikasi: kenapa tidak dicek saat kembali…' : 'Justifikasi: kenapa tidak dicek…';
        reason.setAttribute('aria-label', 'Justifikasi ' + p.name);
        reason.value = d.reasons[p.name] || '';
        reason.addEventListener('input', function () {
          state.draft.reasons[p.name] = this.value;
          updateReport();
        });
        row.appendChild(reason);
      }
      box.appendChild(row);
    });
    // Below it, only what the checklist does not show: points typed under
    // "Lainnya", and the findings.
    var listed = d.points.map(function (p) { return p.name.toLowerCase(); });
    var summary = $('r-pend-summary');
    summary.innerHTML = '';
    var rows = d.tours.filter(function (t) { return listed.indexOf(SA.patrolPointName(t.area).toLowerCase()) === -1; })
      .map(function (t) { return t.time + ' · ' + (t.area || '-'); })
      .concat(d.findingList.map(function (f) { return f.time + ' · ' + f.label + ' (' + f.status + ')'; }));
    if (!rows.length) summary.textContent = 'Tidak ada titik lain atau temuan shift ini.';
    rows.forEach(function (text) {
      var row = document.createElement('div');
      row.textContent = text;
      summary.appendChild(row);
    });
    renderPendDistance();
  }

  function renderPendDistance() {
    var km = SA.patrolRecords.distance(state.draft);
    $('r-pend-distance').textContent = km === null ? 'Jarak tempuh: isi KM awal dan KM akhir.'
      : 'Jarak tempuh: ' + km + ' km';
  }

  /** Set while a new start replaces a wrong KM awal: saving it returns to Akhir Shift. */
  var redoStart = false;

  $('r-pend-redo-start').addEventListener('click', function () {
    var d = state.draft;
    var typed = String(d.kmEnd).trim() || d.nextOfficers.length ||
      Object.keys(d.reasons).some(function (k) { return String(d.reasons[k]).trim(); }) ||
      state.photos.some(function (p) { return p.source !== 'start'; });
    if (typed && !confirm('Isian Akhir Shift di layar ini dibuang. Ulangi foto KM awal?')) return;
    redoStart = true;          // read by openReport: a redone start of this shift, even past its end
    openReport('pstart');
  });

  ['r-pend-km-start', 'r-pend-km-end'].forEach(function (id) {
    $(id).addEventListener('input', function () {
      if (!state.draft) return;
      this.value = this.value.replace(/\D/g, '').slice(0, 7);
      state.draft[id === 'r-pend-km-start' ? 'kmStart' : 'kmEnd'] = this.value;
      renderPendDistance();
      updateReport();
    });
  });

  /* ── Walkthrough: the two forms ─────────────────────────────────────── */

  function wtDraft(kind, s, now, ref) {
    var route = W.routes[s.routeId] || { segments: [''] };
    return {
      kind: kind,
      team: 'walkthrough',
      date: SA.dateOf(now),
      teamNo: s.teamNo,
      zone: s.zone,
      routeId: s.routeId,
      officers: s.officers.slice(),
      reporter: s.officers[0] || '',
      segment: route.segments[0],
      kp: '',
      // v65: a stretch that could not be walked (SA.wtRecords.gap)
      skipped: false, skipFrom: '', skipReason: '', skipNote: '',
      condition: W.conditions[0].label,
      other: '',
      extraNote: '',          // Aman, with a line for the group (v50)
      ldsTime: hhmm(now),
      ldsSegment: route.segments[0],
      ldsKp: '',
      landmark: '',
      radius: W.LDS_RADIUS,
      result: 'none',
      finding: '',
      assets: {}, assetMore: {},
      buildings: {},
      // incident (v41), 5W1H like Patrol's
      incidentType: '', otherText: '', answers: { bilamana: 'Pukul ' + hhmm(now) + ' WIB' }, tindakan: '',
      followUp: '',
      status: 'Open',
      closeTime: hhmm(now),
      ref: ref || null
    };
  }

  /** Today's route's segments first, then every other segment. */
  function fillSegmentSelect(select, routeId, value) {
    select.innerHTML = '';
    var mine = (W.routes[routeId] || { segments: [] }).segments;
    function group(label, ids) {
      if (!ids.length) return;
      var og = document.createElement('optgroup');
      og.label = label;
      ids.forEach(function (id) {
        var option = document.createElement('option');
        option.value = id;
        option.textContent = SA.wtSegmentText(id);
        og.appendChild(option);
      });
      select.appendChild(og);
    }
    group('Rute hari ini', mine);
    group('Segment lain', W.segments.map(function (s) { return s.id; })
      .filter(function (id) { return mine.indexOf(id) === -1; }));
    select.value = value;
  }

  function renderChoice(box, options, current, onPick) {
    box.innerHTML = '';
    options.forEach(function (o) {
      var chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'chip' + (o.warn ? ' warn' : '');   // warn: a choice that reports a problem, amber when picked
      chip.textContent = o.text;
      if (o.icon) chip.insertAdjacentHTML('afterbegin', '<svg width="22" height="22" aria-hidden="true"><use href="#' + o.icon + '"/></svg>');
      chip.setAttribute('aria-pressed', String(o.value === current));
      chip.addEventListener('click', function () {
        onPick(o.value);
        Array.prototype.forEach.call(box.children, function (c, i) {
          c.setAttribute('aria-pressed', String(options[i].value === o.value));
        });
      });
      box.appendChild(chip);
    });
  }

  function renderWtKpFields() {
    var d = state.draft;
    fillSegmentSelect($('r-wt-seg'), d.routeId, d.segment);
    $('r-wt-kp').value = d.kp;
    $('r-wt-other').value = '';
    $('r-wt-extra').value = '';
    renderChoice($('r-wt-cond'), W.conditions.map(function (c) {
      return { value: c.label, text: c.label === W.CONDITION_OTHER ? 'Lainnya — tulis sendiri' : c.label };
    }), d.condition, function (value) {
      state.draft.condition = value;
      renderWtNote();
      updateReport();
    });
    renderWtNote();
    renderWtAssets();
    renderWtGap();
  }

  /** Walking in order (v65): too far from the team's last KP on this segment today -- skip it, or fix the KP. */
  function renderWtGap() {
    var d = state.draft;
    if (!d || d.kind !== 'wtkp') return;
    var gap = SA.wtRecords.gap(d, state.sessionRecords);
    d.skipFrom = gap ? gap.last : '';
    if (!gap) d.skipped = false;
    $('r-wt-gap-box').classList.toggle('hidden', !gap);
    $('r-wt-gap').textContent = gap ? 'KP terakhir tim di segment ini hari ini: ' + SA.kpPrint(gap.last) + ' — ' +
      'berjarak ' + gap.gap + ' m (paling jauh ' + W.KP_STEP_MAX + ' m). Kirim dulu KP di antaranya, atau ' +
      'laporkan KP ' + SA.kpPrint(gap.last) + ' s/d ' + SA.kpPrint(d.kp) + ' tidak dapat dilalui.' : '';
    renderChoice($('r-wt-mode'), [{ value: false, text: 'Perbaiki KP' },
      { value: true, text: 'Tidak dapat dilalui — lewati', warn: true }], d.skipped, function (value) {
      state.draft.skipped = value; renderWtGap(); updateReport();
    });
    $('r-wt-skip-box').classList.toggle('hidden', !d.skipped);
    $('r-wt-normal').classList.toggle('hidden', !!d.skipped);
    renderChoice($('r-wt-skip-reason'), W.SKIP_REASONS.map(function (r) { return { value: r, text: r }; }),
      d.skipReason, function (value) { state.draft.skipReason = value; updateReport(); });
  }

  /** The sentence that will actually be sent, under the choice that makes it. */
  function renderWtNote() {
    var d = state.draft;
    var other = d.condition === W.CONDITION_OTHER;
    $('r-wt-other-field').classList.toggle('hidden', !other);
    // Aman can still carry a line for the group: routine work, not a finding (Billy, 2026-10-22).
    $('r-wt-extra-field').classList.toggle('hidden', other);
    var c = W.conditions.filter(function (x) { return x.label === d.condition; })[0];
    $('r-wt-note').textContent = other ? '' : (c ? c.note : '');
  }

  function renderLdsFields() {
    var d = state.draft;
    $('r-lds-time').value = d.ldsTime;
    fillSegmentSelect($('r-lds-seg'), d.routeId, d.ldsSegment);
    d.ldsSegment = $('r-lds-seg').value;
    $('r-lds-kp').value = '';
    $('r-lds-landmark').value = '';
    $('r-lds-radius').value = d.radius;
    $('r-lds-finding').value = '';
    renderChoice($('r-lds-result'), [
      { value: 'none', text: 'Tidak ditemukan kebocoran' },
      { value: 'found', text: 'Ditemukan indikasi' }
    ], d.result, function (value) {
      state.draft.result = value;
      $('r-lds-finding-field').classList.toggle('hidden', value !== 'found');
      updateReport();
    });
    $('r-lds-finding-field').classList.add('hidden');
  }

  /* The KP mask: digits only, the "+" appears by itself, caret kept at the end
     (otherwise typing 0,7,6,0,0 gives 07+006 instead of 07+600). */
  function wireKp(id, key) {
    $(id).addEventListener('input', function () {
      if (!state.draft) return;
      var formatted = SA.formatKp(this.value);
      this.value = formatted;
      this.setSelectionRange(formatted.length, formatted.length);
      state.draft[key] = formatted;
      if (key === 'kp') renderWtGap();
      updateReport();
    });
  }
  wireKp('r-wt-kp', 'kp');
  wireKp('r-lds-kp', 'ldsKp');

  function wireText(id, key, after) {
    $(id).addEventListener('input', function () {
      if (!state.draft) return;
      state.draft[key] = this.value;
      if (after) after(this.value);
      updateReport();
    });
  }
  wireText('r-wt-other', 'other');
  wireText('r-wt-extra', 'extraNote');
  wireText('r-lds-landmark', 'landmark');
  wireText('r-lds-finding', 'finding');
  // The radius: digits only, and never silently replaced by the default.
  $('r-lds-radius').addEventListener('input', function () {
    if (!state.draft) return;
    this.value = this.value.replace(/\D/g, '').slice(0, 5);
    state.draft.radius = this.value;
    updateReport();
  });
  wireText('r-lds-time', 'ldsTime', function (value) {
    state.draft.date = typedTimeDate(value, new Date());
  });
  $('r-wt-seg').addEventListener('change', function () {
    if (!state.draft) return;
    state.draft.segment = this.value;
    renderWtGap();
    updateReport();
  });
  $('r-lds-seg').addEventListener('change', function () {
    if (!state.draft) return;
    state.draft.ldsSegment = this.value;
    updateReport();
  });


  /** The hour a check most likely belongs to: the hour we are in, if it is in
      the shift; otherwise the first one nobody has reported yet. */
  function defaultHour(session, now) {
    var hours = SA.checkHours(session.shift);
    var done = hoursCovered();
    for (var i = 0; i < hours.length; i++) {
      var from = SA.shiftHourDate(session.shiftDate, hours[i]).getTime();
      var to = from + 60 * 60 * 1000;
      if (now.getTime() >= from && now.getTime() < to) return hours[i];
    }
    // Before the first check (the hour the previous shift's handover covers),
    // the first check is the one coming up.
    if (now.getTime() < SA.shiftHourDate(session.shiftDate, hours[0]).getTime()) return hours[0];
    var open = hours.filter(function (h) { return !done[h]; });
    return open.length ? open[0] : hours[hours.length - 1];
  }

  /** A new Security report, filled from the shift. */
  function secDraft(kind, session, now, hour, ref) {
    return {
      kind: kind,
      team: 'security',
      // The captions read `date`; a draft has one too, so the preview is right.
      date: SA.dateOf(now),
      post: session.post,
      shift: session.shift,
      shiftDate: session.shiftDate,
      officers: session.officers.slice(),
      bko: session.bko,
      reporter: session.officers[0] || '',
      hour: kind === 'check' ? (hour != null ? hour : defaultHour(session, now)) : null,
      // v65: the hour could not be checked -- why, with a photo
      missed: false, missedReason: '', missedNote: '',
      incidentType: '',
      otherText: '',
      answers: { bilamana: 'Pukul ' + hhmm(now) + ' WIB' },
      tindakan: '',
      handover: SA.hourText(SA.shiftById(session.shift).end),
      nextOfficers: [],
      nextBko: '',
      finalSituation: S.FINAL_SITUATION,
      // Access Control (v68): the way is always picked, never assumed
      direction: '',
      accessTime: hhmm(now),
      from: '', to: '', approvedBy: '',
      items: [blankItem()], manifestNo: '', carriedBy: '', carrier: '', plate: '',
      bodyTime: hhmm(now),
      category: '', people: '1', peopleSet: false, names: '', company: '', purpose: '', visiting: '', method: '',
      vehicleTime: hhmm(now), vehicleType: '', driver: '', passengers: '0',
      mirror: '', mirrorReason: '', mirrorNote: '', vehicleFinding: '',
      // Giat / MWT / Visit (v68): the Manajemen's Laporan Kegiatan, at this post
      eventType: '', timeMode: 'one', timeStart: hhmm(now), timeEnd: '', where: session.post, what: '', why: '',
      closing: SA.MGMT.CLOSING, demikian: '', groups: [{ party: '', names: '' }], steps: [{ time: '', text: '' }],
      bodyResult: 'none',
      bodyFinding: '',
      // A finding's Tindak lanjut and Status, and the close report (findings.js).
      followUp: '',
      status: 'Open',
      closeTime: hhmm(now),
      ref: ref || null
    };
  }

  /** `ref` only for 'close': the finding being closed (SA.findings.refOf). */
  /* Every report kind: its form section and what fills it. A new kind is one
     line here (and its section in index.html). */
  var FORMS = {
    check:    ['r-check',    renderHourSelect],
    incident: ['r-incident', renderIncidentFields],
    shift:    ['r-shift',    renderShiftFields],
    access:   ['r-access',   renderAccessFields],
    body:     ['r-body',     renderBodyFields],
    vehicle:  ['r-vehicle',  renderVehicleFields],
    social:   ['r-social',   renderSocialFields],
    wtkp:     ['r-wtkp',     renderWtKpFields],
    lds:      ['r-lds',      renderLdsFields],
    close:    ['r-close',    renderCloseFields],
    patrol:   ['r-patrol',   renderPatrolFields],
    pend:     ['r-pend',     renderPendFields],
    pstart:   ['r-pstart',   renderPstartFields],
    office:   ['r-office',   renderOfficeFields],
    giat:     ['r-giat',     renderGiatFields],
    event:    ['r-event',    renderEventFields]
  };

  /** A Tutup temuan asked for before the day or shift was started: opened
      as soon as it is (see afterStart). */
  var pendingClose = null;

  /** `keptSession`: an earlier day's session whose kept report is being sent. */
  /** `form`: one the app died with (reopenForm); it goes back as it was. */
  /** `start`: fields already known when it opens (the goods of a vehicle just reported). */
  function openReport(kind, hour, ref, keptSession, form, start) {
    var session = keptSession || currentSession();
    var module = moduleOf(currentTeam());
    var redo = redoStart && kind === 'pstart';
    redoStart = redo;    // kept only for the redone start its button asked for
    /* No session, or a Walkthrough day that is not today: back to the start
       screen, so today's reports are never filed under yesterday's crew. */
    if (!keptSession && (!session || !module.fresh(session))) {
      if (kind === 'close') {
        pendingClose = ref;
        toast('Mulai hari/shift dulu — Tutup temuan terbuka setelah itu.');
      }
      goMain();
      return;
    }
    /* A Patrol shift more than an hour past its end takes only its Akhir Shift and Tutup temuan (and a redone
       KM awal); anything else -- Mulai shift, guard tour, kejadian, LDS -- goes to the start screen with the shift
       of now (v61, Billy 2026-11-24: a phone kept SORE 22 Nov and filed the 23rd's whole patrol under it). A shift
       never started is over for everything. */
    if (currentTeam() === 'patrol' && !keptSession && !redo && !form && sessionOver(session, new Date()) &&
        (!patrolStarted(session) || (kind !== 'pend' && kind !== 'close'))) {
      var which = 'Shift ' + session.shift + ' ' + SA.longDate(SA.parseDate(session.shiftDate)).toLowerCase();
      if (!patrolStarted(session)) {
        if (kind === 'close') pendingClose = ref;   // opened by afterStart once the new shift has started
        toast(which + ' sudah lewat. Mulai shift sekarang dulu.');
        openPatrolSetup();
        return;
      }
      // Started and over: its Akhir Shift first, if it has none -- a new shift replaces this one on the
      // phone, and its Akhir Shift could not be sent after that (code review, 2026-11-24).
      loadSessionRecords().then(function (records) {
        if (!records.some(function (r) { return r.kind === 'pend'; })) {
          toast(which + ' sudah selesai. Kirim Laporan Akhir Shift dulu, lalu mulai shift sekarang.');
          openReport('pend');
        } else {
          toast(which + ' sudah selesai. Mulai shift sekarang dulu.');
          openPatrolSetup();
        }
      });
      return;
    }
    if (currentTeam() === 'patrol' && kind !== 'pstart' && !keptSession && !patrolStarted(session)) {
      toast('Isi KM awal dan foto speedometer dulu.');
      if (kind === 'close') pendingClose = ref;   // opened by afterStart once the start is saved
      kind = 'pstart';
    }
    var now = new Date();

    loadSessionRecords().then(function () {
      state.draft = module.draft(kind, session, now, hour, ref);
      state.draft.uid = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
      if (start) Object.assign(state.draft, start);
      if (form) Object.assign(state.draft, form.draft);
      state.draft.session = session;   // the record is filed under this session
      state.draft.restored = !keptFields(state.draft);
      // A close report is filed where the finding was (findings.js refOf).
      if (kind === 'close' && ref && ref.place) Object.assign(state.draft, ref.place);
      state.nextOthers = !!(form && form.others);
      releasePhotoUrls(state.photos);
      state.photos = [];
      // The end of a Patrol shift carries the speedometer photo of its start (v41).
      if (kind === 'pend') {
        state.sessionRecords.filter(function (r) { return r.kind === 'pstart'; }).slice(-1).forEach(function (r) {
          (r.photos || []).forEach(function (p) { state.photos.push(Object.assign({}, p, { source: 'start' })); });
        });
      }
      if (form) state.photos = form.photos;

      $('r-title').textContent = kind === 'event' && state.draft.team === 'security' ? 'Giat / MWT / Visit' : TITLES[kind];
      Object.keys(FORMS).forEach(function (k) {
        $(FORMS[k][0]).classList.toggle('hidden', k !== kind);
      });
      // Access control and the WT KP report have named photo slots.
      $('r-photos-generic').classList.toggle('hidden', usesSlots(state.draft));
      $('r-wt-slots-box').classList.toggle('hidden', !usesSlots(state.draft));
      // Security Officers photograph first and fill in after (v76): their photos stand above the form
      var photoBox = $('r-photos-generic');
      if (photoFirst(state.draft)) photoBox.parentNode.insertBefore(photoBox, photoBox.parentNode.firstElementChild);
      else photoBox.parentNode.insertBefore(photoBox, $('camera-input'));
      $('photo-first-hint').classList.toggle('hidden', !photoFirst(state.draft));
      // Beside the camera, for the reports that may use it
      var gallery = SA.galleryOn(state.draft);
      $('photo-buttons').className = gallery ? 'two-up' : 'one-up';
      $('take-photo-text').textContent = gallery ? 'Kamera' : 'Ambil foto dengan kamera';
      $('pick-gallery').classList.toggle('hidden', !gallery);
      showInApp();

      FORMS[kind][1]();
      renderFindingFields();
      if (form) {
        Object.keys(form.fields || {}).forEach(function (id) {
          var e = $(id), was = form.fields[id];
          if (!e) return;
          e.classList.toggle('hidden', was.hidden);
          if (was.value != null && e.value !== was.value) e.value = was.value;
        });
      }

      renderPhotoStrip();
      updateReport();
      show('report');
      formSig = '';
      formStart = form && form.touched ? '' : JSON.stringify(state.draft);
      formTextStart = form && form.touched ? '' : formText(state.draft);
      saveForm(true);
      if (form) toast('Laporan yang belum disimpan dibuka lagi. Periksa, lalu Simpan.');
    }).catch(function (error) {
      // Never a blank screen, and never the same broken form at every start
      if (form) formStore.drop(form.uid).catch(function () {});
      toast('Laporan tidak bisa dibuka: ' + describe(error));
      if (form || !document.querySelector('.screen.active')) goMain();
    });
  }

  /** What a person filled in, without what the app works out by itself. */
  function formText(d) {
    return JSON.stringify(Object.assign({}, d, { session: 0, checkLines: 0, incidentSummary: 0, gangguanSummary: 0,
      points: 0, tours: 0, findingList: 0, restored: 0 }));
  }
  /** Leaving a form: asked when there is a photo -- or text: a Giat typed out and not photographed yet went without a
      word (v80). */
  function mayLeave(question) {
    var photos = state.photos.some(function (p) { return p.source !== 'start'; }) || state.processing;
    if (!photos && formText(state.draft) === formTextStart) return true;
    return confirm(question + (photos ? ' foto dan isinya?' : ' isinya?'));
  }

  $('r-back').addEventListener('click', function () {
    if (state.saving) return;
    // A report kept until Simpan (Security Perkantoran): Batal keeps it.
    if (keptFields(state.draft)) {
      saveKept(true);
      toast('Foto dan isian tetap tersimpan di HP sampai Simpan.');
      goMain();
      return;
    }
    if (!mayLeave('Laporan belum disimpan. Keluar dan buang')) return;
    redoStart = false;         // a redone KM awal given up: the next Mulai shift is an ordinary one
    if (GATE_KINDS.test(state.draft.kind)) openGate(); else goMain();
  });

  $('r-to-incident').addEventListener('click', function () {
    if (state.saving) return;
    if (!mayLeave('Pengecekan ini belum disimpan. Pindah ke Laporan Kejadian dan buang')) return;
    openReport('incident');
  });

  /* Hourly check */

  function renderHourSelect() {
    var select = $('r-hour');
    var done = hoursDone();
    var marks = partnerMarks().hours;
    select.innerHTML = '';
    SA.checkHours(state.draft.shift).forEach(function (h) {
      var option = document.createElement('option');
      option.value = String(h);
      option.textContent = SA.hourText(h) + ' WIB' + (done[h] ? (done[h].missed ? '  ✕ tidak dilakukan' : '  ✓ sudah dikirim')
        : marks[h] ? '  ✓ dikirim ' + marks[h] : '');
      select.appendChild(option);
    });
    select.value = String(state.draft.hour);
    renderPartnerBox();
    renderCheckMode();
  }

  /** Done, or not done with its reason (v65): an hour without a check is reported, not left empty. */
  function renderCheckMode() {
    var d = state.draft;
    $('r-check-mode-box').classList.toggle('hidden', !SA.rulesOn(d));
    renderChoice($('r-check-mode'), [{ value: false, text: 'Dilakukan' }, { value: true, text: 'Tidak dilakukan', warn: true }],
      d.missed, function (value) { state.draft.missed = value; renderCheckMode(); updateReport(); });
    $('r-missed-box').classList.toggle('hidden', !d.missed);
    renderChoice($('r-missed-reason'), S.MISSED_REASONS.map(function (r) { return { value: r, text: r }; }),
      d.missedReason, function (value) { state.draft.missedReason = value; updateReport(); });
    if (!d.missed) { $('r-missed-note').value = ''; d.missedNote = ''; }   // the box and the draft agree
  }

  /* None of the shift's hours due so far was sent from this phone (v55): the
     guard who did send them has them somewhere else -- another copy of the app
     (inside WhatsApp, another browser) or storage the phone wiped. Marking them
     as the partner's would hide that; so a warning first, and a question. */
  function noOwnChecks(lines) {
    return lines.length > 0 && !lines.some(function (c) { return c.done && !c.partner; });
  }
  var NO_OWN_TEXT = 'Belum ada satu pun pengecekan dari HP ini untuk shift ini. Kalau Anda yang mengirim ' +
    'pengecekan, laporannya tidak ada di HP ini (dibuka dari aplikasi lain, atau data HP terhapus): ' +
    'JANGAN tandai dikirim rekan — kirim foto laporan ke Data Analyst.';
  function confirmNoOwn(hour, name) {
    return confirm('Belum ada pengecekan dari HP ini di shift ini.\n\nTandai pukul ' + hour + ' dikirim ' + name +
      '?\nHanya bila ' + name + ' yang mengirimnya dari HP-nya sendiri.');
  }

  /** "Already sent by my partner from their phone?" -- mark it, no photo. */
  function renderPartnerBox() {
    var draft = state.draft;
    var box = $('r-partner');
    var partners = partnersOf(state.session);
    if (!partners.length || hoursDone()[draft.hour]) { box.classList.add('hidden'); return; }
    box.classList.remove('hidden');
    var hour = SA.hourText(draft.hour);
    var marked = partnerMarks().hours[draft.hour];
    $('r-partner-text').textContent = marked
      ? 'Pukul ' + hour + ' WIB ditandai: dikirim ' + marked + ' dari HP-nya.'
      : 'Pukul ' + hour + ' WIB sudah dikirim rekan dari HP-nya? Tandai saja — tanpa foto.';
    var noOwn = !Object.keys(hoursDone()).length;
    $('r-partner-warn').textContent = NO_OWN_TEXT;
    $('r-partner-warn').classList.toggle('hidden', !(noOwn && !marked));
    var actions = $('r-partner-actions');
    actions.innerHTML = '';
    (marked ? [null] : partners).forEach(function (name) {
      var button = document.createElement('button');
      button.type = 'button';
      button.className = 'secondary';
      button.textContent = name ? 'Dikirim ' + name : 'Batalkan tanda';
      button.addEventListener('click', function () {
        if (name && (state.photos.length || state.processing) &&
            !confirm('Foto di layar ini dibuang. Tandai pukul ' + hour + ' dikirim ' + name + '?')) return;
        if (name && !Object.keys(hoursDone()).length && !confirmNoOwn(hour, name)) return;
        setPartnerMark('hours', draft.hour, name);
        if (!name) { toast('Tanda pukul ' + hour + ' dibatalkan.'); renderHourSelect(); return; }
        toast('Pukul ' + hour + ' ditandai: dikirim ' + name + '.');
        goMain();
      });
      actions.appendChild(button);
    });
  }

  $('r-hour').addEventListener('change', function () {
    state.draft.hour = Number(this.value);
    renderPartnerBox();
    updateReport();
  });

  /* Incident */

  /** Manajemen (v60): the PM picks the area (an ARCO's is its own); the last line is typed. */
  function renderMgmtIncident() {
    var d = state.draft;
    var mg = d.team === 'mgmt';
    var unit = mg ? SA.mgmtRecords.unitOf(d.unit) : null;
    var pick = mg && !(unit && unit.zone);
    $('r-i-area-field').classList.toggle('hidden', !pick);
    $('r-i-demikian-field').classList.toggle('hidden', !mg);
    if (pick) {
      renderChoice($('r-i-area'), MG.AREAS.map(function (a) { return { value: a, text: a }; }), d.zone,
        function (value) { state.draft.zone = value; updateReport(); });
    }
    if (mg) $('r-i-demikian').value = d.demikian || '';
  }
  wireText('r-i-demikian', 'demikian');

  function renderIncidentFields() {
    renderMgmtIncident();
    var types = SA.incidentTypesOf(state.draft.team);
    renderChoice($('r-type'), types.map(function (t) { return { value: t, text: t }; }),
      state.draft.incidentType, function (type) {
        state.draft.incidentType = type;
        $('r-other-field').classList.toggle('hidden', type !== SA.otherTypeOf(state.draft.team));
        updateReport();
      });
    $('r-other-field').classList.add('hidden');
    $('r-other-label').textContent = 'Jelaskan (' + SA.otherTypeOf(state.draft.team) + ')';
    $('r-other').value = '';

    var box = $('r-questions');
    box.innerHTML = '';
    S.questions.forEach(function (q) {
      var label = document.createElement('label');
      label.className = 'field';
      var span = document.createElement('span');
      span.textContent = q.label;
      var input = document.createElement(q.long ? 'textarea' : 'input');
      if (q.long) input.rows = 3; else input.type = 'text';
      input.autocomplete = 'off';
      input.placeholder = q.hint || '';
      input.value = state.draft.answers[q.key] || '';
      input.addEventListener('input', function () {
        state.draft.answers[q.key] = this.value;
        updateReport();
      });
      label.appendChild(span);
      label.appendChild(input);
      box.appendChild(label);
    });
    $('r-tindakan').value = '';
  }

  $('r-other').addEventListener('input', function () {
    state.draft.otherText = this.value;
    updateReport();
  });
  $('r-tindakan').addEventListener('input', function () {
    state.draft.tindakan = this.value;
    updateReport();
  });

  /* Shift report */

  /** Section A: every hour of the shift up to now, whether it was sent, and
      by whom -- this phone's reporter, or the partner it was marked for. */
  function checkLines(draft, now) {
    var own = hoursDone();
    var marks = partnerMarks().hours;
    return SA.checkHours(draft.shift).filter(function (h) {
      return own[h] || marks[h] || SA.shiftHourDate(draft.shiftDate, h).getTime() <= now.getTime();
    }).map(function (h) {
      if (own[h] && own[h].missed) {
        return { hour: h, done: false, missed: true, by: own[h].reporter || '', reason: SA.secRecords.missedText(own[h]) };
      }
      if (own[h]) return { hour: h, done: true, by: own[h].reporter || '' };
      if (marks[h]) return { hour: h, done: true, by: marks[h], partner: true };
      return { hour: h, done: false };
    });
  }

  /** Section B: "None", or where to find the incident report(s). */
  function incidentSummary() {
    var byType = {};
    state.sessionRecords.forEach(function (r) {
      if (r.kind !== 'incident') return;
      (byType[r.incidentType] = byType[r.incidentType] || []).push(r);
    });
    var marks = partnerMarks().incidents;
    var summary = {};
    S.incidentTypes.forEach(function (type) {
      var list = byType[type] || [];
      var partner = marks[type];
      if (!list.length && !partner) { summary[type] = 'None'; return; }
      var parts = [];
      if (list.length) {
        var times = list.map(function (r) { return (r.time || '').slice(0, 5); });
        var who = SA.sheets.unique(list.map(function (r) { return r.reporter; }).filter(Boolean));
        parts.push('lihat Laporan Kejadian pukul ' + times.join(' & ') + ' WIB' +
          (who.length ? ' (' + who.join(', ') + ')' : ''));
      }
      if (partner) parts.push('lihat Laporan Kejadian dari ' + partner);
      var what = type === S.OTHER
        ? list.map(function (r) { return (r.otherText || '').trim(); }).filter(Boolean).join('; ')
        : '';
      summary[type] = 'Ada' + (what ? ' (' + what + ')' : '') + ', ' + parts.join('; ');
    });
    return summary;
  }

  function renderShiftFields() {
    var draft = state.draft;
    var now = new Date();
    renderShiftSummary(now);
    $('r-handover').value = draft.handover;
    $('r-next-bko').value = '';
    $('r-final').value = draft.finalSituation;
    renderNextPicker();
  }

  /**
   * Sections A and B as they will be sent. With a partner on the shift, an
   * hour this phone did not send, and an incident type, can be tapped to mark
   * it as the partner's (tap again for the next partner, then none).
   */
  function renderShiftSummary(now) {
    var draft = state.draft;
    var canMark = partnersOf(state.session).length > 0;
    draft.checkLines = checkLines(draft, now || new Date());
    draft.incidentSummary = incidentSummary();
    $('r-partner-hint').classList.toggle('hidden', !canMark);
    var noOwn = noOwnChecks(draft.checkLines);
    $('r-own-warn').classList.toggle('hidden', !(canMark && noOwn));

    function row(box, text, className, onTap, action) {
      var el = document.createElement(onTap ? 'button' : 'div');
      el.className = className + (onTap ? ' tap' : '');
      el.textContent = text;
      if (onTap) {
        el.type = 'button';
        var tag = document.createElement('small');
        tag.textContent = action;
        el.appendChild(tag);
        el.addEventListener('click', function () {
          onTap();
          renderShiftSummary();
          updateReport();
        });
      }
      box.appendChild(el);
    }

    var checks = $('r-checks');
    checks.innerHTML = '';
    if (!draft.checkLines.length) checks.textContent = 'Belum ada jam pengecekan.';
    draft.checkLines.forEach(function (c) {
      var text = 'Pukul ' + SA.hourText(c.hour) + ' WIB  ' +
        (c.done ? '✓' + (c.by ? ' ' + c.by : '') + (c.partner ? ' (rekan)' : '')
          : c.missed ? '✕ tidak dilakukan — ' + (c.reason || '-') : '— tidak ada laporan');
      // v65: an hour reported as not done is this phone's own report, with its photo
      var mine = (c.done || c.missed) && !c.partner;
      row(checks, text, c.partner ? 'ok partner' : c.done ? 'ok' : 'missing',
        canMark && !mine ? function () {
          var next = nextPartner(c.by || null);
          if (next && noOwn && !draft.noOwnAck && !confirmNoOwn(SA.hourText(c.hour), next)) return;
          if (next && noOwn) draft.noOwnAck = true;     // asked once per report
          setPartnerMark('hours', c.hour, next);
        } : null,
        c.partner ? 'ubah' : 'dikirim rekan?');
    });

    var marks = partnerMarks().incidents;
    var incidents = $('r-incidents');
    incidents.innerHTML = '';
    S.incidentTypes.forEach(function (type) {
      var text = type + ': ' + draft.incidentSummary[type];
      row(incidents, text, draft.incidentSummary[type] !== 'None' ? 'missing' : '',
        canMark ? function () { setPartnerMark('incidents', type, nextPartner(marks[type] || null)); } : null,
        marks[type] ? 'ubah' : 'dilaporkan rekan?');
    });
  }

  function renderNextPicker() {
    var draft = state.draft;
    $('r-next-label').textContent = 'Shift lanjut (' + draft.nextOfficers.length + ' dipilih)';
    renderPicker($('r-next'), draft.post, draft.nextOfficers, state.nextOthers,
      function () { state.nextOthers = !state.nextOthers; renderNextPicker(); },
      function () { renderNextPicker(); updateReport(); });
  }

  $('r-handover').addEventListener('input', function () {
    state.draft.handover = this.value;
    updateReport();
  });
  $('r-next-bko').addEventListener('input', function () {
    state.draft.nextBko = this.value;
    updateReport();
  });
  $('r-final').addEventListener('input', function () {
    state.draft.finalSituation = this.value;
    updateReport();
  });

  /* Access Control: three menus (v68, Billy 2026-12-15) -- people, goods, vehicles. A report says IN or OUT and
     nothing more: the guards use their own phones, so no phone can say who is still inside. */

  var GATE_KINDS = /^(body|access|vehicle)$/;

  function openGate() {
    show('gate');
    loadSessionRecords().then(function (records) {
      function tally(id, kind, weight) {
        var n = { Masuk: 0, Keluar: 0 };
        records.forEach(function (r) {
          if (r.kind !== kind) return;
          var way = /keluar/i.test(r.direction) ? 'Keluar' : /masuk/i.test(r.direction) ? 'Masuk' : '';
          if (way) n[way] += weight ? weight(r) : 1;
        });
        $(id).textContent = n.Masuk || n.Keluar ? n.Masuk + ' masuk · ' + n.Keluar + ' keluar' : 'Belum ada shift ini';
      }
      tally('gate-body', 'body', function (r) { return Number(r.people) || 0; });
      tally('gate-access', 'access');
      tally('gate-vehicle', 'vehicle');
    });
  }

  /** Masuk / Keluar: the first choice of each form, with its arrow. */
  function renderFlow(id, options, onPick) {
    renderChoice($(id), options.map(function (v) {
      return { value: v, text: v, icon: /masuk/i.test(v) ? 'i-enter' : 'i-exit' };
    }), state.draft.direction, function (value) {
      state.draft.direction = value;
      if (onPick) onPick(value);
      updateReport();
    });
  }

  /* A number with − and + beside it; typing works too. */
  function wireCounter(id, key, after) {
    function set(n) {
      if (!state.draft) return;
      state.draft[key] = n;
      if (after) after();
      drawCounter(id, key);
      updateReport();
    }
    $(id).addEventListener('input', function () { set(this.value.replace(/\D/g, '').slice(0, 3)); });
    $(id + '-less').addEventListener('click', function () { set(String(Math.max(0, (Number(state.draft[key]) || 0) - 1))); });
    $(id + '-more').addEventListener('click', function () { set(String((Number(state.draft[key]) || 0) + 1)); });
  }
  function drawCounter(id, key) {
    var value = String(state.draft[key]);
    if ($(id).value !== value) $(id).value = value;
    $(id + '-less').disabled = !(Number(value) > 0);
  }

  /** "bm8166qt" as typed -> "BM 8166 QT"; anything else only in capitals. */
  function plateText(text) {
    var plain = String(text || '').toUpperCase().replace(/\s+/g, ' ').trim();
    var m = plain.replace(/[^A-Z0-9]/g, '').match(/^([A-Z]{1,2})(\d{1,4})([A-Z]{1,3})$/);
    return m ? m[1] + ' ' + m[2] + ' ' + m[3] : plain;
  }
  function wirePlate(id) {
    $(id).addEventListener('input', function () {
      if (!state.draft) return;
      state.draft.plate = this.value.toUpperCase();
      updateReport();
    });
    // Put in order once typing is done: the plate is on the photo, and the office counts by it
    $(id).addEventListener('change', function () {
      if (!state.draft) return;
      this.value = state.draft.plate = plateText(this.value);
      updateReport();
    });
  }

  /* Barang */

  function renderAccessFields() {
    var draft = state.draft;
    renderFlow('r-direction', S.accessDirections.slice().reverse(), function (way) {
      // The post is where goods leave from, or where they arrive; a place already typed stays
      var d = state.draft;
      var out = /keluar/i.test(way);
      if (out && d.to === d.post) d.to = '';
      if (!out && d.from === d.post) d.from = '';
      if (out && !String(d.from).trim()) d.from = d.post;
      if (!out && !String(d.to).trim()) d.to = d.post;
      $('r-from').value = d.from;
      $('r-to').value = d.to;
    });
    $('r-time').value = draft.accessTime;
    $('r-from').value = draft.from;
    $('r-to').value = draft.to;
    $('r-acc').value = draft.approvedBy;
    $('r-a-manifest').value = draft.manifestNo;
    $('r-a-carrier').value = draft.carrier;
    $('r-a-plate').value = draft.plate;
    renderItems();
    renderCarrier();
  }

  function renderCarrier() {
    var d = state.draft;
    renderChoice($('r-a-by'), S.accessCarriers.map(function (v) { return { value: v, text: v }; }), d.carriedBy,
      function (value) { state.draft.carriedBy = value; renderCarrier(); updateReport(); });
    $('r-a-plate-field').classList.toggle('hidden', d.carriedBy !== S.accessCarriers[0]);
  }

  /** The goods, one card each: what, how many, in what unit. */
  function renderItems() {
    var d = state.draft;
    var box = $('r-a-items');
    box.innerHTML = '';
    d.items.forEach(function (item, i) {
      var row = document.createElement('div');
      row.className = 'item-row' + (d.items.length > 1 ? ' many' : '');
      [['name', 'Nama barang ' + (i + 1), i ? 'Barang berikutnya…' : 'mis. Pipa 6 inch'],
        ['qty', 'Jumlah barang ' + (i + 1), 'Jumlah'], ['unit', 'Satuan barang ' + (i + 1), 'Satuan']].forEach(function (f) {
        var input = document.createElement('input');
        input.type = 'text';
        input.autocomplete = 'off';
        input.className = 'item-' + f[0];
        input.setAttribute('aria-label', f[1]);
        input.placeholder = f[2];
        if (f[0] === 'qty') input.inputMode = 'decimal';
        if (f[0] === 'unit') input.setAttribute('list', 'r-a-units');
        input.value = item[f[0]];
        input.addEventListener('input', function () {
          var change = {};
          change[f[0]] = input.value;
          changeItem('items', i, change);
        });
        row.appendChild(input);
      });
      if (d.items.length > 1) {
        row.appendChild(removeButton('Hapus ' + (item.name || 'barang ' + (i + 1)), function () { removeItem('items', i, renderItems); }));
      }
      box.appendChild(row);
    });
  }
  function blankItem() { return { name: '', qty: '', unit: '' }; }
  /** The goods that were filled in at all. */
  function filledItems(d) {
    return (d.items || []).filter(function (i) { return String(i.name).trim() || String(i.qty).trim(); });
  }
  S.goodsUnits.forEach(function (unit) {
    var option = document.createElement('option');
    option.value = unit;
    $('r-a-units').appendChild(option);
  });
  $('r-a-add-item').addEventListener('click', function () { addItem('items', blankItem(), renderItems, 'r-a-items', '.item-name'); });

  wireText('r-time', 'accessTime', function (value) { state.draft.date = typedTimeDate(value, new Date()); });
  wireText('r-from', 'from');
  wireText('r-to', 'to');
  wireText('r-acc', 'approvedBy');
  wireText('r-a-manifest', 'manifestNo');
  wireText('r-a-carrier', 'carrier');
  wirePlate('r-a-plate');

  /* Screening Personil */

  function renderBodyFields() {
    var d = state.draft;
    d.date = typedTimeDate(d.bodyTime, new Date());
    $('r-body-time').value = d.bodyTime;
    $('r-b-names').value = d.names;
    $('r-b-company').value = d.company;
    $('r-b-purpose').value = d.purpose;
    $('r-b-visiting').value = d.visiting;
    $('r-body-finding').value = d.bodyFinding;
    drawCounter('r-b-people', 'people');
    renderFlow('r-b-flow', S.flow, showScreening);
    renderChoice($('r-b-category'), S.visitorTypes.map(function (v) { return { value: v, text: v }; }), d.category,
      function (value) { state.draft.category = value; showScreening(); updateReport(); });
    renderChoice($('r-b-method'), [{ value: S.screenMethods[0], text: 'Metal detector' },
      { value: S.screenMethods[1], text: 'Manual, tanpa metal detector' }], d.method,
      function (value) { state.draft.method = value; updateReport(); });
    renderChoice($('r-body-result'), [
      { value: 'none', text: 'Nihil temuan' },
      { value: 'found', text: 'Ada temuan', warn: true }
    ], d.bodyResult, function (value) { state.draft.bodyResult = value; showScreening(); updateReport(); });
    showScreening();
  }

  /** Employees are a headcount; guests and partners are named. */
  function namesNeeded(d) { return d.category === 'Tamu' || d.category === 'Mitra'; }
  /** Why they come in: only a guest must say. A User or Mitra works there, the same answer every day (Billy, v73). */
  function purposeNeeded(d) { return d.category === 'Tamu' && d.direction === 'Masuk'; }

  function showScreening() {
    var d = state.draft;
    $('r-b-names-label').textContent = 'Nama — satu per baris' + (d.category === 'User' ? ' (opsional)' : '');
    $('r-b-purpose-label').textContent = 'Keperluan' + (d.category === 'Tamu' ? '' : ' (opsional)');
    $('r-b-in').classList.toggle('hidden', d.direction === 'Keluar');
    $('r-body-finding-field').classList.toggle('hidden', d.bodyResult !== 'found');
  }

  wireText('r-body-time', 'bodyTime', function (value) { state.draft.date = typedTimeDate(value, new Date()); });
  wireText('r-body-finding', 'bodyFinding');
  wireText('r-b-company', 'company');
  wireText('r-b-purpose', 'purpose');
  wireText('r-b-visiting', 'visiting');
  // The count follows the names until it is set by hand: a group may name its leader only
  wireText('r-b-names', 'names', function (value) {
    var n = SA.secRecords.lines(value).length;
    if (!state.draft.peopleSet) { state.draft.people = String(n || 1); drawCounter('r-b-people', 'people'); }
  });
  wireCounter('r-b-people', 'people', function () { state.draft.peopleSet = true; });

  /* Kendaraan */

  function renderVehicleFields() {
    var d = state.draft;
    d.date = typedTimeDate(d.vehicleTime, new Date());
    $('r-v-time').value = d.vehicleTime;
    $('r-v-plate').value = d.plate;
    $('r-v-driver').value = d.driver;
    $('r-v-company').value = d.company;
    $('r-v-purpose').value = d.purpose;
    $('r-v-note').value = d.mirrorNote;
    $('r-v-finding').value = d.vehicleFinding;
    drawCounter('r-v-passengers', 'passengers');
    renderFlow('r-v-flow', S.flow, showVehicle);
    renderChoice($('r-v-type'), S.vehicleTypes.map(function (v) { return { value: v, text: v }; }), d.vehicleType,
      function (value) { state.draft.vehicleType = value; updateReport(); });
    renderChoice($('r-v-mirror'), S.vehicleMirror.map(function (v) { return { value: v, text: v, warn: v !== 'Aman' }; }), d.mirror,
      function (value) {
        state.draft.mirror = value;
        // A motorbike has no underside to look at: its reason is already known
        if (value === S.MIRROR_NOT_DONE && !state.draft.mirrorReason && state.draft.vehicleType === 'Motor') {
          state.draft.mirrorReason = S.MIRROR_REASONS[0];
        }
        showVehicle();
        updateReport();
      });
    showVehicle();
  }

  function showVehicle() {
    var d = state.draft;
    var notDone = d.mirror === S.MIRROR_NOT_DONE;
    $('r-v-purpose-field').classList.toggle('hidden', d.direction === 'Keluar');
    $('r-v-reason-box').classList.toggle('hidden', !notDone);
    $('r-v-finding-field').classList.toggle('hidden', d.mirror !== S.MIRROR_FOUND);
    renderChoice($('r-v-reason'), S.MIRROR_REASONS.map(function (v) { return { value: v, text: v }; }), d.mirrorReason,
      function (value) { state.draft.mirrorReason = value; showVehicle(); updateReport(); });
    $('r-v-note-field').classList.toggle('hidden', d.mirrorReason !== 'Lainnya');
  }

  wireText('r-v-time', 'vehicleTime', function (value) { state.draft.date = typedTimeDate(value, new Date()); });
  wirePlate('r-v-plate');
  wireText('r-v-driver', 'driver');
  wireText('r-v-company', 'company');
  wireText('r-v-purpose', 'purpose');
  wireText('r-v-note', 'mirrorNote');
  wireText('r-v-finding', 'vehicleFinding');
  wireCounter('r-v-passengers', 'passengers');

  /* Patrol: Sosialisasi (v68) */

  /** Chips of which several can be on; `key` holds the list, in the order offered. */
  function renderMulti(id, options, key, after) {
    var box = $(id);
    box.innerHTML = '';
    options.forEach(function (value) {
      var chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'chip';
      chip.textContent = value;
      chip.setAttribute('aria-pressed', String(state.draft[key].indexOf(value) !== -1));
      chip.addEventListener('click', function () {
        var on = state.draft[key].indexOf(value) === -1;
        state.draft[key] = options.filter(function (v) { return v === value ? on : state.draft[key].indexOf(v) !== -1; });
        chip.setAttribute('aria-pressed', String(on));
        after();
        updateReport();
      });
      box.appendChild(chip);
    });
    after();
  }

  function renderSocialFields() {
    var d = state.draft;
    $('r-s-time').value = d.socialTime;
    $('r-s-place').value = d.place;
    fillSegmentSelect($('r-s-seg'), null, d.socialSegment);
    d.socialSegment = $('r-s-seg').value;
    $('r-s-kp').value = d.socialKp;
    $('r-s-audience-other').value = d.audienceOther;
    $('r-s-key').value = d.keyPerson;
    $('r-s-topic-other').value = d.topicOther;
    $('r-s-response').value = d.response;
    drawCounter('r-s-people', 'people');
    renderMulti('r-s-audience', P.SOCIAL_AUDIENCE, 'audience', function () {
      $('r-s-audience-other-field').classList.toggle('hidden', state.draft.audience.indexOf('Lainnya') === -1);
    });
    renderMulti('r-s-topics', P.SOCIAL_TOPICS, 'topics', function () {
      $('r-s-topic-other-field').classList.toggle('hidden', state.draft.topics.indexOf('Lainnya') === -1);
    });
  }

  wireText('r-s-time', 'socialTime', function (value) { state.draft.date = typedTimeDate(value, new Date()); });
  wireText('r-s-place', 'place');
  wireKp('r-s-kp', 'socialKp');
  wireText('r-s-audience-other', 'audienceOther');
  wireText('r-s-key', 'keyPerson');
  wireText('r-s-topic-other', 'topicOther');
  wireText('r-s-response', 'response');
  wireCounter('r-s-people', 'people');
  $('r-s-seg').addEventListener('change', function () {
    if (!state.draft) return;
    state.draft.socialSegment = this.value;
    updateReport();
  });

  /* Finding: Tindak lanjut and Status (findings.js). Shown only while the
     report has found something; an incident's Tindak lanjut is its Tindakan. */

  function renderFindingFields() {
    $('r-followup').value = state.draft.followUp || '';      // the car of a convoy that is back on screen
    renderChoice($('r-status'), [
      { value: 'Open', text: 'Open — belum selesai' },
      { value: 'Close', text: 'Close — sudah selesai' }
    ], state.draft.status, function (value) {
      state.draft.status = value;
      updateReport();
    });
  }

  function showFindingFields() {
    var draft = state.draft;
    var finding = SA.findings.is(draft);
    $('r-finding').classList.toggle('hidden', !finding);
    $('r-followup-field').classList.toggle('hidden', draft.kind === 'incident');
  }

  wireText('r-followup', 'followUp');

  /* Close: an UPDATE TEMUAN for an Open finding, opened from Riwayat. */

  function renderCloseFields() {
    var d = state.draft;
    var ref = d.ref || {};
    d.date = typedTimeDate(d.closeTime, new Date());
    $('r-close-ref').textContent = (ref.label || '') + ' — dilaporkan ' + (ref.date || '') +
      ' pukul ' + (ref.time || '') + (ref.text ? ': ' + ref.text : '');
    $('r-close-time').value = d.closeTime;
    $('r-close-followup').value = '';
  }

  wireText('r-close-time', 'closeTime', function (value) {
    state.draft.date = typedTimeDate(value, new Date());
  });
  wireText('r-close-followup', 'followUp');

  /* WT: what the line checker found at this KP, for Pertagas's B.II counts.
     Tapping the chosen state again clears it -- every tag is optional. */

  /** A − n + counter (44 px buttons); `set(next)` stores the new count. */
  function stepper(label, n, set) {
    var box = document.createElement('div');
    box.className = 'stepper';
    [['−', -1], [String(n), 0], ['+', 1]].forEach(function (part) {
      var el = document.createElement(part[1] ? 'button' : 'b');
      el.textContent = part[0];
      if (part[1]) {
        el.type = 'button';
        el.className = 'step-btn';
        el.setAttribute('aria-label', (part[1] > 0 ? 'Tambah ' : 'Kurangi ') + label);
        el.disabled = part[1] < 0 && n === 0;
        el.addEventListener('click', function () {
          set(Math.max(0, n + part[1]));
          renderWtAssets();
          updateReport();
          // The lists are drawn again: put focus back on the same button (or
          // on + when − just went to 0), so keyboards and TalkBack keep their place.
          var mine = el.getAttribute('aria-label');
          var again = document.querySelector('.step-btn[aria-label="' + mine + '"]:not(:disabled)') ||
            document.querySelector('.step-btn[aria-label="Tambah ' + label + '"]');
          if (again) again.focus();
        });
      }
      box.appendChild(el);
    });
    return box;
  }

  function countRow(label, aria, n, set) {
    var row = document.createElement('div');
    row.className = 'asset-row';
    var name = document.createElement('span');
    name.textContent = label;
    row.appendChild(name);
    row.appendChild(stepper(aria, n, set));
    return row;
  }

  /* Assets: a count per condition -- two warning signs at one KP, one of them
     broken (v38, Billy 2026-10-19). Buildings: one count each. */
  function renderWtAssets() {
    var d = state.draft;
    var box = $('r-wt-assets');
    box.innerHTML = '';
    W.assets.forEach(function (asset) {
      var counts = d.assets[asset.key] || {};
      var total = W.ASSET_STATES.reduce(function (sum, st) { return sum + (counts[st] || 0); }, 0);
      var group = document.createElement('div');
      group.className = 'asset-group';
      var head = document.createElement('div');
      head.className = 'asset-head';
      head.textContent = asset.label + (asset.note ? ' (' + asset.note + ')' : '');
      var sum = document.createElement('small');
      sum.textContent = total ? total + ' di titik ini' : 'tidak ada';
      head.appendChild(sum);
      group.appendChild(head);
      // Baik always; Rusak and Hilang once asked for, or once counted -- most
      // KPs have one or two assets in good condition (a shorter form).
      var more = d.assetMore[asset.key] || W.ASSET_STATES.slice(1).some(function (st) { return counts[st]; });
      W.ASSET_STATES.forEach(function (st, i) {
        if (i > 0 && !more) return;
        group.appendChild(countRow(st, asset.label + ' ' + st, counts[st] || 0, function (next) {
          var c = state.draft.assets[asset.key] = state.draft.assets[asset.key] || {};
          if (next) c[st] = next; else delete c[st];
          if (!Object.keys(c).length) delete state.draft.assets[asset.key];
        }));
      });
      if (!more) {
        var ask = document.createElement('button');
        ask.type = 'button';
        ask.className = 'link asset-more';
        ask.textContent = '+ Rusak / Hilang';
        ask.setAttribute('aria-label', 'Tambah hitungan Rusak atau Hilang untuk ' + asset.label);
        ask.addEventListener('click', function () {
          state.draft.assetMore[asset.key] = true;
          renderWtAssets();
          var first = document.querySelector('.step-btn[aria-label="Tambah ' + asset.label + ' Rusak"]');
          if (first) first.focus();
        });
        group.appendChild(ask);
      }
      box.appendChild(group);
    });

    var counts = $('r-wt-buildings');
    counts.innerHTML = '';
    W.buildings.forEach(function (building) {
      counts.appendChild(countRow(building.label, building.label, Number(d.buildings[building.key]) || 0,
        function (next) {
          if (next) state.draft.buildings[building.key] = next;
          else delete state.draft.buildings[building.key];
        }));
    });
  }

  /**
   * The day a typed time (Access Control's Pukul, Body Check's Pukul, LDS's
   * Jam) belongs to: the one that puts it between 20 hours before now and 4
   * hours after. One rule for all three:
   *   goods out 23:50, saved 00:10          -> yesterday (20 min ago)
   *   Body Check default 08:00, at 07:40    -> today (20 min ahead)
   *   Sore's Body Check 00:00, at 23:50     -> tomorrow (10 min ahead)
   *   goods out 08:30, written at 08:20     -> today
   * Anchored to now, not to the shift, so a shift nobody closed on the phone
   * cannot drag the date back. 4 hours ahead covers the furthest default (the
   * nearer shift change is never more than 4 hours away).
   */
  var AHEAD_MS = 4 * 60 * 60 * 1000;
  function typedTimeDate(hhmmText, now) {
    var parts = String(hhmmText || '').split(':');
    if (parts.length !== 2) return SA.dateOf(now);
    for (var offset = 1; offset >= -1; offset--) {
      var at = new Date(now.getTime());
      at.setDate(at.getDate() + offset);
      at.setHours(Number(parts[0]), Number(parts[1]), 0, 0);
      var ahead = at.getTime() - now.getTime();
      if (ahead <= AHEAD_MS && ahead > AHEAD_MS - 24 * 60 * 60 * 1000) return SA.dateOf(at);
    }
    return SA.dateOf(now);
  }

  /** Which slot the next camera pick fills. */
  var pendingSlot = null;

  /** Reports whose photos are named slots: access control's three, and the WT KP report's (from SA.RULES_FROM). */
  function usesSlots(draft) { return draft.kind === 'access' || draft.kind === 'vehicle' || (draft.kind === 'wtkp' && SA.rulesOn(draft)); }

  /**
   * The slots' names. WT (v65, North meeting 11 Dec 2026: a photo of a cathodic captioned as a warning
   * sign): three photos of the KP, then one per asset counted Rusak or Hilang, by name -- printed on
   * the photo, so each picture says which asset it shows.
   */
  function slotNames(draft) {
    if (draft.kind === 'access') {
      return S.accessPhotos.map(function (name, i) {
        return i !== 1 ? name : !draft.carriedBy ? S.PLATE_OR_CARRIER
          : draft.carriedBy === S.CARRIED_BY_HAND ? S.CARRIER_PHOTO : name;
      });
    }
    if (draft.kind === 'vehicle') {
      // '' = a slot this report does not have: no mirror used, no photo of it
      return S.vehiclePhotos.map(function (name, i) { return i === 1 && draft.mirror === S.MIRROR_NOT_DONE ? '' : name; });
    }
    if (draft.skipped) return ['Foto kendala'];           // a stretch that could not be walked (v65)
    var names = ['Foto KP 1', 'Foto KP 2', 'Foto KP 3'];
    var counts = SA.wtAssetCounts(draft);
    W.assets.forEach(function (a) {
      ['Rusak', 'Hilang'].forEach(function (st) {
        var n = (counts[a.key] || {})[st] || 0;
        for (var i = 0; i < n; i++) names.push(a.label + ' ' + st.toLowerCase() + (n > 1 ? ' ' + (i + 1) : ''));
      });
    });
    return names;
  }

  /** The photos of one item, of the car `draft` is about (there is only one outside a convoy). */
  function photosInSlot(slot, draft) {
    return photosOfCar(state.photos, draft).filter(function (photo) { return photo.slot === slot; });
  }
  /** Access control: an item takes several photos (v77). A WT slot is one picture: a new one replaces it. */
  function manyPerSlot(draft) { return draft.kind === 'access' || draft.kind === 'vehicle'; }

  /** The slots in the order they are shown and sent. */
  function slotOrder(draft) {
    return (draft.kind === 'vehicle' ? S.vehiclePhotosOrder : slotNames(draft).map(function (name, i) { return i; }))
      .filter(function (i) { return slotNames(draft)[i]; });
  }
  /** Access control: only the plate (or carrier) has to be there (v76). A WT KP: every slot. */
  function slotNeeded(draft, slot) {
    var needed = { access: S.accessPhotosNeeded, vehicle: S.vehiclePhotosNeeded }[draft.kind];
    return !needed || needed.indexOf(slot) !== -1;
  }
  /** Does this photo show what the slot is now called? */
  function photoFits(photo, name) {
    return !photo.subject || photo.subject === name ||
      // taken before "Dibawa dengan" was answered: it takes the name of the answer
      (photo.subject === S.PLATE_OR_CARRIER && (name === S.accessPhotos[1] || name === S.CARRIER_PHOTO)) ||
      (photo.subject === S.MIRROR_PHOTO_OLD && name === S.vehiclePhotos[1]);
  }

  /**
   * Security Officer reports (v76, their request of 2026-12-16): the photo first, the form after, so that nobody is
   * held up at the gate. What is printed on the photo is then not known yet, so each photo keeps a clean copy and is
   * stamped again when the report is saved -- with the time and place it was taken, never the time of saving.
   */
  function photoFirst(draft) { return draft.team === 'security'; }
  /** What still keeps the camera shut. */
  function blocksPhoto() { return photoFirst(state.draft) ? [] : missingForPhoto(); }

  /* A photo's thumbnail URL is made once and kept on the photo, so redrawing
     the slots on every keystroke does not re-create and re-decode them. */
  function thumbUrl(photo) {
    if (!photo.url) photo.url = URL.createObjectURL(photo.thumb);
    return photo.url;
  }
  function releasePhotoUrls(photos) {
    (photos || []).forEach(function (p) {
      if (p.url) { URL.revokeObjectURL(p.url); p.url = null; }
    });
  }

  function renderSlots() {
    var box = $({ wtkp: 'r-wt-slots', vehicle: 'r-v-slots' }[state.draft.kind] || 'r-slots');
    box.innerHTML = '';
    var blocked = blocksPhoto().length > 0;
    var current = overlaySignature();
    var names = slotNames(state.draft);

    slotOrder(state.draft).forEach(function (slot, at) {
      var name = names[slot];
      if (manyPerSlot(state.draft)) { box.appendChild(itemRow(state.draft, name, slot, at)); return; }
      var photo = photosInSlot(slot, state.draft).pop() || null;
      // A WT slot's asset can change under its photo when the counts change: that photo shows another asset
      if (photo && !photoFits(photo, name)) photo = null;
      var row = document.createElement('div');
      row.className = 'slot' + (photo ? ' done' : '') +
        (photo && !photo.clean && photo.signature !== current ? ' stale' : '');

      var thumb = document.createElement('span');
      thumb.className = 'thumb';
      if (photo) {
        var img = document.createElement('img');
        img.src = thumbUrl(photo);
        img.alt = 'Foto ' + name;
        thumb.appendChild(img);
      } else {
        thumb.innerHTML = '<svg width="22" height="22" aria-hidden="true"><use href="#i-camera"/></svg>';
      }
      row.appendChild(thumb);

      var text = document.createElement('span');
      text.className = 's-text';
      var b = document.createElement('b');
      b.textContent = (at + 1) + '. ' + name;
      var small = document.createElement('small');
      small.textContent = photo ? '✓ ' + [photo.takenAt.slice(11, 16),
        photo.source === 'gallery' ? 'galeri' : ''].filter(Boolean).join(' · ')
        : state.draft.kind === 'wtkp' ? 'Belum ada foto' : slotNeeded(state.draft, slot) ? 'Wajib' : 'Opsional';
      text.appendChild(b);
      text.appendChild(small);
      row.appendChild(text);

      row.appendChild(slotButtons(name, slot, blocked));
      box.appendChild(row);
    });
    if (inAppCamera) {
      var hint = document.createElement('p');
      hint.className = 'hint';
      hint.textContent = IN_APP_HINT + ' (ikon HP).';
      box.appendChild(hint);
    }
  }

  /** The camera buttons of one slot. */
  function slotButtons(name, slot, blocked) {
    var actions = document.createElement('span');
    actions.className = 's-actions';
    // Camera only from SA.RULES_FROM (rekonsiliasi 10 Dec 2026), but for SA.galleryOn
    var ways = [['camera-input', 'i-camera', 'Ambil foto ' + name]];
    if (SA.galleryOn(state.draft)) ways.push(['gallery-input', 'i-image', 'Pilih ' + name + ' dari galeri']);
    if (inAppCamera) ways.push(['', 'i-phone-camera', 'Ambil foto ' + name + ' dengan kamera di aplikasi']);
    ways.forEach(function (a) {
      var button = document.createElement('button');
      button.type = 'button';
      button.disabled = blocked;
      button.setAttribute('aria-label', a[2]);
      button.innerHTML = '<svg width="20" height="20" aria-hidden="true"><use href="#' + a[1] + '"/></svg>';
      button.addEventListener('click', function () {
        pendingSlot = slot;
        saveForm(true);
        if (a[0]) $(a[0]).click(); else shootInApp(name);
      });
      actions.appendChild(button);
    });
    return actions;
  }

  /** One item of an access control: its name, the camera, and all its photos, each with its own ×. */
  function itemRow(draft, name, slot, at) {
    var photos = photosInSlot(slot, draft).filter(function (p) { return photoFits(p, name); });
    var row = document.createElement('div');
    row.className = 'slot many' + (photos.length ? ' done' : '');
    if (!photos.length) {
      var thumb = document.createElement('span');
      thumb.className = 'thumb';
      thumb.innerHTML = '<svg width="22" height="22" aria-hidden="true"><use href="#i-camera"/></svg>';
      row.appendChild(thumb);
    }
    var text = document.createElement('span');
    text.className = 's-text';
    var b = document.createElement('b');
    b.textContent = (at + 1) + '. ' + name;
    var small = document.createElement('small');
    var full = photos.length >= S.PHOTOS_PER_ITEM || state.photos.length >= S.PHOTOS_PER_REPORT;
    small.textContent = photos.length ? '✓ ' + photos.length + ' foto' + (full ? ' (maksimum)' : ' · bisa ditambah')
      : slotNeeded(draft, slot) ? 'Wajib' : 'Opsional';
    text.appendChild(b);
    text.appendChild(small);
    row.appendChild(text);
    row.appendChild(slotButtons(name, slot, full));
    if (photos.length) {
      var strip = document.createElement('div');
      strip.className = 'strip';
      photos.forEach(function (photo, i) {
        var cell = document.createElement('div');
        cell.className = 'shot';
        var img = document.createElement('img');
        img.src = thumbUrl(photo);
        img.alt = 'Foto ' + name + ' ' + (i + 1);
        cell.appendChild(img);
        var remove = document.createElement('button');
        remove.type = 'button';
        remove.className = 'shot-remove';
        remove.textContent = '×';
        remove.setAttribute('aria-label', 'Hapus foto ' + name + ' ' + (i + 1));
        remove.addEventListener('click', function () {
          releasePhotoUrls([photo]);
          state.photos = state.photos.filter(function (p) { return p !== photo; });
          renderPhotoStrip();
          updateReport();
        });
        cell.appendChild(remove);
        strip.appendChild(cell);
      });
      row.appendChild(strip);
    }
    return row;
  }

  /* ── A convoy (v77) ─────────────────────────────────────────────────────
     Several cars in one Access Control form: the way, the time (for goods also from, to and the ACC) are the same for
     all, the rest is each car's own. `draft` is always the car on screen; `draft.cars` holds them all in order, the one
     on screen as it was when it was last left. A photo says whose it is (photo.car). When saved, each car is a report
     of its own, tied by `convoy` { id, no, of }: counts, findings and the Excel stay per car, as they were. */
  var CONVOY = {
    vehicle: { box: 'r-v-cars', add: 'r-v-add-car', same: 'Arah dan Pukul berlaku untuk semua kendaraan.',
      own: ['plate', 'vehicleType', 'driver', 'passengers', 'company', 'purpose', 'mirror', 'mirrorReason', 'mirrorNote',
        'vehicleFinding', 'followUp', 'status'],
      copy: ['company', 'purpose'] },                  // one company on one errand, most of the time
    access: { box: 'r-a-cars', add: 'r-a-add-car', same: 'Arah, Pukul, Dari, Menuju dan ACC berlaku untuk semua kendaraan.',
      own: ['items', 'manifestNo', 'carriedBy', 'carrier', 'plate'], copy: [] }
  };
  /** What is missing once for the whole convoy, not per car. */
  var SHARED_MISSING = ['foto masih diproses', 'arah', 'arah barang', 'Pukul', 'Dari', 'Menuju', 'ACC oleh'];

  function photosOfCar(photos, draft) {
    return photos.filter(function (p) { return (p.car || 0) === (draft.carKey || 0); });
  }
  function ownFields(d) {
    var car = { carKey: d.carKey || 0 };
    CONVOY[d.kind].own.forEach(function (k) { car[k] = d[k]; });
    return car;
  }
  /** Every car as a draft of its own; outside a convoy, the draft itself. */
  function carsOf(d) {
    if (!d.cars || d.cars.length < 2) return [d];
    return d.cars.map(function (c) { return c.carKey === (d.carKey || 0) ? d : Object.assign({}, d, c); });
  }
  function ownMissing(d) { return missingForSave(d).filter(function (m) { return SHARED_MISSING.indexOf(m) === -1; }); }

  /** What keeps the report from being saved, over all its cars. */
  function missingAll() {
    var cars = carsOf(state.draft);
    if (cars.length < 2) return missingForSave(state.draft);
    var list = missingForSave(state.draft).filter(function (m) { return SHARED_MISSING.indexOf(m) !== -1; });
    cars.forEach(function (d, i) {
      var missing = ownMissing(d);
      var plate = plateText(d.plate);
      if (plate && cars.slice(0, i).some(function (other) { return plateText(other.plate) === plate; })) missing.push('plat sama');
      if (missing.length) list.push('Kendaraan ' + (i + 1) + ' (' + missing.join(', ') + ')');
    });
    return list;
  }

  function renderCars() {
    var d = state.draft, c = CONVOY[d.kind];
    if (!c) return;
    var cars = carsOf(d), box = $(c.box), full = cars.length >= S.CONVOY_MAX;
    $(c.add).classList.toggle('hidden', d.carriedBy === S.CARRIED_BY_HAND && cars.length < 2);
    $(c.add).disabled = full;
    $(c.add).textContent = full ? 'Sudah ' + S.CONVOY_MAX + ' kendaraan (maksimum)'
      : cars.length > 1 ? '+ Tambah kendaraan berikutnya' : '+ Tambah kendaraan (konvoi)';
    box.classList.toggle('hidden', cars.length < 2);
    box.innerHTML = '';
    if (cars.length < 2) return;
    var tabs = document.createElement('div');
    tabs.className = 'chips';
    tabs.setAttribute('role', 'group');
    tabs.setAttribute('aria-label', 'Kendaraan dalam konvoi');
    cars.forEach(function (car, i) {
      var left = ownMissing(car).length;
      var tab = document.createElement('button');
      tab.type = 'button';
      tab.className = 'chip';
      tab.setAttribute('aria-pressed', String(car === d));
      var b = document.createElement('b');
      b.textContent = (i + 1) + '. ' + (String(car.plate).trim() || 'Kendaraan ' + (i + 1));
      var small = document.createElement('small');
      small.textContent = left ? left + ' belum diisi' : '✓ lengkap';
      tab.appendChild(b);
      tab.appendChild(small);
      tab.addEventListener('click', function () { if (car !== d) showCar(car.carKey); });
      tabs.appendChild(tab);
    });
    box.appendChild(tabs);
    var row = document.createElement('div');
    row.className = 'car-now';
    var hint = document.createElement('span');
    hint.textContent = c.same;
    row.appendChild(hint);
    var remove = document.createElement('button');
    remove.type = 'button';
    remove.textContent = 'Hapus kendaraan ' + (cars.indexOf(d) + 1);
    remove.addEventListener('click', function () { removeCar(cars.indexOf(d)); });
    row.appendChild(remove);
    box.appendChild(row);
  }

  /** Puts another car on the form; the one that was there is kept as it is. */
  function showCar(key) {
    var d = state.draft;
    d.cars = d.cars.map(function (c) { return c.carKey === (d.carKey || 0) ? ownFields(d) : c; });
    Object.assign(d, d.cars.filter(function (c) { return c.carKey === key; })[0]);
    refillCar();
  }
  function refillCar() {
    var d = state.draft;
    FORMS[d.kind][1]();
    renderFindingFields();
    renderPhotoStrip();
    updateReport();
    saveForm(true);
    $(CONVOY[d.kind].box).scrollIntoView({ block: 'center' });
  }
  function addCar() {
    var d = state.draft;
    if (!d || !CONVOY[d.kind] || carsOf(d).length >= S.CONVOY_MAX) return;
    var first = !d.cars || d.cars.length < 2;
    if (d.kind === 'access' && !d.carriedBy) d.carriedBy = S.accessCarriers[0];        // a convoy is of cars
    if (first) d.cars = [ownFields(d)];
    var blank = secDraft(d.kind, d.session, new Date());
    blank.carKey = d.cars.reduce(function (most, c) { return Math.max(most, c.carKey); }, 0) + 1;
    if (d.kind === 'access') blank.carriedBy = S.accessCarriers[0];
    CONVOY[d.kind].copy.forEach(function (k) { blank[k] = d[k]; });
    d.cars = d.cars.concat([ownFields(blank)]);
    showCar(blank.carKey);
    toast('Kendaraan ' + d.cars.length + ' ditambahkan.');
  }
  function removeCar(at) {
    var d = state.draft, key = d.carKey || 0, plate = String(d.plate).trim();
    var mine = photosOfCar(state.photos, d);
    if ((mine.length || plate) && !confirm('Hapus kendaraan ' + (at + 1) + (plate ? ' (' + plate + ')' : '') +
        (mine.length ? ' dan ' + mine.length + ' fotonya' : '') + ' dari laporan ini?')) return;
    releasePhotoUrls(mine);
    state.photos = state.photos.filter(function (p) { return mine.indexOf(p) === -1; });
    d.cars = d.cars.filter(function (c) { return c.carKey !== key; });
    Object.assign(d, d.cars[Math.min(at, d.cars.length - 1)]);
    if (d.cars.length < 2) delete d.cars;
    refillCar();
  }
  ['access', 'vehicle'].forEach(function (kind) { $(CONVOY[kind].add).addEventListener('click', addCar); });

  /* The camera inside the app (camera.js), beside the phone's own: on every phone since v75 (Billy, 2026-12-16; in v74
     only where Android had ended the app behind the camera). ?kamera=0 in the address hides it on this phone, ?kamera=1
     shows it again. */
  var inAppCamera = SA.camera.supported();
  var IN_APP_HINT = 'Kalau aplikasi tertutup saat memotret, pakai "Kamera di aplikasi"';

  function checkInApp() {
    var asked = /[?&]kamera=([01])/.exec(location.search);
    return (asked ? SA.db.setPref('inAppCamera', asked[1] === '1') : Promise.resolve()).catch(function () {})
      .then(function () { return SA.db.getPref('inAppCamera', true); })
      .then(function (on) {
        inAppCamera = SA.camera.supported() && on;
        if (!state.draft) return;
        showInApp();
        if (usesSlots(state.draft)) renderSlots();
      }).catch(function () {});
  }

  function showInApp() {
    $('take-inapp').classList.toggle('hidden', !inAppCamera);
    $('inapp-hint').classList.toggle('hidden', !inAppCamera);
    $('inapp-hint').textContent = IN_APP_HINT + '.';
  }

  function shootInApp(name) {
    var draft = state.draft;
    SA.camera.open(name).then(function (file) {
      if (file && state.draft === draft) addPhotos([file], 'camera');
    });
  }

  /* Shared: readiness, preview, photos */

  /** What must be set before a photo, because it is burned into the stamp. */
  function missingForPhoto(draft) {
    draft = draft || state.draft;
    var missing = [];
    if (draft.kind === 'incident') {
      if (!draft.incidentType) missing.push('jenis kejadian');
      else if (draft.incidentType === SA.otherTypeOf(draft.team) && !draft.otherText.trim()) {
        missing.push('penjelasan ' + SA.otherTypeOf(draft.team));
      }
    }
    // Walkthrough: the KP and the condition are burned into the photo.
    if (draft.kind === 'wtkp') {
      if (!SA.isKpComplete(draft.kp)) missing.push('KP');
      if (draft.condition === SA.WT.CONDITION_OTHER && !String(draft.other).trim()) missing.push('kondisi lain');
    }
    // LDS: the time, segment and KP of the detection point are on the photo.
    if (draft.kind === 'lds') {
      if (!draft.ldsTime) missing.push('Jam');
      if (!draft.ldsSegment) missing.push('Segment');
      if (!SA.isKpComplete(draft.ldsKp)) missing.push('KP');
    }
    // Pukul, Dari and Menuju are burned into the access control photos.
    if (draft.kind === 'access') {
      if (!draft.direction) missing.push('arah barang');
      if (!draft.accessTime) missing.push('Pukul');
      if (!String(draft.from).trim()) missing.push('Dari');
      if (!String(draft.to).trim()) missing.push('Menuju');
      if (!draft.carriedBy) missing.push('dibawa dengan');          // decides the second photo: plate or carrier
    }
    // Who, which way, when and how are on a screening's photo
    if (draft.kind === 'body') {
      if (!draft.direction) missing.push('arah');
      if (!draft.category) missing.push('kategori');
      if (!(Number(draft.people) > 0)) missing.push('jumlah orang');
      if (!draft.bodyTime) missing.push('Pukul');
      if (!draft.method) missing.push('cara pemeriksaan');
    }
    if (draft.kind === 'vehicle') {
      if (!draft.direction) missing.push('arah');
      if (!String(draft.plate).trim()) missing.push('plat nomor');
      if (!draft.vehicleType) missing.push('jenis kendaraan');
      if (!draft.vehicleTime) missing.push('Pukul');
    }
    if (draft.kind === 'event' && !draft.eventType) missing.push('jenis kegiatan');
    if (draft.kind === 'social') {
      if (!draft.socialTime) missing.push('Pukul');
      if (!String(draft.place).trim()) missing.push('lokasi');
      if (!SA.patrolRecords.picked(draft.audience, draft.audienceOther).length) missing.push('sasaran');
      if (draft.socialKp && !SA.isKpComplete(draft.socialKp)) missing.push('KP lengkap');
    }
    if (draft.kind === 'close' && !draft.closeTime) missing.push('Pukul');
    // Manajemen: what the report is about is on the photo.
    if (draft.kind === 'giat' && !String(draft.supervisi).trim()) missing.push('supervisi');
    if (draft.kind === 'event' && !String(draft.what).trim()) missing.push(draft.team === 'mgmt' ? 'what' : 'kegiatan');
    if (draft.kind === 'pstart' && !/^\d+$/.test(String(draft.kmStart))) missing.push('KM awal');
    // Patrol: the area and what was checked are on the photo.
    if (draft.kind === 'patrol') {
      if (!draft.point && !String(draft.area).trim()) missing.push('Titik');
      if (!draft.skipped && !String(draft.check).trim()) missing.push('yang dicek');
    }
    // A skip or a missed hour (v65): its reason is printed and sealed on the photo, so it comes first (review
    // 2026-12-13: a photo taken before it said "Alasan:" and nothing more)
    if ((draft.kind === 'patrol' || draft.kind === 'wtkp') && draft.skipped) {
      if (!draft.skipReason) missing.push(draft.kind === 'wtkp' ? 'alasan tidak dapat dilalui' : 'alasan dilewati');
      if (!SA.realReason(draft.skipNote)) missing.push('keterangan kendala');
    }
    if (draft.kind === 'check' && draft.missed) {
      if (!draft.missedReason) missing.push('kendala');
      if (!SA.realReason(draft.missedNote)) missing.push('keterangan kendala');
    }
    return missing;
  }

  /** Akhir Shift: the photos taken at the end, without the start's. */
  function endPhotos() { return state.photos.filter(function (p) { return p.source !== 'start'; }).length; }

  /** What saving needs on top of that. photoRule says which reports require photos. */
  function missingForSave(draft) {
    var missing = missingForPhoto(draft);
    if (state.processing) missing.push('foto masih diproses');
    if (draft.kind === 'shift' && !draft.handover) missing.push('Jam serah terima');
    if (draft.kind === 'lds' && !/^\d+$/.test(String(draft.radius))) missing.push('radius penyisiran');
    if ((draft.kind === 'lds' && draft.result === 'found' && !String(draft.finding).trim()) ||
        (draft.kind === 'body' && draft.bodyResult === 'found' && !String(draft.bodyFinding).trim()) ||
        (draft.kind === 'vehicle' && draft.mirror === S.MIRROR_FOUND && !String(draft.vehicleFinding).trim())) {
      missing.push('keterangan temuan');
    }
    // Every finding says what was done about it (Pertagas: "Wajib diisi").
    if (SA.findings.is(draft) && !SA.findings.followUp(draft)) {
      missing.push(draft.kind === 'incident' ? 'Tindakan' : 'tindak lanjut');
    }
    if (draft.kind === 'close' && !String(draft.followUp).trim()) missing.push('tindak lanjut');
    if (draft.kind === 'patrol' && draft.patrolResult === 'found' && !String(draft.patrolFinding).trim()) {
      missing.push('keterangan temuan');
    }
    if (draft.kind === 'patrol' && draft.point && !draft.skipped && !draft.facility) missing.push('kondisi fasilitas');
    // A skip's or a missed hour's reason and note: asked in missingForPhoto, which this list starts from
    if (draft.kind === 'wtkp' && !draft.skipped && SA.wtRecords.gap(draft, state.sessionRecords)) {
      missing.push('KP berurutan (paling jauh ' + W.KP_STEP_MAX + ' m dari KP terakhir) atau lewati');
    }
    if (draft.kind === 'patrol') {
      // A listed point typed under "Lainnya" is still that point: it waits for its turn too (v65)
      var open = SA.patrolRecords.allowed(draft.patrolId, state.sessionRecords, draft.shiftDate);
      var named = SA.patrolPointName(draft.point || draft.area).toLowerCase();
      var listed = SA.patrolPoints(draft.patrolId, draft.shiftDate).filter(function (p) {
        return p.name.toLowerCase() === named;
      })[0];
      if (open && listed && open.names.indexOf(listed.name) === -1) {
        missing.push('urutan titik (berikutnya ' + open.names.join(' / ') + ')');
      }
    }
    if (draft.kind === 'office' && !/^\d+$/.test(String(draft.visitors))) missing.push('jumlah tamu');
    if (draft.kind === 'giat') {
      if (!String(draft.lokasi).trim()) missing.push('lokasi');
      if (!(draft.entries || []).some(function (e) { return String(e.text || '').trim(); })) {
        missing.push('kegiatan supervisi');
      }
      (draft.personilGroups || []).forEach(function (g) {
        if (String(g.place || '').trim() && !(g.picked || []).length && !SA.mgmtRecords.lines(g.extra).length) {
          missing.push('nama personil ' + String(g.place).trim());
        }
      });
    }
    if (draft.kind === 'event') {
      if (!draft.timeStart) missing.push('pukul');
      if (draft.team === 'mgmt' && !String(draft.where).trim()) missing.push('where');
    }
    if ((draft.kind === 'giat' || draft.kind === 'event') && draft.timeMode === 'range' && draft.timeStart &&
        !draft.timeEnd) {
      missing.push('sampai jam');
    }
    if (draft.team === 'mgmt' && draft.kind === 'incident' && !draft.zone) missing.push('area');
    if (draft.kind === 'pend') {
      if (!draft.nextOfficers.length) missing.push('shift lanjut');
      if (!String(draft.kmEnd).trim()) missing.push('KM akhir');
      else if (String(draft.kmStart).trim() && SA.patrolRecords.distance(draft) === null) {
        missing.push('KM akhir lebih kecil dari KM awal');
      }
      var unexplained = draft.points.filter(function (p) {
        var why = draft.reasons[p.name];
        return !SA.patrolRecords.done(p) && !(SA.rulesOn(draft) ? SA.realReason(why) : String(why || '').trim());
      }).length;
      // "-", "." or "ok" is not a reason (Billy, 2026-12-12): at least a few letters that say why
      if (unexplained) missing.push('justifikasi ' + unexplained + ' titik yang belum dicek (tulis alasannya, bukan "-")');
    }
    var rule = photoRule(draft);
    // Akhir Shift: the KM awal photo comes along by itself; the KM akhir one is taken here (Billy, 2026-12-16)
    var own = draft.kind === 'pend' ? endPhotos() : state.photos.length;
    if (!usesSlots(draft) && rule.required && own < rule.required) {
      missing.push(draft.kind === 'pend' ? 'foto KM akhir' : 'foto (' + (rule.required - own) + ' lagi)');
    }
    if (draft.kind === 'access') {
      var goods = filledItems(draft);
      // The goods and the manifest are optional (v76); a goods line that was begun is finished
      if (goods.some(function (i) { return !String(i.name).trim(); })) missing.push('nama barang');
      if (goods.some(function (i) { return !String(i.qty).trim(); })) missing.push('jumlah barang');
      if (draft.carriedBy === 'Kendaraan' && !String(draft.plate).trim()) missing.push('plat nomor');
      if (!String(draft.carrier).trim()) missing.push('nama pembawa');
      if (!String(draft.approvedBy).trim()) missing.push('ACC oleh');
    }
    if (draft.kind === 'body') {
      var named = SA.secRecords.lines(draft.names).length;
      if (namesNeeded(draft) && !named) missing.push('nama');
      if (named > Number(draft.people)) missing.push('jumlah orang (kurang dari ' + named + ' nama)');
      if (purposeNeeded(draft) && !String(draft.purpose).trim()) missing.push('keperluan');
    }
    if (draft.kind === 'vehicle') {
      if (!String(draft.driver).trim()) missing.push('nama pengemudi');
      if (draft.direction === 'Masuk' && !String(draft.purpose).trim()) missing.push('keperluan');
      if (!draft.mirror) missing.push('hasil mirror');
      if (draft.mirror === S.MIRROR_NOT_DONE && (!draft.mirrorReason ||
          (draft.mirrorReason === 'Lainnya' && !SA.realReason(draft.mirrorNote)))) missing.push('alasan tanpa mirror');
    }
    if (draft.kind === 'event' && draft.team === 'security' && SA.EVENTS_WITH_GUESTS.indexOf(draft.eventType) !== -1 &&
        !SA.mgmtRecords.attendees(draft)) missing.push('yang hadir');
    if (draft.kind === 'social') {
      if (!(Number(draft.people) > 0)) missing.push('jumlah orang');
      if (!SA.patrolRecords.picked(draft.topics, draft.topicOther).length) missing.push('materi');
      if (!String(draft.response).trim()) missing.push('tanggapan');
    }
    if (usesSlots(draft)) {
      slotNames(draft).forEach(function (name, slot) {
        // A WT slot holds one photo, and it must be of what the slot is called now
        if (name && slotNeeded(draft, slot) && !photosInSlot(slot, draft).some(function (p) { return photoFits(p, name); })) {
          missing.push('foto ' + name);
        }
      });
    }
    return missing;
  }

  /** Of a report, or of a convoy: a list with a report per car. */
  function captionOf(records) {
    var list = [].concat(records);
    return list.length > 1 ? SA.secCaption.convoy(list) : moduleOf(list[0].team).caption(list[0]);
  }

  /**
   * How many photos each report takes.
   *   min-max   the suggestion shown on the form
   *   required  saving waits for at least this many (0 = never required)
   *   cap       the most the form accepts
   * Security's check, incident and shift are suggestions only; Access Control
   * (named slots: the plate or carrier, v76), a WT KP (exactly 3, plus one per asset Rusak or Hilang)
   * and LDS (at least 4) are required.
   */
  function photoRule(draft) {
    var kind = draft.kind;
    if (kind === 'access' || kind === 'vehicle') {
      var slots = slotOrder(draft);
      var needed = slots.filter(function (i) { return slotNeeded(draft, i); }).length;
      return { min: needed, max: slots.length, required: needed, cap: S.PHOTOS_PER_REPORT };
    }
    if (kind === 'pstart') return { min: 1, max: 1, required: 1, cap: 2 };   // the speedometer
    if (kind === 'wtkp') {
      var n = 3 + damagedCount(damagedAssets(draft));
      return { min: n, max: n, required: n, cap: n };
    }
    if (kind === 'lds') return { min: 5, max: 6, required: 4, cap: S.MAX_PHOTOS };
    // A skipped point (v65), a missed hourly check (v65): the photo of what stopped them is the evidence
    if ((kind === 'patrol' && draft.skipped) || (kind === 'check' && draft.missed)) {
      return { min: 1, max: 2, required: 1, cap: 2 };
    }
    var hint = S.photoHint[kind];
    // No patrol report and no hourly check without a photo (Billy, 2026-12-16: some went out by a slip of the finger)
    if (draft.team === 'patrol' || kind === 'check') return { min: hint.min, max: hint.max, required: 1, cap: S.MAX_PHOTOS };
    return { min: hint.min, max: hint.max, required: 0, cap: S.MAX_PHOTOS };
  }

  /** WT: the assets counted Rusak or Hilang on this KP, [{label, n}] -- each
      one of them needs a photo of its condition on top of the KP's three: two
      broken warning signs, two photos (Billy, 2026-10-22). */
  function damagedAssets(draft) {
    var counts = SA.wtAssetCounts(draft);
    return W.assets.map(function (a) {
      var c = counts[a.key] || {};
      return { label: a.label, n: (c.Rusak || 0) + (c.Hilang || 0) };
    }).filter(function (d) { return d.n; });
  }

  function damagedCount(damaged) {
    return damaged.reduce(function (sum, d) { return sum + d.n; }, 0);
  }

  /* Per team: how a report is captioned, named, stamped, sealed and exported. */
  var MODULES = {
    security: {
      caption: function (r) {
        return r.kind === 'check' ? SA.secCaption.check(r)
          : r.kind === 'incident' ? SA.secCaption.incident(r)
          : r.kind === 'access' ? SA.secCaption.access(r)
          : r.kind === 'body' ? SA.secCaption.body(r)
          : r.kind === 'vehicle' ? SA.secCaption.vehicle(r)
          : r.kind === 'event' ? SA.secCaption.event(r)
          : r.kind === 'close' ? SA.secCaption.close(r)
          : SA.secCaption.shift(r);
      },
      label: function (r) { return SA.secRecords.label(r); },
      stamp: function (d) { return SA.secRecords.stampLines(d); },
      seal: function (d, t, f) { return SA.secRecords.sealFacts(d, t, f); },
      sealPrefix: 'SEC',
      badge: function (d) { return badgeOf(d.post); },
      fallback: function (d) { return 'SECURITY OFFICER\n' + d.post; },
      sheets: function (rs) { return SA.secRecords.sheets(rs); },
      fileLabel: function (r) { return 'SEC ' + r.post + ' ' + SA.secRecords.label(r); },
      exportName: function (rs) {
        return 'SECURITY_' + filePost(state.session ? state.session.post : rs[0].post);
      },
      where: function (r) { return r.post; },
      prefKey: 'session',
      valid: function (s) { return !!(s && s.post); },
      sessionBadge: function (s) { return badgeOf(s.post); },
      // A shift past its end only warns (the handover may still be owed).
      fresh: function () { return true; },
      home: function () { renderMain(); show('main'); },
      setup: function () { openSetup(); },
      draft: secDraft,
      recordBase: function (draft, now, session) {
        return {
          team: 'security', kind: draft.kind, sessionId: session.id,
          date: draft.kind === 'access' ? typedTimeDate(draft.accessTime, now)
            : draft.kind === 'body' ? typedTimeDate(draft.bodyTime, now)
            : draft.kind === 'vehicle' ? typedTimeDate(draft.vehicleTime, now)
            : draft.kind === 'close' ? typedTimeDate(draft.closeTime, now)
            : SA.dateOf(now),
          time: SA.timeOf(now), timestamp: SA.timestampOf(now),
          post: draft.post, zone: (SA.postByName(draft.post) || {}).zone || '',
          shift: draft.shift, shiftDate: draft.shiftDate,
          officers: draft.officers.slice(), bko: (draft.bko || '').trim(), reporter: draft.reporter
        };
      },
      summary: function (c, n) {
        return n + ' laporan: ' + (c.check || 0) + ' pengecekan, ' + (c.incident || 0) + ' kejadian, ' +
          (c.body || 0) + ' screening personil, ' + (c.access || 0) + ' barang, ' + (c.vehicle || 0) + ' kendaraan, ' +
          (c.event ? c.event + ' giat/MWT/visit, ' : '') +
          (c.shift || 0) + ' shift' + (c.close ? ', ' + c.close + ' update temuan' : '') + '.';
      }
    },
    office: {
      caption: function (r) { return SA.officeRecords.caption(r); },
      label: function (r) { return SA.officeRecords.label(r); },
      stamp: function (d) { return SA.officeRecords.stampLines(d); },
      seal: function (d, t, f) { return SA.officeRecords.sealFacts(d, t, f); },
      sealPrefix: 'OFF',
      badge: function (d) { return badgeOf(d.post); },
      fallback: function (d) { return 'SECURITY PERKANTORAN\n' + d.post; },
      sheets: function (rs) { return SA.officeRecords.sheets(rs); },
      fileLabel: function (r) { return 'SECWAN ' + r.post + ' ' + SA.officeRecords.label(r); },
      exportName: function (rs) {
        var s = state.sessions.office;
        return 'SECWAN_' + filePost(s ? s.post : rs[0].post);
      },
      where: function (r) { return r.post; },
      prefKey: 'officeSession',
      // Written over the whole shift and sent at its end: kept until Simpan.
      keep: { office: ['situation', 'visitorsAdjust'] },
      valid: function (s) { return !!(s && s.post && s.officers && s.officers.length); },
      sessionBadge: function (s) { return badgeOf(s.post); },
      // One officer's day: another day means the start screen again.
      fresh: function (s) { return s.date === SA.dateOf(new Date()); },
      home: function () { renderOfficeMain(); show('o-main'); },
      setup: function () { openOfficeSetup(); },
      draft: function (kind, session, now, hour, ref) { return officeDraft(kind, session, now, ref); },
      recordBase: function (draft, now, session) {
        return {
          team: 'office', kind: draft.kind, sessionId: session.id,
          date: SA.dateOf(now), time: SA.timeOf(now), timestamp: SA.timestampOf(now),
          post: draft.post, zone: draft.zone, shift: draft.shift, shiftDate: draft.shiftDate,
          officers: draft.officers.slice(), reporter: draft.reporter
        };
      },
      summary: function (c, n) { return n + ' laporan harian.'; }
    },
    mgmt: {
      caption: function (r) { return SA.mgmtRecords.caption(r); },
      label: function (r) { return SA.mgmtRecords.label(r); },
      stamp: function (d) { return SA.mgmtRecords.stampLines(d); },
      seal: function (d, t, f) { return SA.mgmtRecords.sealFacts(d, t, f); },
      sealPrefix: 'MGT',
      // No per-unit badge yet: the Prabhu logo in the corner.
      badge: function () { return SA.EXCEL_LOGO; },
      fallback: function (d) { return 'MANAJEMEN\n' + d.unit; },
      sheets: function (rs) { return SA.mgmtRecords.sheets(rs); },
      fileLabel: function (r) { return 'MGT ' + r.unit + ' ' + SA.mgmtRecords.label(r); },
      exportName: function (rs) {
        var s = state.sessions.mgmt;
        return 'MANAJEMEN_' + SA.fileSafe(s ? s.unit : rs[0].unit).replace(/_/g, '');
      },
      where: function (r) { return r.unit; },
      prefKey: 'mgmtSession',
      // Written after the work is done, often over a few sittings: kept until Simpan.
      // An incident is sent at once, like every team's: not kept.
      keep: {
        giat: ['timeMode', 'timeStart', 'timeEnd', 'supervisi', 'lokasi', 'personilGroups', 'entries', 'temuan',
          'eventNote', 'aght', 'kendala'],
        event: ['eventType', 'timeMode', 'timeStart', 'timeEnd', 'where', 'what', 'why', 'closing', 'demikian', 'groups', 'steps']
      },
      valid: function (s) { return !!(s && s.unit && s.officers && s.officers.length); },
      sessionBadge: function () { return SA.EXCEL_LOGO; },
      fresh: function (s) { return s.date === SA.dateOf(new Date()); },
      home: function () { renderMgmtMain(); show('m-main'); },
      setup: function () { openMgmtSetup(); },
      draft: function (kind, session, now, hour, ref) { return mgmtDraft(kind, session, now, ref); },
      recordBase: function (draft, now, session) {
        return {
          team: 'mgmt', kind: draft.kind, sessionId: session.id,
          date: draft.kind === 'close' ? typedTimeDate(draft.closeTime, now) : draft.date,
          time: SA.timeOf(now), timestamp: SA.timestampOf(now),
          unit: draft.unit, zone: draft.zone, officers: draft.officers.slice(), reporter: draft.reporter
        };
      },
      summary: function (c, n) {
        return n + ' laporan: ' + (c.giat || 0) + ' giat, ' + (c.event || 0) + ' kegiatan' +
          (c.incident ? ', ' + c.incident + ' kejadian' : '') + (c.close ? ', ' + c.close + ' update temuan' : '') + '.';
      }
    },
    patrol: {
      caption: function (r) { return SA.patrolRecords.caption(r); },
      label: function (r) { return SA.patrolRecords.label(r); },
      stamp: function (d) { return SA.patrolRecords.stampLines(d); },
      seal: function (d, t, f) { return SA.patrolRecords.sealFacts(d, t, f); },
      sealPrefix: 'PAT',
      badge: function (d) { return SA.patrolBadge(d.patrolId); },
      fallback: function (d) { return 'SECURITY PATROL\n' + d.patrolId; },
      sheets: function (rs) { return SA.patrolRecords.sheets(rs); },
      fileLabel: function (r) { return r.patrolId + ' ' + SA.patrolRecords.label(r); },
      exportName: function (rs) {
        var s = state.sessions.patrol;
        return SA.fileSafe(s ? s.patrolId : rs[0].patrolId);
      },
      where: function (r) { return SA.patrolRecords.teamLabel(r); },
      prefKey: 'patrolSession',
      valid: function (s) { return !!(s && s.patrolId); },
      // A shift saved before a patrol's segments changed (v28: Patrol 6 and 8
      // had swapped zones) takes the patrol's current segments and area.
      refresh: function (s) {
        var u = SA.patrolUnit(s.patrolId);
        if (!u || (u.segments === s.segments && u.area === s.zone)) return false;
        s.segments = u.segments;
        s.zone = u.area;
        return true;
      },
      sessionBadge: function (s) { return SA.patrolBadge(s.patrolId); },
      // Like Security: a shift past its end only warns.
      fresh: function () { return true; },
      home: function () { renderPatrolMain(); show('p-main'); },
      setup: function () { openPatrolSetup(); },
      draft: function (kind, session, now, hour, ref) { return patrolDraft(kind, session, now, ref); },
      recordBase: function (draft, now, session) {
        return {
          team: 'patrol', kind: draft.kind, sessionId: session.id,
          date: draft.kind === 'lds' ? typedTimeDate(draft.ldsTime, now)
            : draft.kind === 'social' ? typedTimeDate(draft.socialTime, now)
            : draft.kind === 'close' ? typedTimeDate(draft.closeTime, now)
            : SA.dateOf(now),
          time: SA.timeOf(now), timestamp: SA.timestampOf(now),
          patrolId: draft.patrolId, zone: draft.zone, segments: draft.segments,
          shift: draft.shift, shiftDate: draft.shiftDate,
          officers: draft.officers.slice(), tni: (draft.tni || '').trim(), vehicle: draft.vehicle,
          reporter: draft.reporter
        };
      },
      summary: function (c, n) {
        return n + ' laporan: ' + (c.patrol || 0) + ' guard tour, ' + (c.incident || 0) + ' kejadian, ' +
          (c.lds || 0) + ' LDS, ' + (c.social ? c.social + ' sosialisasi, ' : '') + (c.pend || 0) + ' akhir shift' +
          (c.close ? ', ' + c.close + ' update temuan' : '') + '.';
      }
    },
    walkthrough: {
      caption: function (r) { return SA.wtRecords.caption(r); },
      label: function (r) { return SA.wtRecords.label(r); },
      stamp: function (d) { return SA.wtRecords.stampLines(d); },
      seal: function (d, t, f) { return SA.wtRecords.sealFacts(d, t, f); },
      sealPrefix: 'WT',
      badge: function (d) { return SA.wtBadge(d.teamNo); },
      fallback: function (d) { return 'TEAM WALKTHROUGH\nTIM ' + d.teamNo; },
      sheets: function (rs) { return SA.wtRecords.sheets(rs); },
      fileLabel: function (r) { return 'WT T' + r.teamNo + ' ' + SA.wtRecords.label(r); },
      exportName: function (rs) {
        return 'WT_TIM' + (state.wtSession ? state.wtSession.teamNo : rs[0].teamNo);
      },
      where: function (r) { return 'Tim WT ' + r.teamNo; },
      prefKey: 'wtSession',
      valid: function (s) { return !!(s && s.teamNo); },
      sessionBadge: function (s) { return SA.wtBadge(s.teamNo); },
      // A WT day is one calendar day: another day means a new start screen.
      fresh: function (s) { return s.date === SA.dateOf(new Date()); },
      home: function () { renderWtMain(); show('wt-main'); },
      setup: function () { openWtSetup(); },
      draft: function (kind, session, now, hour, ref) { return wtDraft(kind, session, now, ref); },
      recordBase: function (draft, now, session) {
        return {
          team: 'walkthrough', kind: draft.kind, sessionId: session.id,
          // An LDS is dated by its Jam, like Access Control by its Pukul.
          date: draft.kind === 'lds' ? typedTimeDate(draft.ldsTime, now)
            : draft.kind === 'close' ? typedTimeDate(draft.closeTime, now)
            : SA.dateOf(now),
          time: SA.timeOf(now), timestamp: SA.timestampOf(now),
          teamNo: draft.teamNo, zone: draft.zone, routeId: draft.routeId,
          officers: draft.officers.slice(), reporter: draft.reporter
        };
      },
      summary: function (c, n) {
        return n + ' laporan: ' + (c.wtkp || 0) + ' KP, ' + (c.lds || 0) + ' LDS, ' + (c.incident || 0) + ' kejadian' +
          (c.close ? ', ' + c.close + ' update temuan' : '') + '.';
      }
    }
  };

  function moduleOf(team) { return MODULES[team] || MODULES.security; }

  function updateReport() {
    var draft = state.draft;
    if (!draft) return;
    var rule = photoRule(draft);
    var taken = state.photos.length;
    var full = taken >= rule.cap;
    var missing = blocksPhoto();
    var damaged = draft.kind === 'wtkp' ? damagedAssets(draft) : [];

    $('photos-label').textContent = 'Foto · ' + taken;
    $('photos-hint').textContent = draft.kind === 'pend'
      ? 'wajib foto KM akhir' + (taken > endPhotos() ? ' · foto KM awal sudah ikut' : '')
      : !rule.required ? 'disarankan ' + rule.min + '–' + rule.max
      : damaged.length ? 'wajib 3 + ' + damagedCount(damaged) + ' foto aset rusak/hilang (' +
        damaged.map(function (d) { return d.label + ' ' + d.n; }).join(', ') + ')'
      : rule.required === rule.max ? 'wajib ' + rule.required
      : 'wajib min. ' + rule.required + ' · disarankan ' + rule.min + '–' + rule.max;
    $('take-photo').disabled = full || missing.length > 0;
    $('pick-gallery').disabled = full || missing.length > 0;
    $('take-inapp').disabled = full || missing.length > 0;
    $('photo-blocker').textContent = full
      ? 'Sudah ' + rule.cap + ' foto — batas maksimum.'
      : missing.length ? 'Isi dulu: ' + missing.join(', ') + '.' : '';

    /* Where photoRule requires none, the photo count is a suggestion, never a gate: a guard who has none, or
       wants more, still sends. Only what the report cannot be written without
       blocks saving -- and for access control that includes the photo of the plate. */
    var saveMissing = missingAll();
    renderCars();
    $('r-save').disabled = saveMissing.length > 0 || state.saving;
    $('r-blocker').textContent = saveMissing.length ? 'Isi dulu: ' + saveMissing.join(', ') + '.'
      : !rule.required && !taken ? 'Belum ada foto — tetap bisa dikirim.'
      : taken < rule.min
        ? taken + ' foto, disarankan ' + rule.min + '–' + rule.max + ' — tetap bisa dikirim.'
      : '';

    showFindingFields();
    $('r-preview').textContent = captionOf(carsOf(draft).map(function (d) {
      return Object.assign({}, d, { photos: photosOfCar(state.photos, d) });
    }));
    saveKept();
    saveForm();
    renderStaleWarning();
  }

  /* ── GPS ────────────────────────────────────────────────────────────── */

  function renderGps() {
    var gps = state.gps;
    // The same panel sits on both main screens: Security's and Walkthrough's.
    ['', 'wt-', 'p-', 'o-', 'm-'].forEach(function (prefix) {
      $(prefix + 'gps').className = 'gps-pill ' +
        (gps.state === 'ok' ? 'ok' : gps.state === 'denied' ? 'denied' : 'waiting');
      if (gps.state === 'ok') {
        $(prefix + 'gps-status').textContent = 'GPS terkunci · ±' + Math.round(gps.accuracy) + ' m';
        $(prefix + 'gps-detail').textContent = gps.latitude.toFixed(6) + ', ' + gps.longitude.toFixed(6);
      } else {
        $(prefix + 'gps-status').textContent = gps.state === 'denied' ? 'Akses lokasi ditolak'
          : gps.state === 'unsupported' ? 'Perangkat ini tidak punya GPS'
          : 'Menunggu sinyal GPS…';
        $(prefix + 'gps-detail').textContent = gps.state === 'denied'
          ? 'Aktifkan lewat Pengaturan. Foto tetap bisa diambil, tanpa koordinat.'
          : 'Foto tetap bisa diambil.';
      }
    });
  }

  /* ── Photographs ────────────────────────────────────────────────────── */

  function overlaySignature() {
    return moduleOf(state.draft.team).stamp(state.draft).join('|');
  }

  $('take-photo').addEventListener('click', function () {
    if (this.disabled) return;
    saveForm(true);          // the camera is where Android most often ends the app
    $('camera-input').click();
  });
  $('take-inapp').addEventListener('click', function () {
    if (this.disabled) return;
    saveForm(true);
    shootInApp('Ambil foto');
  });
  $('pick-gallery').addEventListener('click', function () {
    if (this.disabled) return;
    saveForm(true);
    $('gallery-input').click();
  });

  function addressFor(latitude, longitude) {
    var key = latitude.toFixed(4) + ',' + longitude.toFixed(4);
    if (addressCache[key]) return Promise.resolve(addressCache[key]);
    if (!navigator.onLine) return Promise.resolve(null);
    return Promise.race([
      SA.geo.reverse(latitude, longitude),
      new Promise(function (resolve) { setTimeout(function () { resolve(null); }, 5000); })
    ]).then(function (address) {
      if (address) addressCache[key] = address;
      return address;
    });
  }

  $('camera-input').addEventListener('change', function () {
    var file = this.files && this.files[0];
    this.value = '';
    if (file) addPhotos([file], 'camera');
  });

  $('gallery-input').addEventListener('change', function () {
    var files = Array.prototype.slice.call(this.files || []);
    this.value = '';
    if (files.length && state.draft && SA.galleryOn(state.draft)) addPhotos(files, 'gallery');
  });

  /* One at a time: several full-size decodes at once is how a mid-range phone
     ends up reloading the tab. */
  function addPhotos(files, source) {
    // A picker that returns after its report was saved or left: nothing to add to.
    if (!state.draft) return;
    if (usesSlots(state.draft)) {
      if (pendingSlot == null) return;
      var slot = pendingSlot;
      pendingSlot = null;
      toast('Memproses foto…');
      addOnePhoto(files[0], source, slot).then(function () {
        renderPhotoStrip();
        updateReport();
      }).catch(function (error) {
        renderPhotoStrip();
        updateReport();
        toast(error.message || 'Foto gagal diproses.');
      });
      return;
    }
    var room = photoRule(state.draft).cap - state.photos.length;
    if (room <= 0) return;
    var queue = files.slice(0, room);
    toast('Memproses foto…');
    queue.reduce(function (chain, file) {
      return chain.then(function () { return addOnePhoto(file, source); });
    }, Promise.resolve()).then(function () {
      renderPhotoStrip();
      updateReport();
      if (files.length > queue.length) toast('Hanya ' + queue.length + ' foto yang muat.');
    }).catch(function (error) {
      renderPhotoStrip();
      updateReport();
      toast(error.message || 'Foto gagal diproses.');
    });
  }

  /** How old a camera picture may be when it arrives: the camera app's own review screen included. */
  var PHOTO_MAX_AGE = 5 * 60 * 1000;

  function addOnePhoto(file, source, slot) {
    var draft = state.draft;
    var car = draft.carKey || 0;         // whose photo it is, whichever car is on screen by the time it is ready
    function ofCar() { return carsOf(draft).filter(function (d) { return (d.carKey || 0) === car; })[0]; }
    var fromGallery = source === 'gallery';
    state.processing += 1;
    function finished() { state.processing = Math.max(0, state.processing - 1); }
    updateReport();              // Save greys out while the photo is stamped

    return SA.exif.read(file).catch(function () { return null; }).then(function (exif) {
      /* Camera only (v65): a few phone browsers still offer their gallery when asked for the camera. A
         picture made more than PHOTO_MAX_AGE ago is not one taken now, for this report. */
      if (!fromGallery && SA.rulesOn(draft)) {
        var made = (exif && exif.takenAt) || (file.lastModified ? new Date(file.lastModified) : null);
        if (made && Date.now() - made.getTime() > PHOTO_MAX_AGE) {
          throw new Error('Foto ini diambil pukul ' + hhmm(made) + ', bukan sekarang. ' + (SA.galleryOn(draft)
            ? 'Untuk foto yang sudah ada, pakai tombol Galeri.'
            : 'Ambil foto baru langsung dengan kamera — foto dari galeri tidak diterima.'));
        }
      }
      var fix = null;
      var captured;
      if (fromGallery) {
        /* Never the phone's current place or clock on a gallery picture. Nor the file's date (v73): WhatsApp
           strips the photo's own time, and the file's is when it was saved. No time of its own: none printed. */
        if (exif && exif.latitude != null) fix = { latitude: exif.latitude, longitude: exif.longitude };
        captured = (exif && exif.takenAt) || null;
      } else {
        if (state.gps.state === 'ok') fix = { latitude: state.gps.latitude, longitude: state.gps.longitude };
        captured = new Date();
      }
      var timestamp = captured ? SA.timestampOf(captured) : '';

      return (fix ? addressFor(fix.latitude, fix.longitude) : Promise.resolve(null)).then(function (address) {
        if (address) state.lastAddress = address;
        var module = moduleOf(draft.team);
        var view = ofCar();
        if (!view) return;                // its car was taken out of the convoy meanwhile
        var facts = module.seal(view, timestamp, fix);
        // Which of the access-control photos this is: stamped and sealed.
        var subject = slot != null ? slotNames(view)[slot] || '' : '';
        if (subject) facts.push(subject);
        if (fromGallery) facts.push('GALERI');
        // Read here together: the form is being filled in meanwhile (v76), and the seal, the text and the signature
        // must be of the same moment
        var said = module.stamp(view);
        var signature = said.join('|');

        return SA.seal.compute(file, facts).then(function (seal) {
          var lines = said.concat([
            subject ? 'Foto: ' + subject : '',
            !fromGallery ? timestamp
              : timestamp ? timestamp + ' · Dari galeri' : 'Dari galeri, waktu foto tidak diketahui',
            fix ? 'Lat: ' + fix.latitude.toFixed(6) + ', Long: ' + fix.longitude.toFixed(6) : '',
            SA.geo.addressText(address)
          ]);
          return SA.photo.process(file, {
            keepClean: photoFirst(draft) && !fromGallery,
            lines: lines,
            timestamp: timestamp,
            seal: seal,
            sealPrefix: module.sealPrefix,
            badge: module.badge(draft),
            fallback: module.fallback(draft)
          }).then(function (processed) {
            /* The guard may have left this report while the photo was being
               stamped. Its stamp and seal belong to that report, so it must not
               land in whichever one is on screen now. */
            if (state.draft !== draft || !ofCar()) return;
            if (slot != null && manyPerSlot(draft)) {
              if (state.photos.length >= S.PHOTOS_PER_REPORT) return;
              processed.slot = slot;
              processed.car = car;
            } else if (slot != null) {
              // A new picture for a slot replaces the old one.
              releasePhotoUrls(state.photos.filter(function (p) { return p.slot === slot; }));
              state.photos = state.photos.filter(function (p) { return p.slot !== slot; });
              processed.slot = slot;
            } else if (state.photos.length >= photoRule(draft).cap) {
              return;
            }
            processed.signature = signature;
            processed.subject = subject;
            processed.source = source;
            processed.latitude = fix ? fix.latitude : null;
            processed.longitude = fix ? fix.longitude : null;
            processed.takenAt = timestamp;
            if (processed.clean) {
              processed.address = SA.geo.addressText(address);
              processed.facts = facts.join('|');
            }
            processed.sealCode = seal.code;
            processed.sealDigest = seal.digest;
            processed.sealAlgo = seal.algo;
            state.photos.push(processed);
          });
        });
      });
    }).then(function () { finished(); }, function (error) { finished(); throw error; });
  }

  /**
   * The photos of a Security Officer report, stamped with the form as it is now saved (v76). Only what the form says
   * is new: the time, the coordinates and the address are the ones of the moment the photo was taken. One at a time,
   * for the phone's memory; a photo whose text is already right is left alone.
   */
  function stampAgain(whole, photos) {
    var module = moduleOf(whole.team);
    var cars = carsOf(whole);
    return photos.reduce(function (chain, photo) {
      return chain.then(function () {
        var draft = cars.filter(function (d) { return (d.carKey || 0) === (photo.car || 0); })[0];
        if (!photo.clean || !draft) return;
        var signature = module.stamp(draft).join('|');
        var subject = photo.slot == null ? '' : slotNames(draft)[photo.slot] || '';
        if (photo.slot != null && (!subject || !photoFits(photo, subject))) return;       // not part of this report
        var fix = photo.latitude == null ? null : { latitude: photo.latitude, longitude: photo.longitude };
        var facts = module.seal(draft, photo.takenAt, fix);
        if (subject) facts.push(subject);
        // The facts too: a long reason is cut on the photo but sealed whole
        if (photo.signature === signature && photo.facts === facts.join('|')) return;
        return SA.seal.compute(photo.clean, facts).then(function (seal) {
          return SA.photo.process(photo.clean, {
            lines: module.stamp(draft).concat([
              subject ? 'Foto: ' + subject : '', photo.takenAt,
              fix ? 'Lat: ' + fix.latitude.toFixed(6) + ', Long: ' + fix.longitude.toFixed(6) : '', photo.address || ''
            ]),
            timestamp: photo.takenAt, seal: seal, sealPrefix: module.sealPrefix,
            badge: module.badge(draft), fallback: module.fallback(draft)
          }).then(function (made) {
            photo.blob = made.blob;
            photo.width = made.width;
            photo.height = made.height;
            photo.signature = signature;
            photo.facts = facts.join('|');
            photo.subject = subject;
            photo.sealCode = seal.code;
            photo.sealDigest = seal.digest;
            photo.sealAlgo = seal.algo;
          });
        });
      });
    }, Promise.resolve());
  }

  var stripUrls = [];
  function renderPhotoStrip() {
    if (state.draft && usesSlots(state.draft)) { renderSlots(); return; }
    stripUrls.forEach(URL.revokeObjectURL);
    stripUrls = [];
    var strip = $('photo-strip');
    strip.innerHTML = '';
    state.photos.forEach(function (photo, index) {
      var cell = document.createElement('div');
      cell.className = 'shot';
      var image = document.createElement('img');
      var url = URL.createObjectURL(photo.thumb);
      stripUrls.push(url);
      image.src = url;
      image.alt = '';
      cell.appendChild(image);
      if (photo.source === 'gallery') {
        var tag = document.createElement('span');
        tag.className = 'shot-tag';
        tag.textContent = !photo.takenAt ? 'galeri · tanpa waktu' : photo.latitude == null ? 'galeri · tanpa GPS' : 'galeri';
        cell.appendChild(tag);
      }
      var remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'shot-remove';
      remove.textContent = '×';
      remove.setAttribute('aria-label', 'Hapus');
      remove.addEventListener('click', function () {
        state.photos.splice(index, 1);
        renderPhotoStrip();
        updateReport();
      });
      cell.appendChild(remove);
      strip.appendChild(cell);
    });
    renderStaleWarning();
  }

  function renderStaleWarning() {
    if (!state.draft) return;
    // Access control marks a stale photo on its own slot row.
    if (usesSlots(state.draft)) { renderSlots(); return; }
    var current = overlaySignature();
    var cells = $('photo-strip').children;
    var stale = false;
    state.photos.forEach(function (photo, index) {
      var outdated = !photo.clean && photo.signature !== current;      // a clean copy is stamped again at Simpan
      if (outdated) stale = true;
      if (cells[index]) cells[index].classList.toggle('stale', outdated);
    });
    $('photo-warn').textContent = stale
      ? 'Ada data yang berubah setelah foto diambil. Tulisan di foto masih yang lama — ambil ulang bila penting.'
      : '';
    $('photo-warn').classList.toggle('hidden', !stale);
  }

  /* ── Saving ─────────────────────────────────────────────────────────── */

  function lockForm(on) { $('screen-report').inert = on; }

  /** The report as it is stored, from the form (or one car of it) and its photos. */
  function recordOf(draft, photos, now) {
    // A shift report's A and B are read again at the moment of saving, so a
    // check sent while this screen was open is not missed.
    if (draft.kind === 'shift') {
      draft.checkLines = checkLines(draft, now);
      draft.incidentSummary = incidentSummary();
    }

    var record = moduleOf(draft.team).recordBase(draft, now, draft.session || state.sessions[draft.team]);
    // Slot photos are filed in the order shown: manifest, plate, goods; the KP's three, then each damaged asset.
    // A WT photo whose asset is no longer counted is left out (v65).
    var names = usesSlots(draft) ? slotNames(draft) : null;
    var order = names && slotOrder(draft);
    record.photos = photos.filter(function (p) {
      return !names || (p.slot != null && names[p.slot] && photoFits(p, names[p.slot]));
    }).sort(function (a, b) {
        if (a.slot == null || b.slot == null || !order) return 0;
        return order.indexOf(a.slot) - order.indexOf(b.slot);
      }).map(function (p) {
        return {
          blob: p.blob, thumb: p.thumb, width: p.width, height: p.height,
          latitude: p.latitude, longitude: p.longitude, source: p.source,
          takenAt: p.takenAt, sealCode: p.sealCode, sealDigest: p.sealDigest, sealAlgo: p.sealAlgo,
          slot: p.slot == null ? null : p.slot, subject: p.subject || ''
        };
      });

    if (draft.kind === 'wtkp') {
      record.segment = draft.segment;
      record.kp = draft.kp;
      record.condition = draft.condition;
      if (draft.skipped && draft.skipFrom) {
        // v65: a stretch not walked -- no condition, finding or assets of its own
        record.skipped = true;
        record.skipFrom = draft.skipFrom;
        record.skipReason = draft.skipReason;
        record.skipNote = String(draft.skipNote).trim();
        record.condition = W.conditions[0].label;
      }
      record.other = draft.condition === SA.WT.CONDITION_OTHER ? String(draft.other).trim() : '';
      record.extraNote = draft.condition === SA.WT.CONDITION_OTHER ? '' : String(draft.extraNote).trim();
    } else if (draft.kind === 'lds') {
      record.ldsTime = draft.ldsTime;
      record.ldsSegment = draft.ldsSegment;
      record.ldsKp = draft.ldsKp;
      record.landmark = String(draft.landmark).trim();
      record.radius = String(draft.radius).trim();
      record.result = draft.result;
      record.finding = draft.result === 'found' ? String(draft.finding).trim() : '';
    } else if (draft.kind === 'access') {
      record.direction = draft.direction;
      record.accessTime = draft.accessTime;
      record.from = String(draft.from).trim();
      record.to = String(draft.to).trim();
      record.approvedBy = String(draft.approvedBy).trim();
      if (draft.mirror) record.mirror = draft.mirror;      // a form begun on v65-v67
      record.items = filledItems(draft).map(function (i) {
        return { name: String(i.name).trim(), qty: String(i.qty).trim(), unit: String(i.unit).trim() };
      });
      record.manifestNo = String(draft.manifestNo).trim().toUpperCase();
      record.carriedBy = draft.carriedBy;
      record.carrier = String(draft.carrier).trim();
      record.plate = draft.carriedBy === S.CARRIED_BY_HAND ? '' : plateText(draft.plate);
    } else if (draft.kind === 'vehicle') {
      ['direction', 'vehicleTime', 'vehicleType', 'mirror'].forEach(function (k) { record[k] = draft[k]; });
      record.plate = plateText(draft.plate);
      record.driver = String(draft.driver).trim();
      record.passengers = Number(draft.passengers) || 0;
      record.company = String(draft.company).trim();
      record.purpose = draft.direction === 'Masuk' ? String(draft.purpose).trim() : '';
      record.mirrorReason = draft.mirror === S.MIRROR_NOT_DONE ? draft.mirrorReason : '';
      record.mirrorNote = record.mirrorReason === 'Lainnya' ? String(draft.mirrorNote).trim() : '';
      record.vehicleFinding = draft.mirror === S.MIRROR_FOUND ? String(draft.vehicleFinding).trim() : '';
    } else if (draft.kind === 'social') {
      ['socialTime', 'socialSegment', 'socialKp'].forEach(function (k) { record[k] = draft[k]; });
      ['place', 'audienceOther', 'keyPerson', 'topicOther', 'response'].forEach(function (k) { record[k] = String(draft[k]).trim(); });
      record.audience = draft.audience.slice();
      record.topics = draft.topics.slice();
      record.people = Number(draft.people) || 0;
    } else if (draft.kind === 'body') {
      record.direction = draft.direction;
      record.category = draft.category;
      record.method = draft.method;
      record.people = Number(draft.people) || 0;
      record.names = SA.secRecords.lines(draft.names).join('\n');
      record.company = String(draft.company).trim();
      record.purpose = draft.direction === 'Masuk' ? String(draft.purpose).trim() : '';
      record.visiting = draft.direction === 'Masuk' ? String(draft.visiting).trim() : '';
      record.bodyTime = draft.bodyTime;
      record.bodyResult = draft.bodyResult;
      record.bodyFinding = draft.bodyResult === 'found' ? String(draft.bodyFinding).trim() : '';
    } else if (draft.kind === 'check') {
      record.hour = draft.hour;
      if (draft.missed) {
        record.missed = true;
        record.missedReason = draft.missedReason;
        record.missedNote = String(draft.missedNote).trim();
      }
    } else if (draft.kind === 'patrol') {
      record.point = draft.point;
      record.area = draft.point || String(draft.area).trim();
      record.facility = draft.point ? draft.facility : '';
      // Frozen, so a later change to the list never rewrites a sent report.
      record.rawan = SA.patrolRecords.rawanOf(record);
      // Going out or coming back (v56): from this shift's earlier guard tours at the point
      var pass = SA.patrolRecords.passFor(draft, state.sessionRecords);
      if (pass) {
        record.pass = pass.name;
        record.passNo = pass.n;
      }
      record.check = draft.skipped ? '' : String(draft.check).trim();
      if (draft.skipped && draft.point) {
        record.skipped = true;
        record.skipReason = draft.skipReason;
        record.skipNote = String(draft.skipNote).trim();
        record.facility = '';
        record.patrolResult = 'none';
      }
      record.weather = draft.weather;
      record.road = draft.road;
      record.traffic = String(draft.traffic).trim() || P.NIHIL;
      record.crash = String(draft.crash).trim() || P.NIHIL;
      record.gangguanSummary = gangguanSummary();
      if (!record.skipped) record.patrolResult = draft.patrolResult;
      record.patrolFinding = record.patrolResult === 'found' ? String(draft.patrolFinding).trim() : '';
      record.fieldInterview = String(draft.fieldInterview).trim();
      rememberPatrol(record);
    } else if (draft.kind === 'pstart') {
      record.kmStart = String(draft.kmStart).trim();
    } else if (draft.kind === 'pend') {
      patrolShiftSummary(draft);
      record.kmStart = String(draft.kmStart).trim();
      record.kmEnd = String(draft.kmEnd).trim();
      record.points = draft.points.map(function (p) {
        return SA.patrolRecords.done(p) ? p
          : Object.assign({}, p, { reason: String(draft.reasons[p.name] || '').trim() });
      });
      record.tours = draft.tours;
      record.findingList = draft.findingList;
      record.nextOfficers = draft.nextOfficers.slice();
      record.nextTni = String(draft.nextTni || '').trim();
    } else if (draft.kind === 'office') {
      record.visitors = Number(draft.visitors) || 0;
      record.visitTimes = draft.visitTimes.slice();
      record.situation = String(draft.situation).trim() || O.SITUATION;
    } else if (draft.kind === 'giat' || draft.kind === 'event') {
      Object.assign(record, SA.mgmtRecords.fields(draft));
    } else if (draft.kind === 'close') {
      record.closeTime = draft.closeTime;
      record.followUp = String(draft.followUp).trim();
      record.ref = draft.ref;
    } else if (draft.kind === 'incident') {
      record.incidentType = draft.incidentType;
      record.otherText = draft.incidentType === SA.otherTypeOf(draft.team) ? draft.otherText.trim() : '';
      record.answers = {};
      S.questions.forEach(function (q) {
        record.answers[q.key] = (draft.answers[q.key] || '').trim();
      });
      record.tindakan = draft.tindakan.trim();
      if (draft.team === 'mgmt') record.demikian = String(draft.demikian || '').trim() || MG.DEMIKIAN.incident;
    } else {
      record.checkLines = draft.checkLines;
      record.incidentSummary = draft.incidentSummary;
      record.handover = draft.handover;
      record.nextOfficers = draft.nextOfficers.slice();
      record.nextBko = draft.nextBko.trim();
      record.finalSituation = draft.finalSituation.trim() || S.FINAL_SITUATION;
    }

    if (draft.kind === 'wtkp') {
      record.assets = record.skipped ? {} : SA.wtAssetCounts(draft);    // counts per condition, the zeros left out
      record.buildings = record.skipped ? {} : Object.assign({}, draft.buildings);
    }
    // A finding keeps what was done and whether it is finished.
    if (SA.findings.is(record)) {
      record.status = draft.status === 'Close' ? 'Close' : 'Open';
      if (record.kind !== 'incident') record.followUp = String(draft.followUp).trim();
    }
    return record;
  }

  var EARLY_MS = 15 * 60 * 1000;      // a check may be written this long before its hour

  /**
   * What would go into the reports wrong without anybody noticing (v80). DSP, 16 Dec: a check done at 05:03 was saved
   * as the one of 06:00, so 05:00 belonged to nobody and the two phones each named the other; at 08:07 a second one was
   * saved for 07:00. And a Giat, a screening or an incident whose photo was lost with the camera.
   */
  function sureToSave(d) {
    if (d.kind === 'check' && d.hour != null) {
      var now = new Date(), hours = SA.checkHours(d.shift), own = hoursDone(), text = SA.hourText(d.hour);
      var at = function (h) { return SA.shiftHourDate(d.shiftDate, h).getTime(); };
      if (at(d.hour) - now.getTime() > EARLY_MS && d.hour !== hours[0]) {     // the first one may be early
        var current = hours.filter(function (h) { return now.getTime() >= at(h) && now.getTime() < at(h) + 60 * 60 * 1000; })[0];
        // 'Tidak dilakukan' may be known beforehand: never moved onto the hour that can still be checked
        if (current != null && !own[current] && !d.missed) {
          if (!confirm('Sekarang pukul ' + hhmm(now) + ', tetapi laporan ini untuk pukul ' + text + ' yang belum tiba.\n\n' +
              'OK: simpan sebagai pengecekan pukul ' + SA.hourText(current) + '.\nBatal: kembali ke laporan.')) return false;
          d.hour = current;
          $('r-hour').value = String(current);
        } else if (!confirm('Pukul ' + text + ' belum tiba (sekarang ' + hhmm(now) + '). Tetap simpan untuk pukul ' + text + '?')) return false;
      } else if (own[d.hour] && !confirm('Pengecekan pukul ' + text + ' sudah disimpan di HP ini (' +
          String(own[d.hour].time).slice(0, 5) + ').\n\nSimpan satu lagi untuk jam yang sama?')) return false;
    }
    if (d.team === 'security' && /^(event|incident|body)$/.test(d.kind) && !state.photos.length &&
        !confirm('Belum ada foto di laporan ini. Simpan tanpa foto?')) return false;
    return true;
  }

  $('r-save').addEventListener('click', function () {
    if (state.saving) return;
    if (this.disabled || missingAll().length) { updateReport(); return; }
    if (!sureToSave(state.draft)) return;
    var button = this;
    state.saving = true;         // until it is in the database or has failed: typing must not re-open the button
    clearTimeout(formTimer);
    button.disabled = true;
    /* Saving writes the photos to the phone's database, which takes a moment
       with several pictures -- say so, or the tap looks ignored. */
    var label = button.innerHTML;
    button.lastChild.nodeValue = 'Menyimpan…';

    var draft = state.draft;
    var photos = state.photos.slice();
    var now = new Date();
    // Stamping takes seconds on a slow phone: until it is saved, nothing on the form can be changed or left
    lockForm(true);

    loadSessionRecords().then(function () { return stampAgain(draft, photos); }).then(function () {
      var cars = carsOf(draft);
      var records = cars.map(function (d) { return recordOf(d, photosOfCar(photos, d), now); });

      var clear = keptFields(draft) ? [keptKey(draft.team, draft.kind), keptPhotosKey(draft.team, draft.kind)] : FORM_KEYS;
      if (records.length > 1) {
        records.forEach(function (record, i) {
          record.uid = draft.uid + '-' + cars[i].carKey;
          record.convoy = { id: draft.uid, no: i + 1, of: records.length };
        });
        return SA.db.addAll(records, { uid: draft.uid, clear: clear });
      }
      return SA.db.add(records[0], { uid: draft.uid, clear: clear }).then(function (saved) {
        // Closing a finding marks the original, so Riwayat shows it closed.
        if (saved.kind !== 'close' || !saved.ref || saved.ref.id == null) return saved;
        return SA.db.markClosed(saved.ref.id, saved.timestamp).then(function () { return saved; });
      });
    }).then(function (saved) {
      lockForm(false);
      if (keptFields(draft)) clearKept(draft.team, draft.kind);   // sent: nothing left to keep
      state.saving = false;
      if (formUid) formStore.drop(formUid).catch(function () {});
      formUid = '';
      formSig = '';
      button.disabled = false;
      button.innerHTML = label;
      releasePhotoUrls(state.photos);
      state.photos = [];
      state.draft = null;
      if (saved.kind === 'pstart') {
        // Not sent now: its photo goes with Laporan Akhir Shift (Billy, 2026-10-20).
        var ps = state.sessions.patrol;
        ps.kmStart = saved.kmStart;
        ps.started = true;
        saveSession('patrol');
        if (redoStart) {
          redoStart = false;
          toast('KM awal diganti: ' + saved.kmStart);
          openReport('pend');
          return;
        }
        toast('Shift dimulai · KM awal ' + saved.kmStart);
        renderPatrolMain();
        show('p-main');
        afterStart();
        return;
      }
      toast(Array.isArray(saved) ? 'Tersimpan: ' + saved.length + ' kendaraan.' : 'Tersimpan.');
      openSend(saved);
    }).catch(function (error) {
      lockForm(false);
      state.saving = false;
      button.disabled = false;
      button.innerHTML = label;
      toast('Gagal menyimpan: ' + describe(error) + '. Laporan masih di layar — coba lagi.');
    });
  });

  /* ── Send one report ────────────────────────────────────────────────── */

  var sendUrls = [];
  var sharePending = false;

  /* Everything is decided before the tap, so the tap handler has only
     navigator.share() left to run -- anything slower costs the gesture. */
  /** Chrome hands over at most 10 files at a time: more photos go in parts, the caption with the first. */
  var SHARE_MAX = 10;

  /** `given`: a report, or the cars of a convoy. One car of a convoy, from Riwayat, brings the others along. */
  function openSend(given) {
    if (Array.isArray(given) || !given.convoy) { showSend([].concat(given)); return; }
    SA.db.ofShift(given.sessionId, given.date, given.date).then(function (records) {
      var all = records.filter(function (r) { return r.convoy && r.convoy.id === given.convoy.id; })
        .sort(function (a, b) { return a.convoy.no - b.convoy.no; });
      showSend(all.length ? all : [given]);
    }).catch(function () { showSend([given]); });
  }

  function showSend(records) {
    var record = records[0];
    var caption = captionOf(records);
    var base = SA.fileSafe(moduleOf(record.team).fileLabel(record));
    var photos = records.reduce(function (list, r) { return list.concat(r.photos || []); }, []);
    var files = photos.map(function (photo, index) {
      return new File([photo.blob], base + '_' + (index + 1) + '.jpg', { type: 'image/jpeg' });
    });

    var mode = 'none';
    if (files.length && navigator.canShare) {
      var some = files.slice(0, SHARE_MAX);
      if (navigator.canShare({ files: some, text: caption })) mode = 'text';
      else if (navigator.canShare({ files: some })) mode = 'files';
    } else if (!files.length && navigator.share) {
      mode = 'textonly';
    }

    state.sending = { record: record, records: records, photos: photos, caption: caption, files: files, mode: mode, part: 0 };
    renderSend();
    show('send');
  }

  function renderSend() {
    sendUrls.forEach(URL.revokeObjectURL);
    sendUrls = [];
    var sending = state.sending;
    var strip = $('send-photos');
    strip.innerHTML = '';
    sending.photos.forEach(function (photo) {
      var cell = document.createElement('div');
      cell.className = 'shot';
      var image = document.createElement('img');
      var url = URL.createObjectURL(photo.thumb || photo.blob);
      sendUrls.push(url);
      image.src = url;
      image.alt = '';
      cell.appendChild(image);
      strip.appendChild(cell);
    });

    $('send-caption').textContent = sending.caption;
    $('send-share').disabled = sending.mode === 'none';
    renderPart();
    // The two-part fallback, when the photos-and-caption share is offered.
    var split = sending.mode === 'text' || sending.mode === 'files';
    $('send-alt').classList.toggle('hidden', !split);
    $('send-photos-only').classList.toggle('hidden', sending.mode !== 'text');

    var pasting = sending.mode === 'files';
    var steps = $('send-steps');
    steps.innerHTML = '';
    steps.classList.toggle('hidden', !pasting);
    if (pasting) {
      ['Pilih grup WhatsApp', 'Tekan lama kolom caption → Tempel', 'Kirim'].forEach(function (text, i) {
        var row = document.createElement('span');
        row.className = 'step';
        var number = document.createElement('b');
        number.textContent = String(i + 1);
        row.appendChild(number);
        row.appendChild(document.createTextNode(text));
        steps.appendChild(row);
      });
    }

    $('send-note').textContent =
      sending.mode === 'none' ? 'Browser ini tidak bisa membagikan. Buka lewat Chrome (Android) atau Safari (iPhone), atau Salin Caption.'
      : sending.mode === 'textonly' ? 'Tanpa foto — hanya teks laporan yang dikirim.'
      : pasting ? 'Browser ini hanya mengirim foto — caption sudah disalin, tinggal ditempel.'
      : sending.files.length > SHARE_MAX ? sending.files.length + ' foto dikirim bertahap, ' + SHARE_MAX +
        ' foto sekali kirim. Caption ikut di bagian pertama.'
      : 'Foto dan caption dikirim bersamaan.';

    /* Which icon to tap on Android's share sheet. The top row (contact photos)
       captions every picture separately; the WhatsApp icon below gives one
       caption for the album. Same call -- only the tap differs. */
    $('send-tip').textContent = sending.mode === 'none' ? '' :
      'Di menu berbagi, pilih ikon WhatsApp di baris bawah — bukan foto kontak di baris atas. ' +
      'Baru pilih grupnya. Kalau lewat baris atas, caption akan terulang di setiap foto.';

    $('send-new-shift').classList.toggle('hidden', sending.record.kind !== 'shift' && sending.record.kind !== 'pend');
    $('send-next').classList.toggle('hidden', sending.record.kind !== 'wtkp');
    // Only for the shift on the phone: from Riwayat an older vehicle's goods would be filed under today's crew
    var live = sending.record.team === 'security' && !!state.session && inShift(sending.record, state.session, 'security');
    $('send-goods').classList.toggle('hidden', !(live && sending.record.kind === 'vehicle'));
    $('send-gate').classList.toggle('hidden', !(live && GATE_KINDS.test(sending.record.kind)));
    /* LDS names people with @-tags. Tags only notify when picked from
       WhatsApp's own list, so the guard adds them there before sending. */
    $('send-tags').classList.toggle('hidden', sending.record.kind !== 'lds');
    $('send-status').textContent = '';
    $('send-env').classList.add('hidden');
  }

  /** Which photos the button sends now, when there are more than one share can carry. */
  function renderPart() {
    var sending = state.sending, n = sending.files.length, from = sending.part * SHARE_MAX;
    $('send-share-text').textContent = n <= SHARE_MAX ? 'Kirim ke WhatsApp'
      : 'Kirim foto ' + (from + 1) + '–' + Math.min(n, from + SHARE_MAX) + ' dari ' + n;
  }

  $('send-back').addEventListener('click', function () { goMain(); });
  $('send-next').addEventListener('click', function () { openReport('wtkp'); });
  $('send-gate').addEventListener('click', openGate);
  /* The goods in a vehicle just reported: its plate, driver and way are not typed again (v68). */
  $('send-goods').addEventListener('click', function () {
    var r = state.sending && state.sending.record;
    if (!r) return;
    var out = r.direction === 'Keluar';
    var start = { direction: out ? 'Barang keluar' : 'Barang masuk',
      from: out ? r.post : r.company || '', to: out ? '' : r.post, carriedBy: 'Kendaraan', plate: r.plate, carrier: r.driver };
    var cars = state.sending.records;
    if (cars.length > 1) {                // a convoy: a tab for each; those without goods are taken out by hand
      start.carKey = 0;
      start.cars = cars.map(function (v, i) {
        return { carKey: i, items: [blankItem()], manifestNo: '', carriedBy: 'Kendaraan', carrier: v.driver, plate: v.plate };
      });
    }
    openReport('access', null, null, null, null, start);
  });

  /* Send one report: photos with the caption, or -- the fallback (v36), when
     WhatsApp says "Tidak dapat mengirim pesan kosong" -- the photos alone
     (caption copied, to paste) and the text as its own message. */
  function sendReport(payload, done) {
    var sending = state.sending;
    var ids = sending.records.map(function (r) { return r.id; });
    var parts = payload.files && sending.files.length > SHARE_MAX;
    var last = !parts || (sending.part + 1) * SHARE_MAX >= sending.files.length;
    if (parts) {
      payload.files = sending.files.slice(sending.part * SHARE_MAX, (sending.part + 1) * SHARE_MAX);
      if (sending.part) delete payload.text;                   // the caption went with the first part
    }
    share(payload, {
      status: 'send-status', env: 'send-env',
      done: last ? done : 'Bagian ' + (sending.part + 1) + ' terkirim. Ketuk tombol kirim lagi untuk foto berikutnya.',
      mark: function () {
        if (parts) {
          sending.part = last ? 0 : sending.part + 1;
          if (state.sending === sending) renderPart();
        }
        // "terkirim" only once all of it is
        return last ? SA.db.markSent(ids, new Date().toISOString()) : Promise.resolve();
      },
      failed: function (error) { return 'Gagal mengirim: ' + describe(error) + '. Salin caption lalu kirim manual.'; }
    });
  }
  function sendPhotos(done) {
    copyCaption(state.sending.caption, false);
    sendReport({ files: state.sending.files }, done);
  }
  function sendText(done) {
    sendReport({ text: state.sending.caption }, done);
  }

  $('send-share').addEventListener('click', function () {
    var sending = state.sending;
    if (!sending || sending.mode === 'none') return;
    if (sending.mode === 'files') sendPhotos('Terkirim.');
    else if (sending.mode === 'textonly') sendText('Terkirim.');
    else sendReport({ files: sending.files, text: sending.caption }, 'Terkirim.');
  });
  $('send-photos-only').addEventListener('click', function () {
    if (state.sending && state.sending.files.length) {
      sendPhotos('Foto terkirim. Caption sudah disalin — tempel di WhatsApp kalau belum.');
    }
  });
  $('send-text-only').addEventListener('click', function () {
    if (state.sending) sendText('Teks terkirim. Kirim fotonya juga dengan “Kirim foto saja”.');
  });

  /* One share at a time, on any screen: a share menu still open would swallow
     the next tap. `opts`: status and env line ids, mark() after sharing, the
     done text, failed(error) text. */
  function share(payload, opts) {
    if (sharePending) {
      $(opts.status).textContent = 'Menu berbagi sebelumnya belum tertutup. Tutup aplikasi lalu buka lagi.';
      showEnvironment(opts.env);
      return;
    }
    sharePending = true;
    navigator.share(payload).then(function () {
      sharePending = false;
      opts.mark().then(function () { $(opts.status).textContent = opts.done; });
    }).catch(function (error) {
      sharePending = false;
      if (error && error.name === 'AbortError') return;
      $(opts.status).textContent = opts.failed(error);
      showEnvironment(opts.env);
    });
  }

  function copyCaption(text, announce) {
    if (!text) return;
    function say(message) { if (announce) $('send-status').textContent = message; }
    function fallback() {
      var area = document.createElement('textarea');
      area.value = text;
      area.setAttribute('readonly', '');
      area.style.position = 'fixed';
      area.style.top = '0';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      area.setSelectionRange(0, text.length);
      var ok = false;
      try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
      document.body.removeChild(area);
      say(ok ? 'Caption disalin.' : 'Gagal menyalin — salin manual dari kotak di atas.');
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { say('Caption disalin.'); }).catch(fallback);
    } else {
      fallback();
    }
  }

  $('send-copy').addEventListener('click', function () {
    copyCaption(state.sending ? state.sending.caption : '', true);
  });

  /* The shift after this one, with the names that were just handed over. */
  $('send-new-shift').addEventListener('click', function () {
    var record = state.sending && state.sending.record;
    if (!record) return;
    var order = ['PAGI', 'SORE', 'MALAM'];
    var next = order[(order.indexOf(record.shift) + 1) % 3];
    var date = SA.parseDate(record.shiftDate);
    if (record.shift === 'SORE') date.setDate(date.getDate() + 1);  // Sore → Malam crosses midnight
    if (record.team === 'patrol') {
      // Same patrol and vehicle, the crew that was handed over, km carried over.
      openPatrolSetup({
        patrolId: record.patrolId, officers: (record.nextOfficers || []).slice(), tni: record.nextTni || '',
        vehicle: record.vehicle,
        ownVehicle: P.vehicles.indexOf(record.vehicle) === -1, km: record.kmEnd || '',
        shift: next, date: SA.dateOf(date), others: false
      });
      return;
    }
    openSetup({
      post: SA.canonicalPost(record.post),
      officers: (record.nextOfficers || []).slice(),
      bko: record.nextBko || '',
      shift: next,
      date: SA.dateOf(date),
      others: false
    });
  });

  /* ── List ───────────────────────────────────────────────────────────── */

  $('view-list').addEventListener('click', function () { openList(); });
  $('wt-view-list').addEventListener('click', function () { openList(); });
  $('p-view-list').addEventListener('click', function () { openList(); });
  $('list-back').addEventListener('click', function () { goMain(); });

  var listUrls = [];
  /* One stored report as a card: photo, what it is, where and when, its badges.
     `actions`: [[text, className, onClick]] down the right side. */
  function recordCard(record, actions) {
    var card = document.createElement('div');
    card.className = 'card';
    var image = document.createElement('img');
    var first = (record.photos || [])[0];
    if (first) {
      var url = URL.createObjectURL(first.thumb || first.blob);
      listUrls.push(url);
      image.src = url;
    }
    image.alt = '';
    card.appendChild(image);

    var module = moduleOf(record.team);
    var info = document.createElement('div');
    info.className = 'card-body';
    var title = document.createElement('b');
    title.textContent = module.label(record);
    info.appendChild(title);
    var meta = document.createElement('div');
    meta.className = 'meta';
    meta.textContent = module.where(record) + ' · ' + record.date + ' ' + (record.time || '').slice(0, 5) +
      ' · ' + (record.photos || []).length + ' foto';
    info.appendChild(meta);
    var badges = document.createElement('div');
    badges.className = 'badges';
    if (record.sentAt) badges.appendChild(badge('terkirim', 'ok'));
    if (record.exportedAt) badges.appendChild(badge('diexport', 'flat'));
    var status = SA.findings.status(record);
    if (status) badges.appendChild(badge('temuan ' + status, status === 'Open' ? 'warn' : 'flat'));
    info.appendChild(badges);
    card.appendChild(info);

    var box = document.createElement('div');
    box.className = 'card-actions';
    actions.forEach(function (a) {
      var button = document.createElement('button');
      button.className = a[1];
      button.textContent = a[0];
      button.addEventListener('click', a[2]);
      box.appendChild(button);
    });
    card.appendChild(box);
    return card;
  }

  /* Riwayat (v79): one month at a time, and several reports deleted at once. */
  var listMonth = '';           // '2026-12'; '' = every month
  var listPicking = false;
  var listShown = [];           // the reports on the screen
  var listPicked = {};          // { id: true }

  function openList() {
    listMonth = '';
    listPicking = false;
    renderList();
    show('list');
  }

  function monthOf(record) { return String(record.date || '').slice(0, 7); }
  function monthName(key) {
    var name = BULAN[Number(key.slice(5, 7)) - 1];
    return name ? name.charAt(0) + name.slice(1).toLowerCase() + ' ' + key.slice(0, 4) : 'Tanpa tanggal';
  }

  /* "Pilih semua" takes only what can go: in an Excel, not of the running shift, no finding still Open. The others
     can be ticked one by one, and are named before they go. */
  function safeToDelete(record) {
    return !!record.exportedAt && !inShift(record, currentSession(), currentTeam()) && !keepOpen(record, new Date());
  }

  function fillMonths(records) {
    var count = {};
    records.forEach(function (r) { count[monthOf(r)] = (count[monthOf(r)] || 0) + 1; });
    if (listMonth && !count[listMonth]) listMonth = '';
    var select = $('list-month');
    select.innerHTML = '';
    [''].concat(Object.keys(count).sort().reverse()).forEach(function (key) {
      var option = document.createElement('option');
      option.value = key;
      option.textContent = key ? monthName(key) + ' (' + count[key] + ')' : 'Semua bulan (' + records.length + ')';
      select.appendChild(option);
    });
    select.value = listMonth;
  }

  function renderList() {
    return SA.db.all().then(function (all) {
      listUrls.forEach(URL.revokeObjectURL);
      listUrls = [];
      var team = currentTeam();
      var records = all.filter(function (r) { return (r.team || 'security') === team; });
      var body = $('list-body');
      body.innerHTML = '';
      fillMonths(records);
      listShown = records.filter(function (r) { return !listMonth || monthOf(r) === listMonth; }).reverse();
      listPicked = {};
      if (!listShown.length) listPicking = false;
      $('list-title').textContent = records.length + ' laporan tersimpan';
      $('list-tools').classList.toggle('hidden', !records.length);
      $('list-pick').textContent = listPicking ? 'Batal' : 'Pilih';
      $('list-pick').setAttribute('aria-pressed', String(listPicking));
      $('list-picking').classList.toggle('hidden', !listPicking);
      $('list-bar').classList.toggle('hidden', !listPicking);
      if (!records.length) {
        var empty = document.createElement('p');
        empty.className = 'empty';
        empty.textContent = 'Belum ada laporan.';
        body.appendChild(empty);
        return;
      }
      // Tutup temuan moved to Laporan Kejadian (v41); Riwayat still shows the badge.
      listShown.forEach(function (record) {
        if (listPicking) { body.appendChild(pickCard(record)); return; }
        body.appendChild(recordCard(record, [
          ['Kirim', 'link', function () { openSend(record); }],
          ['Hapus', 'danger-link', function () {
            var label = moduleOf(record.team).label(record);
            // Not in a spreadsheet yet: deleting it loses it for good -- say so, twice (v55)
            if (!record.exportedAt) {
              if (!confirm('PERHATIAN: ' + label + ' BELUM ada di Excel.\n\nKalau dihapus, laporan ini hilang dari HP ' +
                  'dan tidak bisa diexport lagi.\n\nTetap hapus?')) return;
              if (!confirm('Yakin? ' + label + ' akan hilang dan tidak masuk rekap.')) return;
            } else if (!confirm('Hapus ' + label + '?')) return;
            logDeletion([record], 'Hapus').then(function () { return SA.db.remove(record.id); })
              .then(function () { renderList(); toast('Dihapus.'); refreshWhere(); });
          }]
        ]));
      });
      if (listPicking) updatePicked();
    });
  }

  /** The same card with a tick box; the whole card is the target. */
  function pickCard(record) {
    var card = recordCard(record, []);
    var label = document.createElement('label');
    label.className = 'card pick';
    var box = document.createElement('input');
    box.type = 'checkbox';
    box.value = record.id;
    box.addEventListener('change', function () {
      if (box.checked) listPicked[record.id] = true; else delete listPicked[record.id];
      updatePicked();
    });
    label.appendChild(box);
    while (card.firstChild) label.appendChild(card.firstChild);
    label.removeChild(label.lastChild);                // the empty column of buttons
    if (!record.exportedAt) label.querySelector('.badges').appendChild(badge('belum diexport', 'warn'));
    return label;
  }

  function allSafePicked(safe) {
    return safe.length > 0 && safe.every(function (r) { return listPicked[r.id]; });
  }

  function updatePicked() {
    var n = Object.keys(listPicked).length;
    var safe = listShown.filter(safeToDelete);
    var left = listShown.length - safe.length;
    $('list-all').disabled = !safe.length;
    $('list-all').textContent = allSafePicked(safe) ? 'Kosongkan pilihan' : 'Pilih semua (' + safe.length + ')';
    $('list-note').textContent = !left ? '' : left + ' laporan tidak ikut "Pilih semua": laporan shift ini, belum diexport, ' +
      'atau temuan masih Open. Bisa dicentang satu per satu.';
    $('list-delete').disabled = !n;
    $('list-delete').textContent = n ? 'Hapus ' + n + ' laporan' : 'Pilih laporan dulu';
  }

  $('list-month').addEventListener('change', function () {
    listMonth = this.value;
    renderList();
  });
  $('list-pick').addEventListener('click', function () {
    listPicking = !listPicking;
    renderList();
  });
  $('list-all').addEventListener('click', function () {
    var safe = listShown.filter(safeToDelete);
    var clear = allSafePicked(safe);
    listPicked = {};
    if (!clear) safe.forEach(function (r) { listPicked[r.id] = true; });
    Array.prototype.forEach.call($('list-body').querySelectorAll('input[type=checkbox]'), function (box) {
      box.checked = !!listPicked[box.value];
    });
    updatePicked();
  });

  $('list-delete').addEventListener('click', function () {
    var button = this;
    var chosen = listShown.filter(function (r) { return listPicked[r.id]; });
    if (!chosen.length || button.disabled) return;
    var lost = chosen.filter(function (r) { return !r.exportedAt; }).length;
    var running = chosen.filter(function (r) { return inShift(r, currentSession(), currentTeam()); }).length;
    var open = chosen.filter(function (r) { return keepOpen(r, new Date()); }).length;
    var what = chosen.length + ' laporan' + (listMonth ? ' ' + monthName(listMonth) : '');
    var notes = [];
    if (lost) notes.push(lost + ' BELUM ada di Excel: hilang dan tidak bisa diexport lagi.');
    if (running) notes.push(running + ' dari shift yang sedang berjalan: tidak lagi masuk laporan shift.');
    if (open) notes.push(open + ' temuan masih Open: tidak bisa ditutup lagi dari HP ini.');
    if (!confirm((notes.length ? 'PERHATIAN\n\n' + notes.join('\n') + '\n\n' : '') + 'Hapus ' + what + ' dari HP ini?' +
        (lost ? '' : '\n\nFile Excel yang sudah dikirim tidak berubah.'))) return;
    if (lost && !confirm('Yakin? ' + lost + ' laporan yang belum diexport akan hilang dan tidak masuk rekap.')) return;
    button.disabled = true;
    button.textContent = 'Menghapus…';
    logDeletion(chosen, 'Hapus dari Riwayat').then(function () {
      return SA.db.removeMany(chosen.map(function (r) { return r.id; }));
    }).then(function () {
      state.built = null;
      listPicking = false;
      toast(chosen.length + ' laporan dihapus.');
      refreshWhere();
    }, function (error) {
      toast('Gagal menghapus: ' + describe(error));
    }).then(function () { return renderList(); }).then(function () { window.scrollTo(0, 0); });
  });

  /* ── Laporan Kejadian: a new case, or one still Open ────────────────── */

  /* Tapping Laporan kejadian shows the cases still Open first -- each closed
     here with Tutup temuan -- and a new one (Billy, 2026-10-20). Every kind of
     finding is listed: an incident, a body check find, a KP "Lainnya", an LDS
     find, a guard tour find. Closed in the last 7 days: folded away below. */
  var CLOSED_SHOWN_DAYS = 7;

  function openCases() {
    show('cases');
    renderCases();
  }

  function renderCases() {
    listUrls.forEach(URL.revokeObjectURL);
    listUrls = [];
    SA.db.all().then(function (all) {
      var team = currentTeam();
      var found = all.filter(function (r) { return (r.team || 'security') === team && SA.findings.is(r); }).reverse();
      var open = found.filter(SA.findings.isOpen);
      // "2026-10-20 22:40:51" sorts as text; Safari's Date.parse cannot read it.
      var since = SA.timestampOf(new Date(Date.now() - CLOSED_SHOWN_DAYS * 24 * 60 * 60 * 1000));
      var closed = found.filter(function (r) {
        return !SA.findings.isOpen(r) && String(r.closedAt || r.timestamp || r.date || '') > since;
      });
      var openBox = $('cases-open');
      openBox.innerHTML = '';
      $('cases-open-title').textContent = 'Masih Open (' + open.length + ')';
      if (!open.length) {
        var empty = document.createElement('p');
        empty.className = 'empty';
        empty.textContent = 'Tidak ada temuan atau kejadian yang masih Open.';
        openBox.appendChild(empty);
      }
      open.forEach(function (record) {
        var module = moduleOf(record.team);
        openBox.appendChild(recordCard(record, [
          ['Tutup temuan', 'link strong', function () {
            openReport('close', null, SA.findings.refOf(record, module.label(record), module.where(record)));
          }],
          ['Kirim ulang', 'link', function () { openSend(record); }]
        ]));
      });
      var closedBox = $('cases-closed');
      closedBox.innerHTML = '';
      $('cases-closed-wrap').classList.toggle('hidden', !closed.length);
      $('cases-closed-title').textContent = 'Ditutup ' + CLOSED_SHOWN_DAYS + ' hari terakhir (' + closed.length + ')';
      closed.forEach(function (record) {
        closedBox.appendChild(recordCard(record, [['Kirim ulang', 'link', function () { openSend(record); }]]));
      });
    });
  }

  $('cases-back').addEventListener('click', function () { goMain(); });
  $('cases-new').addEventListener('click', function () { openReport('incident'); });
  ['go-incident', 'go-p-incident', 'go-wt-incident', 'go-m-incident'].forEach(function (id) {
    $(id).addEventListener('click', openCases);
  });

  function badge(text, kind) {
    var span = document.createElement('span');
    span.className = 'badge ' + kind;
    span.textContent = text;
    return span;
  }

  /* ── Excel export ───────────────────────────────────────────────────── */

  $('go-export').addEventListener('click', openExport);
  $('wt-go-export').addEventListener('click', openExport);
  $('p-go-export').addEventListener('click', openExport);

  function openExport() {
    state.built = null;
    state.includeExported = false;
    state.olderOnly = false;
    $('export-ready').classList.add('hidden');
    $('export-build').classList.remove('hidden');
    $('export-status').textContent = '';
    $('export-env').classList.add('hidden');
    show('export');
    renderExport();
  }
  $('export-back').addEventListener('click', function () { goMain(); });

  function renderExport() {
    return SA.db.all().then(function (all) {
      var team = currentTeam();
      var mine = all.filter(function (r) { return (r.team || 'security') === team; });
      var fresh = mine.filter(function (r) { return !r.exportedAt; });
      var doneCount = mine.length - fresh.length;
      var session = currentSession();
      /* A shift exported twice gave a second file with only the later reports, and that one alone was passed on (v80):
         a file always holds the whole shift. The office tool counts a report found in two files once. */
      var unfinished = {};
      fresh.forEach(function (r) { var key = r.kind === 'close' ? '' : shiftKey(team, r); if (key) unfinished[key] = true; });
      var pool = state.includeExported ? mine : mine.filter(function (r) {
        return !r.exportedAt || (r.kind !== 'close' && unfinished[shiftKey(team, r)]);
      });
      var again = state.includeExported ? 0 : pool.filter(function (r) { return r.exportedAt && inExcel(r); }).length;
      var earlier = pool.filter(function (r) { return !inShift(r, session, team); });
      state.chosen = state.olderOnly ? earlier : pool;
      var chosen = state.chosen.filter(inExcel);   // what the sheets will hold

      var counts = {};
      chosen.forEach(function (r) { counts[r.kind] = (counts[r.kind] || 0) + 1; });
      $('export-summary').textContent = chosen.length === 0
        ? (doneCount ? 'Semua laporan sudah diexport.' : 'Belum ada laporan untuk diexport.')
        : moduleOf(team).summary(counts, chosen.length) +
          (state.olderOnly ? ' Laporan shift ini tidak ikut — diexport nanti, setelah ' +
            HANDOVER[team][1] + '.' : '') +
          (again && !state.olderOnly ? ' Termasuk ' + again + ' yang sudah pernah diexport, supaya file shift itu lengkap.' : '');

      var include = $('export-include');
      var rest = doneCount - pool.filter(function (r) { return r.exportedAt; }).length;       // not in this file yet
      include.classList.toggle('hidden', state.includeExported ? doneCount === 0 : rest === 0);
      include.textContent = state.includeExported
        ? 'Jangan sertakan yang sudah diexport'
        : 'Sertakan juga ' + rest + ' yang sudah diexport';

      var bytes = 0;
      chosen.forEach(function (r) {
        (r.photos || []).forEach(function (p) { if (p && p.blob) bytes += p.blob.size; });
      });
      var mb = bytes / 1048576;
      $('export-size').textContent = chosen.length
        ? 'Perkiraan ukuran file: ' + mb.toFixed(mb < 10 ? 1 : 0) + ' MB' : '';
      var warning = $('export-warn');
      warning.textContent = mb >= 95
        ? 'File ' + Math.round(mb) + ' MB — terlalu besar untuk WhatsApp. Export lebih sering.'
        : mb >= 50 ? 'File ' + Math.round(mb) + ' MB — besar. Sebaiknya export lebih sering.' : '';
      warning.classList.toggle('hidden', mb < 50);

      var gate = shiftReportGate(team, chosen, all);
      $('export-gate').classList.toggle('hidden', !gate.text);
      $('export-gate').classList.toggle('blocking', gate.block);
      $('export-gate-text').textContent = gate.text;
      $('export-gate-go').classList.toggle('hidden', !gate.block);
      $('export-gate-go').textContent = gate.block ? 'Isi ' + gate.name + ' sekarang' : '';
      $('export-build').disabled = chosen.length === 0 || gate.block;

      // The shift running blocks, but an earlier one (a crew that forgot to
      // export) can go now without it (Billy, 2026-10-22).
      var older = earlier.filter(inExcel).length;
      var offer = state.olderOnly || (gate.block && older > 0);
      $('export-older').className = (state.olderOnly ? 'link' : 'secondary') + (offer ? '' : ' hidden');
      $('export-older').textContent = state.olderOnly ? 'Sertakan juga laporan shift ini'
        : 'Export shift sebelumnya saja (' + older + ' laporan)';
    });
  }

  $('export-older').addEventListener('click', function () {
    state.olderOnly = !state.olderOnly;
    renderExport();
  });

  /* Security and Patrol export only after the shift's handover report --
     Laporan Shift / Laporan Akhir Shift -- is saved ON THIS PHONE (Billy,
     2026-10-20; each guard's phone writes its own). The shift still running
     blocks; an earlier shift without one can no longer get it, so it is named
     but does not block. */
  var HANDOVER = { security: ['shift', 'Laporan Shift'], patrol: ['pend', 'Laporan Akhir Shift'] };

  function shiftReportGate(team, chosen, all) {
    var handover = HANDOVER[team];
    if (!handover || !chosen.length) return { text: '', block: false };
    var kind = handover[0], name = handover[1];
    var done = {};
    var session = currentSession();
    // Grouped by the shift itself: one shift can hold reports under two ids (see shiftKey)
    var groups = {};
    all.forEach(function (r) {
      if (r.kind !== 'close' && !groups[r.sessionId]) groups[r.sessionId] = shiftKey(r.team || 'security', r);
    });
    function group(r) { return groups[r.sessionId] || r.sessionId; }
    function running(id) { return !!session && (id === session.id || id === shiftKey(team, session)); }
    all.forEach(function (r) { if (r.kind === kind) done[group(r)] = true; });
    // The first report of each shift that has no handover report yet.
    var missing = {};
    chosen.forEach(function (r) {
      if (r.sessionId && r.kind !== kind && !done[group(r)] && !missing[group(r)]) missing[group(r)] = r;
    });
    var current = Object.keys(missing).some(running);
    var older = Object.keys(missing).filter(function (id) { return !running(id); }).map(function (id) {
      var r = missing[id];
      return moduleOf(team).where(r) + ' ' + (r.shift || '') + ' ' + (r.shiftDate || r.date || '');
    });
    if (!current && !older.length) return { text: '', block: false };
    var text = current
      ? 'Simpan dulu ' + name + ' untuk shift ini di HP ini — setelah itu Excel bisa dibuat.'
      : '';
    if (older.length) {
      text += (text ? ' ' : '') + older.length + ' shift sebelumnya tanpa ' + name + ' di HP ini: ' +
        older.join(', ') + ' (tetap bisa diexport).';
    }
    return { text: text, block: !!current, name: name };
  }

  $('export-gate-go').addEventListener('click', function () {
    openReport(HANDOVER[currentTeam()][0]);
  });

  $('export-include').addEventListener('click', function () {
    state.includeExported = !state.includeExported;
    renderExport();
  });

  /* The Prabhu logo for the top of every sheet, read once from the app's own
     cache. A logo that will not load costs the file its header picture only. */
  var logoPromise = null;
  function loadLogo() {
    if (logoPromise) return logoPromise;
    logoPromise = fetch(SA.EXCEL_LOGO).then(function (response) {
      if (!response.ok) throw new Error('logo ' + response.status);
      return response.blob();
    }).then(function (blob) {
      return new Promise(function (resolve) {
        var url = URL.createObjectURL(blob);
        var img = new Image();
        img.onload = function () {
          URL.revokeObjectURL(url);
          resolve({ blob: blob, width: img.naturalWidth, height: img.naturalHeight });
        };
        img.onerror = function () { URL.revokeObjectURL(url); resolve(null); };
        img.src = url;
      });
    }).catch(function () { logoPromise = null; return null; });
    return logoPromise;
  }

  /** Photos that came back from the trace (backup.js) are the small pictures only. */
  function smallNote(records) {
    var n = records.reduce(function (sum, r) { return sum + (r.photos || []).filter(function (p) { return p.small; }).length; }, 0);
    return n ? ' ' + n + ' foto hanya ukuran kecil (dipulihkan setelah data terhapus) — foto aslinya ada di grup WhatsApp.' : '';
  }

  $('export-build').addEventListener('click', function () {
    var button = this;
    var records = state.chosen.slice();
    if (!records.length) return;
    button.disabled = true;
    var status = $('export-status');
    status.textContent = 'Menyusun file…';

    loadLogo().then(function (logo) {
      var team = currentTeam();
      return SA.xlsx.build(moduleOf(team).sheets(records), function (done, total) {
        status.textContent = 'Mengecilkan dan menulis foto ' + done + ' dari ' + total + '…';
      }, { primary: SA.EXCEL_THEMES[team].primary, logo: logo });
    }).then(function (blob) {
      var filename = moduleOf(currentTeam()).exportName(records) + shiftAndNames(records.filter(inExcel)) +
        '_' + SA.stampOf(new Date()) + '.xlsx';
      var file = new File([blob], filename, { type: XLSX_MIME });
      state.built = {
        blob: blob, file: file, filename: filename, count: records.filter(inExcel).length,
        ids: records.map(function (r) { return r.id; }),
        shareable: !!(navigator.canShare && navigator.canShare({ files: [file] }))
      };
      $('export-filename').textContent = filename + ' · ' +
        (blob.size / 1048576).toFixed(1) + ' MB · ' + state.built.count + ' laporan';
      arrangeExportButtons();
      $('export-ready').classList.remove('hidden');
      button.classList.add('hidden');
      status.textContent = 'File siap.' + (SA.xlsx.unreadable ? ' ' + SA.xlsx.unreadable +
        ' foto rusak di HP ini, diganti gambar kecil — ambil fotonya dari grup WhatsApp.' : '') + smallNote(records);
    }).catch(function (error) {
      button.disabled = false;
      status.textContent = 'Gagal: ' + describe(error);
    });
  });

  /* SECURITY_KBKP21_MALAM_DadangAhmad_<date>_<time> (Billy, 2026-10-21):
     underscores only between the parts -- the post's short name, the shift,
     the officers' first names run together. The shifts and officers are those
     of the reports in the file, in the order sent; a file holding two shifts
     says "SORE-MALAM". Walkthrough has no shift, only the names:
     WT_TIM8_ArdiansyahMuafaRama_<date>_<time> (Billy, 2026-10-22). */
  var NAMES_IN_FILENAME = 4;

  /** "KOTA BATAK KP 21" -> "KBKP21" (SA.FILE_POSTS), else the name as one word. */
  function filePost(post) {
    var current = SA.canonicalPost(post);
    return SA.FILE_POSTS[current] || SA.fileSafe(current).replace(/_/g, '');
  }

  function shiftAndNames(records) {
    var shifts = SA.sheets.unique(records.map(function (r) { return r.shift; }));
    var names = SA.sheets.unique([].concat.apply([], records.map(function (r) { return r.officers || []; })));
    var parts = names.slice(0, NAMES_IN_FILENAME).map(function (name) {
      var first = String(name).toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)[0] || '';
      return first.charAt(0).toUpperCase() + first.slice(1);
    }).filter(Boolean);
    if (names.length > NAMES_IN_FILENAME) parts.push('Dll');
    return (shifts.length ? '_' + shifts.join('-') : '') + (parts.length ? '_' + parts.join('') : '');
  }

  function arrangeExportButtons() {
    var ready = $('export-ready');
    var share = $('export-share');
    var download = $('export-download');
    if (fileShareLikelyBlocked()) {
      ready.insertBefore(download, share);
      download.className = 'primary';
      share.className = 'secondary';
      $('export-route').textContent = 'File tersimpan di folder Download. ' +
        'Kirim lewat WhatsApp › grup › Lampirkan › Dokumen.';
    } else {
      ready.insertBefore(share, download);
      share.className = 'primary';
      download.className = 'secondary';
      $('export-route').textContent = '';
    }
  }

  function markExported() {
    if (!state.built) return Promise.resolve();
    return SA.db.markExported(state.built.ids, new Date().toISOString());
  }

  $('export-share').addEventListener('click', function () {
    if (!state.built) return;
    if (!state.built.shareable) {
      $('export-status').textContent = 'Browser ini tidak bisa membagikan file Excel. Pakai Simpan ke Files.';
      showEnvironment('export-env');
      return;
    }
    share({ files: [state.built.file] }, {
      status: 'export-status', env: 'export-env', mark: markExported,
      done: 'File berisi ' + state.built.count + ' laporan terkirim.',
      failed: function (error) {
        return fileShareLikelyBlocked() && error && error.name === 'NotAllowedError'
          ? 'Chrome di Android tidak mengizinkan file Excel dibagikan. Pakai Simpan ke Files, lalu WhatsApp › Lampirkan › Dokumen.'
          : 'Gagal mengirim: ' + describe(error);
      }
    });
  });

  $('export-download').addEventListener('click', function () {
    if (!state.built) return;
    var url = URL.createObjectURL(state.built.blob);
    var link = document.createElement('a');
    link.href = url;
    link.download = state.built.filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(function () { URL.revokeObjectURL(url); }, 30000);
    markExported().then(function () {
      $('export-status').textContent = 'Tersimpan di folder Download. Kirim lewat WhatsApp › grup › Lampirkan › Dokumen.';
      if (!isAndroid()) showEnvironment('export-env');
    });
  });

  /* Removes only reports that are safe to lose from the phone: already in a
     spreadsheet AND already sent to WhatsApp, and never the current shift's --
     the shift report's sections A and B and the timeline are built from those. */
  /* An Open finding stays on the phone so it can still be closed -- for 30
     days. After that it is cleared like the rest: by then it has usually been
     closed from the partner's phone, and the photos must not pile up. */
  var OPEN_KEEP_DAYS = 30;
  function keepOpen(record, now) {
    if (!SA.findings.isOpen(record)) return false;
    var age = now.getTime() - SA.parseDate(record.date).getTime();
    return age < OPEN_KEEP_DAYS * 24 * 60 * 60 * 1000;
  }

  $('export-clear').addEventListener('click', function () {
    SA.db.all().then(function (all) {
      var team = currentTeam();
      var session = currentSession();
      var exported = all.filter(function (r) { return (r.team || 'security') === team && r.exportedAt; });
      var done = exported.filter(function (r) {
        return r.sentAt && !inShift(r, session, team) && !keepOpen(r, new Date());
      });
      var kept = exported.length - done.length;
      if (!done.length) {
        toast(exported.length
          ? 'Laporan shift ini dan yang belum dikirim tetap disimpan.'
          : 'Belum ada laporan yang sudah diexport.');
        return;
      }
      if (!confirm('Hapus ' + done.length + ' laporan yang sudah diexport dan dikirim dari HP?' +
          (kept ? ' (' + kept + ' laporan shift ini / belum dikirim tetap disimpan.)' : ''))) return;
      return logDeletion(done, 'Hapus yang sudah diexport').then(function () {
        return SA.db.removeMany(done.map(function (r) { return r.id; }));
      }).then(function () {
        state.built = null;
        refreshWhere();
        toast(done.length + ' laporan dihapus.');
        goMain();
      });
    });
  });

  /* ── Diagnostics ────────────────────────────────────────────────────── */

  /* BUILD and CACHE_VERSION in sw.js are a PAIR -- bump both on every upload.
     The marker prints both; when they differ, the new version has downloaded
     but the app has not been restarted. */
  var BUILD = 'v80';
  SA.BUILD = BUILD;                        // stamped on every export (SA.sheets.exported)
  var CACHE_PREFIX = 'superapp-laporan-';

  function showVersion() {
    var running = 'kode ' + BUILD;
    function put(text) {
      if (whereLine) text += ' · ' + whereLine;
      $('app-version').textContent = text;
      $('app-version-team').textContent = text;
      $('wt-version').textContent = text;
      $('p-version').textContent = text;
      $('o-version').textContent = text;
      $('m-version').textContent = text;
    }
    if (!window.caches || !caches.keys) { put(running); return; }
    caches.keys().then(function (names) {
      /* By version NUMBER: as text, "v10" sorts before "v9", and the marker
         would name the old cache exactly while a new one is arriving. */
      var mine = names.filter(function (n) { return n.indexOf(CACHE_PREFIX) === 0; })
        .sort(function (a, b) {
          return (parseInt(a.slice(CACHE_PREFIX.length + 1), 10) || 0) -
                 (parseInt(b.slice(CACHE_PREFIX.length + 1), 10) || 0);
        });
      if (!mine.length) { put(running + ' · belum tersimpan offline'); return; }
      var cached = mine[mine.length - 1].replace(CACHE_PREFIX, '');
      put(running + ' · cache ' + cached + (cached === BUILD ? '' : ' · TUTUP APLIKASI & BUKA LAGI'));
    }).catch(function () { put(running); });
  }

  /* Where this copy of the app runs, on every main screen's version line (v36).
     A guard's reports live in ONE copy of the app's storage: on iPhone the
     home-screen icon and Safari are two copies, on Android Chrome and Samsung
     Internet are. "Hours missing at the end of the shift" (Billy, 2026-10-18)
     is settled by a screenshot of this line on the two occasions. */
  var whereLine = '';

  function isStandalone() {
    return window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  }
  function isIos() {
    return /iPhone|iPad|iPod/.test(navigator.userAgent) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  }
  function browserName() {
    var a = navigator.userAgent;
    if (/SamsungBrowser/.test(a)) return 'Samsung Internet';
    if (/; wv\)/.test(a)) return 'WebView (dalam aplikasi lain)';
    if (/EdgA|EdgiOS|Edg\//.test(a)) return 'Edge';
    if (/Firefox|FxiOS/.test(a)) return 'Firefox';
    if (/OPR\/|Opera/.test(a)) return 'Opera';
    if (/CriOS|Chrome\//.test(a)) return 'Chrome';
    if (/Safari\//.test(a)) return 'Safari';
    return 'browser lain';
  }

  var whereBase = null;    // how the app was opened and in which browser: fixed for the run

  /* The phone's data log (v55, Billy 2026-11-02 -- DSP checks gone from a phone
     without anyone pressing Hapus). Two facts, on the version line and in every
     export: since when this copy's storage exists (a browser or cleaner app
     wiping it makes that time jump -- the log itself goes with the wipe), and
     every report deleted here, with how. */
  var dataSince = null;     // {at, fresh}: fresh = the storage was empty when it was first seen
  var DELETE_LOG_MAX = 300;

  function ensureDataSince() {
    return SA.db.getPref('dataSince', null).then(function (known) {
      if (known) { dataSince = known; return; }
      return SA.db.count().then(function (n) {
        // Empty storage: a first install, or a wipe. With reports in it: the update to v55.
        dataSince = { at: SA.timestampOf(new Date()).slice(0, 16), fresh: n === 0 };
        return SA.db.setPref('dataSince', dataSince);
      });
    }).catch(function () {});
  }

  /* Does the phone promise not to clear this app's storage (v67)? Chrome decides by itself -- the icon on the home
     screen is what helps -- so it is asked at every start of a shift, and the answer is on the version line. */
  var persisted = null;
  function askPersist() {
    if (!navigator.storage || !navigator.storage.persist) return Promise.resolve(false);
    return navigator.storage.persist().then(function (yes) {
      $('lock-warn').classList.toggle('hidden', yes || isIos());
      if (persisted === yes) return yes;
      persisted = yes;
      refreshWhere();
      return yes;
    }).catch(function () { return false; });
  }

  /* Locking it (v80). Chrome does not ask the person: it says yes by itself to a site that is on the home screen or may
     send notifications. So the button offers the icon first, then the notifications; the app never sends one. */
  var installPrompt = null;
  window.addEventListener('beforeinstallprompt', function (event) {
    event.preventDefault();              // offered by our own button, with the reason beside it
    installPrompt = event;
  });
  window.addEventListener('appinstalled', function () { askPersist(); });      // the installation takes a moment longer than the choice

  $('lock-now').addEventListener('click', function () {
    var button = this;
    button.disabled = true;
    var say = function (text) { $('lock-text').textContent = text; };
    askPersist().then(function (yes) {
      if (yes || !installPrompt) return yes;
      var offer = installPrompt;
      installPrompt = null;              // Chrome lets each one be used once
      return offer.prompt().then(function () { return offer.userChoice; }).then(askPersist, function () { return false; });
    }).then(function (yes) {
      if (yes || !window.Notification || Notification.permission !== 'default') return yes;
      return Notification.requestPermission().then(askPersist);
    }).then(function (yes) {
      button.disabled = false;
      if (yes) { toast('Laporan di HP ini sudah terkunci.'); return; }
      say(isStandalone() ? 'Belum terkunci. Izinkan notifikasi untuk Laporan Tim di Pengaturan HP, lalu ketuk lagi.'
        : 'Belum terkunci. Di Chrome: titik tiga → Tambahkan ke layar utama. Lalu selalu buka dari ikon itu.');
    }).catch(function () { button.disabled = false; });
  });

  /* The phone began to keep reports well after the shift did (v80): DSP, 17 Dec -- storage empty at 11:14 in a shift of
     08:00, and the Giat sent at 09:15 was in no Excel. Said while the crew can still do something about it. */
  var LATE_MS = 60 * 60 * 1000;

  function renderLate() {
    var bar = $('late-warn');
    var session = currentSession();
    var window_ = session && session.shift ? SA.shiftWindow(session.shiftDate || session.date, session.shift) : null;
    var since = dataSince && dataSince.fresh ? dataSince.at : '';
    var at = since ? SA.parseDate(since.slice(0, 10)) : null;
    if (at) at.setHours(Number(since.slice(11, 13)), Number(since.slice(14, 16)), 0, 0);
    var late = !!(window_ && at && at.getTime() > window_.start.getTime() + LATE_MS && at.getTime() < window_.end.getTime() + LATE_MS);
    bar.classList.toggle('hidden', !late);
    if (late) $('late-text').textContent = 'HP/browser ini baru menyimpan laporan sejak pukul ' + since.slice(11, 16) +
      ', padahal shift mulai ' + SA.hourText(SA.shiftById(session.shift).start) + '.';
  }

  var recovered = 0;        // reports the second copy put back at this start

  /* Died without closing (v67). Each copy of the app holds a lock named after itself and leaves a note of where it was;
     a note whose lock is gone was left by one that never got to close. Counted only when it was on screen, or had
     a form open (the camera in front of it): Android ending an idle app is ordinary. */
  var ALIVE = 'laporan-alive:';
  var aliveId = ALIVE + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  var CRASH_LOG_MAX = 60;

  function noteAlive() {
    var screen = SCREENS.filter(function (s) { return $('screen-' + s).classList.contains('active'); })[0] || '';
    try {
      localStorage.setItem(aliveId, JSON.stringify({ at: SA.timestampOf(new Date()).slice(0, 16), screen: screen,
        hidden: document.hidden, build: BUILD }));
    } catch (e) { /* storage full or blocked: only the diagnosis is lost */ }
  }

  function collectCrashes() {
    if (!navigator.locks || !navigator.locks.query) return Promise.resolve();
    navigator.locks.request(aliveId, function () { return new Promise(function () {}); }).catch(function () {});
    return navigator.locks.query().then(function (locks) {
      var alive = (locks.held || []).concat(locks.pending || []).map(function (l) { return l.name; });
      var dead = [];
      Object.keys(localStorage).forEach(function (key) {
        if (key.indexOf(ALIVE) !== 0 || key === aliveId || alive.indexOf(key) !== -1) return;
        var note = JSON.parse(localStorage.getItem(key) || 'null');
        localStorage.removeItem(key);
        if (note && (!note.hidden || note.screen === 'report')) dead.push(note);
      });
      if (!dead.length) return;
      return SA.db.getPref('crashLog', []).then(function (log) {
        return SA.db.setPref('crashLog', (log || []).concat(dead).slice(-CRASH_LOG_MAX));
      });
    }).catch(function () {});
  }

  /** Writes down what is about to be deleted, and by which button. */
  function logDeletion(records, how) {
    return SA.db.getPref('deleteLog', []).then(function (log) {
      log = (log || []).concat(records.map(function (r) {
        return { at: SA.timestampOf(new Date()).slice(0, 16), how: how, label: moduleOf(r.team).label(r),
                 team: r.team || 'security', date: r.shiftDate || r.date, exported: !!r.exportedAt, sent: !!r.sentAt };
      })).slice(-DELETE_LOG_MAX);
      return SA.db.setPref('deleteLog', log);
    }).catch(function () {});
  }

  /** 'data HP sejak 2026-11-02 15:20 · 3 dihapus (7 hari)' -- empty when there is nothing to say. */
  function dataNote() {
    return Promise.all([SA.db.getPref('deleteLog', []), SA.db.getPref('crashLog', []),
      SA.db.getPref('restoreLog', [])]).then(function (logs) {
      var week = Date.now() - 7 * 24 * 60 * 60 * 1000;
      function ofWeek(log) {
        return (log || []).filter(function (e) { return SA.parseDate(e.at.slice(0, 10)).getTime() >= week; });
      }
      var recent = ofWeek(logs[0]);
      var crashes = ofWeek(logs[1]);
      var parts = [];
      if (dataSince && dataSince.fresh) parts.push('data HP sejak ' + dataSince.at);
      if (recent.length) parts.push(recent.length + ' dihapus (7 hari)');
      if (crashes.length) {
        var camera = crashes.filter(function (c) { return c.hidden; }).length;
        parts.push(crashes.length + '× mati sendiri (7 hari' + (camera ? ', ' + camera + ' saat kamera' : '') + ')');
      }
      var back = ofWeek(logs[2]).reduce(function (sum, e) { return sum + e.n; }, 0);
      if (back) parts.push(back + ' laporan dipulihkan (7 hari)');
      var wiped = ofWeek(logs[2]).filter(function (e) { return e.small; });
      if (wiped.length) parts.push('data dihapus browser ' + wiped[wiped.length - 1].at);
      if (SA.db.unreadable) parts.push(SA.db.unreadable + ' laporan tidak terbaca');
      if (persisted === false) parts.push('penyimpanan belum dikunci');
      return parts.join(' · ');
    }).catch(function () { return ''; });
  }

  function refreshWhere() {
    if (whereBase === null) {
      whereBase = (isStandalone() ? 'ikon layar utama' : 'tab browser') + ' · ' + browserName();
      $('where-warn').classList.toggle('hidden', !(isIos() && !isStandalone()));
      // Inside WhatsApp or another app (v55): its reports live apart from Chrome's
      var inApp = browserName().indexOf('WebView') === 0;
      $('webview-warn').classList.toggle('hidden', !inApp);
      if (inApp) {
        $('webview-open').href = 'intent://' + location.host + location.pathname + location.search +
          '#Intent;scheme=https;package=com.android.chrome;end';
      }
    }
    var where = whereBase;
    return SA.db.count().then(function (n) {
      var line = where + ' · ' + n + ' laporan di HP';
      return dataNote().then(function (note) {
        SA.dataNote = note;                 // stamped on every export too (SA.sheets.exported)
        whereLine = note ? line + ' · ' + note : line;    // one assignment: refreshes may overlap
      });
    }).catch(function () {
      whereLine = where;
    }).then(showVersion);
  }

  function showEnvironment(lineId) {
    var agent = navigator.userAgent;
    var ios = agent.match(/(?:iPhone|iPad|iPod).* OS (\d+)[_.](\d+)/);
    var android = agent.match(/Android (\d+(?:\.\d+)?)/);
    var platform = isIos() ? (ios ? 'iOS ' + ios[1] + '.' + ios[2] : 'iPadOS')
      : android ? 'Android ' + android[1] : (navigator.platform || 'unknown');
    var line = $(lineId);
    line.textContent = [
      isStandalone() ? 'home screen' : 'browser tab',
      platform,
      'share ' + (navigator.share ? 'yes' : 'no'),
      'canShare ' + (navigator.canShare ? 'yes' : 'no'),
      window.isSecureContext ? 'secure' : 'NOT SECURE',
      sharePending ? 'share still open' : 'share idle'
    ].join(' · ');
    line.classList.remove('hidden');
  }

  /* ── Start-up ───────────────────────────────────────────────────────── */

  function init() {
    buildTeamChips();
    buildPostChips();
    renderGps();

    SA.backup.recover().then(function (n) {
      if (!n) return null;
      recovered = n;
      return SA.db.getPref('restoreLog', []).then(function (log) {
        var entry = { at: SA.timestampOf(new Date()).slice(0, 16), n: n };
        if (SA.backup.lostToBrowser) entry.small = SA.backup.lostToBrowser;
        return SA.db.setPref('restoreLog', (log || []).concat([entry]).slice(-60));
      }).catch(function () {});
    }).then(function () { return SA.db.getPref('team', ''); }).then(function (team) {
      state.team = team || '';
      return Promise.all(Object.keys(MODULES).map(function (team) {
        var module = MODULES[team];
        return SA.db.getPref('pastSessions:' + team, {}).then(function (past) {
          pastSessions[team] = past || {};
          return SA.db.getPref(module.prefKey, null);
        }).then(function (session) {
          if (!module.valid(session)) return;
          // A shift saved under a post's old name carries on under the new one.
          if (session.post && SA.canonicalPost(session.post) !== session.post) {
            session.post = SA.canonicalPost(session.post);
            SA.db.setPref(module.prefKey, session);
          }
          if (module.refresh && module.refresh(session)) SA.db.setPref(module.prefKey, session);
          state.sessions[team] = session;
          rememberSession(team);
          SA.photo.preload(module.sessionBadge(session));
        });
      }));
    }).then(function () {
      buildTeamChips();
      buildWtTeamChips();
      buildPatrolChips();
      return SA.db.getPref('patrolAreas', []).then(function (areas) { patrolAreas = areas || []; });
    }).then(function () {
      if (!MODULES[state.team]) { show('team'); return; }
      return reopenForm().then(function (opened) { if (!opened) goMain(); });
    }).then(function () {
      if (recovered) toast(recovered + ' laporan dipulihkan dari cadangan di HP.');
      if (SA.backup.lostToBrowser) {
        $('wiped-n').textContent = String(SA.backup.lostToBrowser);
        $('wiped-warn').classList.remove('hidden');
      }
      ensureDataSince().then(renderLate).then(collectCrashes).then(checkInApp).then(refreshWhere);   // also prints the version line
      // Reports without a second copy get one (the update to v67); old copies go
      // The settings too: the shift running since before the update has no copy yet
      ['team', 'dataSince', 'deleteLog', 'patrolAreas'].concat(Object.keys(MODULES).map(function (team) {
        return MODULES[team].prefKey;
      })).forEach(function (key) {
        SA.db.getPref(key, null).then(function (value) {
          if (value === null) return;
          SA.backup.putNote('pref:' + key, value);
          SA.backup.tracePref(key, value);
        }).catch(function () {});
      });
      setTimeout(function () { SA.db.all().then(function (all) { return SA.backup.tidy(all); }).catch(function () {}); }, 4000);
    }).catch(function (error) {
      show('team');
      toast('Gagal memulai: ' + describe(error) + '. Tutup aplikasi dan buka lagi.');
      refreshWhere();
    });

    SA.geo.watch(function (update) { state.gps = update; renderGps(); });

    // Keeps a shift's photographs from being evicted under storage pressure.
    askPersist();

    // The due line goes stale as the clock moves; refresh it while visible.
    setInterval(function () {
      if (state.session && $('screen-main').classList.contains('active')) renderMain(true);
      if (state.sessions.patrol && $('screen-p-main').classList.contains('active')) renderPatrolMain(true);
    }, 60000);
    window.addEventListener('pagehide', function () {
      saveForm(true);
      try { localStorage.removeItem(aliveId); } catch (e) { /* nothing to clear */ }
    });
    window.addEventListener('pageshow', noteAlive);
    document.addEventListener('visibilitychange', function () {
      noteAlive();
      if (document.hidden) { saveForm(true); return; }
      if (state.session && $('screen-main').classList.contains('active')) renderMain();
      if (state.sessions.patrol && $('screen-p-main').classList.contains('active')) renderPatrolMain();
    });

    SA.db.onChange(refreshWhere);         // the report count follows every add and delete
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('sw.js').then(function (registration) {
        registration.update();
        navigator.serviceWorker.addEventListener('controllerchange', showVersion);
        setTimeout(showVersion, 1500);
      }).catch(showVersion);
    }
  }

  document.addEventListener('DOMContentLoaded', init);
}(window.SA));
