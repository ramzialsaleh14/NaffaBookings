/* Staff portal: issued accounts only.
   Hash routes: #/home · #/bookings · #/new
   Sign in with the username the academy issued; the account behind it is
   <username>@<staffDomain>.
*/
(function () {
  'use strict';

  var U = window.NaffaUtil;
  var I = window.NaffaI18n;
  var B = window.NaffaBackend;
  var CFG = window.NAFFA_CONFIG || {};
  var STAFF_DOMAIN = CFG.staffDomain || 'staff.naffatennis.academy';

  var app = document.getElementById('app');

  var state = {
    date: U.todayISO(),
    board: null,
    loading: false,
    ready: false,
    session: null,
    profile: null,
    route: 'home',
    authError: '',
    busy: false,
    notice: '',
    form: null,
    settingsDraft: null,
    cancelTarget: null,
    connectionError: ''
  };

  function t(key, vars) { return I.t(key, vars); }
  function esc(v) { return U.escapeHtml(v); }
  function lang() { return I.lang(); }

  function toast(message, kind) {
    var root = document.getElementById('toastRoot');
    if (!root) return;
    var node = document.createElement('div');
    node.className = 'toast' + (kind ? ' is-' + kind : '');
    node.textContent = message;
    root.append(node);
    setTimeout(function () { node.remove(); }, 4600);
  }

  function isStaff() {
    return Boolean(state.profile && state.profile.role === 'staff');
  }

  var loadSeq = 0;

  function money(amount) {
    var currency = (state.board && state.board.settings && state.board.settings.currency) || 'JOD';
    return U.money(amount, currency, lang());
  }

  function courtLabel(courtId) {
    var court = (state.board && state.board.courts || []).filter(function (c) { return c.id === courtId; })[0];
    return court ? U.courtName(court, lang()) : '—';
  }

  /* ---------------------------------------------------------------- routing */

  function currentRoute() {
    var hash = String(window.location.hash || '').replace(/^#\/?/, '');
    if (hash === 'bookings') return 'bookings';
    if (hash === 'new') return 'new';
    if (hash === 'settings') return 'settings';
    return 'home';
  }

  function go(hash) {
    if (window.location.hash === hash) { route(); return; }
    window.location.hash = hash;
  }

  function route() {
    var next = currentRoute();
    if (next !== state.route) {
      state.formError = '';
      if (next !== 'settings') state.settingsDraft = null;
    }
    state.route = next;
    if (isStaff()) {
      if (state.route === 'bookings' || state.route === 'home') loadBoard(state.date);
      if (state.route === 'new' && (!state.board || state.board.date !== state.date)) loadBoard(state.date);
      if (state.route === 'settings' && !state.board) loadBoard(state.date);
    }
    render();
  }

  /* ---------------------------------------------------------------- loading */

  function loadBoard(date, force) {
    if (!isStaff()) return;
    if (!force && state.board && state.board.date === date) { render(); return; }
    state.date = date;
    state.loading = true;
    var seq = ++loadSeq;
    render();

    B.staffBoard(date).then(function (board) {
      if (seq !== loadSeq) return;
      state.loading = false;
      state.board = board;
      state.connectionError = '';
      if (state.route === 'new' && !state.form) seedForm(board);
      render();
    }).catch(function (err) {
      if (seq !== loadSeq) return;
      state.loading = false;
      state.connectionError = B.friendlyError(err);
      toast(state.connectionError, 'error');
      render();
    });
  }

  function seedForm(board) {
    var courts = board.courts || [];
    var settings = board.settings || { open_hour: 8, close_hour: 22 };
    state.form = {
      date: board.date || state.date,
      name: '',
      courtId: courts[0] ? courts[0].id : '',
      start: settings.open_hour,
      end: Math.min(settings.open_hour + 1, settings.close_hour)
    };
  }

  function refreshAuth() {
    return B.getSession().then(function (session) {
      state.session = session;
      if (!session) { state.profile = null; return null; }
      return B.profile().then(function (profile) {
        state.profile = profile;
        return profile;
      }).catch(function () {
        state.profile = null;
        return null;
      });
    });
  }

  /* ---------------------------------------------------------------- views */

  function viewLoading() {
    return '<div class="panel" style="margin-top:24px">' +
      '<div class="skeleton loading-block"></div>' +
      '<p class="muted small" style="margin-top:12px">' + esc(t('common.loading')) + '</p></div>';
  }

  function viewNotConfigured() {
    return '<div class="card" style="margin-top:40px">' +
      '<h1>' + esc(t('staff.signInTitle')) + '</h1>' +
      '<p class="muted" style="margin-top:8px">' + esc(t('errors.config')) + '</p>' +
      '<p class="small muted" style="margin-top:12px">js/config.js → supabaseUrl and supabaseAnonKey.</p>' +
    '</div>';
  }

  function viewSignIn() {
    var error = state.authError
      ? '<div class="form-error" style="margin-bottom:16px">' + esc(state.authError) + '</div>' : '';

    return '<div class="staff-signin">' +
      '<a class="back-link" href="index.html"><span class="arrow">←</span> ' + esc(t('staff.backToSite')) + '</a>' +
      '<div class="card">' +
        '<span class="brand-mark" aria-hidden="true">' +
          '<img src="assets/logo-mark.png" alt="" width="339" height="182" />' +
        '</span>' +
        '<h1>' + esc(t('staff.signInTitle')) + '</h1>' +
        '<p class="muted">' + esc(t('staff.signInSub')) + '</p>' +
        error +
        '<form data-form="signin">' +
          '<div class="form-grid">' +
            '<div class="field">' +
              '<label for="s_user">' + esc(t('staff.username')) + '</label>' +
              '<input class="input" id="s_user" name="username" type="text" autocomplete="username" autocapitalize="none" autofocus required />' +
            '</div>' +
            '<div class="field">' +
              '<label for="s_pass">' + esc(t('staff.password')) + '</label>' +
              '<input class="input" id="s_pass" name="password" type="password" autocomplete="current-password" required />' +
            '</div>' +
          '</div>' +
          '<button class="btn btn-primary btn-block btn-lg" type="submit" style="margin-top:18px"' +
            (state.busy ? ' disabled' : '') + '>' +
            esc(state.busy ? t('common.loading') : t('staff.signIn')) + '</button>' +
        '</form>' +
        '<p class="issued-note">' + esc(t('staff.issued')) + '</p>' +
      '</div>' +
    '</div>';
  }

  function viewNotStaff() {
    return '<div class="staff-signin">' +
      '<div class="card" style="text-align:center">' +
        '<h1>' + esc(t('staff.signInTitle')) + '</h1>' +
        '<p class="muted" style="margin-top:8px">' + esc(t('errors.notStaff')) + '</p>' +
        '<button class="btn btn-primary btn-block" type="button" style="margin-top:18px" data-action="sign-out">' +
          esc(t('staff.signOut')) + '</button>' +
      '</div>' +
    '</div>';
  }

  function stats(board) {
    var settings = board.settings || { open_hour: 8, close_hour: 22 };
    var perCourt = settings.close_hour - settings.open_hour;
    var bookings = board.bookings || [];
    var booked = 0;
    var unpaid = 0;
    var collected = 0;
    bookings.forEach(function (b) {
      booked += b.end_hour - b.start_hour;
      if (b.payment_status === 'unpaid') unpaid += 1;
      else collected += Number(b.total) || 0;
    });
    return {
      perCourt: perCourt,
      totalHours: perCourt * (board.courts || []).length,
      booked: booked,
      unpaid: unpaid,
      collected: collected,
      count: bookings.length
    };
  }

  function viewHome() {
    if (!state.board) return viewLoading();
    var board = state.board;
    var s = stats(board);

    var cards = (board.courts || []).map(function (court) {
      var hours = 0;
      (board.bookings || []).forEach(function (b) {
        if (b.court_id === court.id) hours += b.end_hour - b.start_hour;
      });
      var pct = s.perCourt ? Math.round((hours / s.perCourt) * 100) : 0;
      return '<div class="stat-card">' +
        '<span class="k">' + esc(U.courtName(court, lang())) + '</span>' +
        '<span class="v">' + hours + ' <small>/ ' + s.perCourt + '</small></span>' +
        '<span class="small muted">' + esc(t('staff.hoursBooked', { n: hours, total: s.perCourt })) + '</span>' +
        '<span class="bar"><i style="width:' + pct + '%"></i></span>' +
      '</div>';
    }).join('');

    return '<div class="page-head" style="margin-top:8px">' +
        '<h1>' + esc(t('staff.todayTitle')) + '</h1>' +
        '<p>' + esc(t('staff.todaySub', { date: U.formatDateLong(board.date || state.date, lang()) })) + '</p>' +
      '</div>' +

      '<div class="stat-grid">' +
        '<div class="stat-card">' +
          '<span class="k">' + esc(t('staff.statBooked')) + '</span>' +
          '<span class="v">' + s.booked + ' <small>/ ' + s.totalHours + '</small></span>' +
          '<span class="small muted">' + esc(I.hoursLabel(s.booked)) + '</span>' +
        '</div>' +
        '<div class="stat-card">' +
          '<span class="k">' + esc(t('staff.statUnpaid')) + '</span>' +
          '<span class="v">' + s.unpaid + '</span>' +
          '<span class="small muted">' + esc(t('staff.unpaidNote')) + '</span>' +
        '</div>' +
        '<div class="stat-card">' +
          '<span class="k">' + esc(t('staff.statRevenue')) + '</span>' +
          '<span class="v" style="font-size:26px">' + esc(money(s.collected)) + '</span>' +
          '<span class="small muted">' + esc(t('common.paid')) + '</span>' +
        '</div>' +
      '</div>' +

      '<div class="panel" style="margin-top:20px">' +
        '<div class="row-between" style="flex-wrap:wrap;margin-bottom:16px">' +
          '<p class="small muted">' + esc(t('staff.hoursBooked', { n: s.booked, total: s.totalHours })) +
            ' · ' + esc(t('staff.statUnpaid')) + ': ' + s.unpaid + '</p>' +
          '<div class="row" style="flex-wrap:wrap">' +
            '<button type="button" class="btn btn-sm" data-action="reload">' + esc(t('staff.reload')) + '</button>' +
            '<a class="btn btn-sm btn-primary" href="#/bookings">' + esc(t('staff.checkBookings')) + '</a>' +
            '<a class="btn btn-sm btn-accent" href="#/new">' + esc(t('staff.addManually')) + '</a>' +
          '</div>' +
        '</div>' +
        '<div class="stat-grid">' + cards + '</div>' +
      '</div>';
  }

  function viewBookings() {
    if (!state.board) return boardToolbar() + viewLoading();

    var board = state.board;
    var settings = board.settings || { open_hour: 8, close_hour: 22 };
    var courts = board.courts || [];
    var hours = [];
    for (var h = settings.open_hour; h < settings.close_hour; h += 1) hours.push(h);

    var cols = '64px repeat(' + Math.max(courts.length, 1) + ', minmax(150px, 1fr))';

    var head = '<div class="board-head" style="grid-template-columns:' + cols + '">' +
      '<div>' + esc(t('common.time')) + '</div>' +
      courts.map(function (court) {
        return '<div>' + esc(U.courtName(court, lang())) + '</div>';
      }).join('') +
    '</div>';

    var body = '<div class="board" style="grid-template-columns:' + cols + '">';

    hours.forEach(function (hour, index) {
      body += '<div class="board-time" style="grid-column:1; grid-row:' + (index + 1) + '">' +
        esc(U.hourLabel(hour)) + '</div>';
    });

    courts.forEach(function (court, courtIndex) {
      var col = courtIndex + 2;
      var bookings = (board.bookings || []).filter(function (b) { return b.court_id === court.id; });
      var covered = {};

      bookings.forEach(function (b) {
        var startIndex = b.start_hour - settings.open_hour;
        var span = Math.min(b.end_hour, settings.close_hour) - b.start_hour;
        if (span <= 0) return;
        for (var k = 0; k < span; k += 1) covered[startIndex + k] = true;
        body += bookingCell(b, col, startIndex + 1, span);
      });

      hours.forEach(function (hour, index) {
        if (covered[index]) return;
        body += '<div class="board-cell is-available" style="grid-column:' + col + '; grid-row:' + (index + 1) + '">' +
          '<span>' + esc(t('common.available')) + '</span></div>';
      });
    });

    body += '</div>';

    return boardToolbar() +
      '<div class="board-scroll">' + head + body + '</div>' +
      '<div class="legend">' +
        '<span><i class="sw-paid"></i>' + esc(t('status.paid')) + '</span>' +
        '<span><i class="sw-unpaid"></i>' + esc(t('status.unpaid')) + '</span>' +
        '<span><i class="sw-free"></i>' + esc(t('common.available')) + '</span>' +
      '</div>';
  }

  function bookingCell(booking, col, row, span) {
    var cls = 'booking-chip ' + (booking.payment_status === 'paid' ? 'is-paid' : 'is-unpaid') +
      (booking.source === 'manual' ? ' is-manual' : '');

    var actions;
    if (booking.payment_status === 'paid') {
      actions = '<div class="chip-actions">' +
        '<button type="button" class="btn" data-action="mark-unpaid" data-id="' + esc(booking.id) + '">' +
          esc(t('staff.markUnpaid')) + '</button>' +
      '</div>';
    } else {
      actions = '<div class="chip-actions">' +
        '<button type="button" class="btn" data-action="mark-paid" data-id="' + esc(booking.id) + '">' +
          esc(t('staff.markPaid')) + '</button>' +
        '<button type="button" class="btn btn-danger" data-action="delete-booking" data-id="' + esc(booking.id) +
          '" data-ref="' + esc(booking.reference) + '">' + esc(t('staff.delete')) + '</button>' +
      '</div>';
    }

    var tag = booking.source === 'manual'
      ? '<span class="badge badge-manual">' + esc(t('staff.manualTag')) + '</span>'
      : '';

    var phone = booking.customer_phone
      ? '<a class="chip-phone" dir="ltr" href="tel:' + esc(U.normalizePhone(booking.customer_phone)) + '">' +
          esc(U.formatPhone(booking.customer_phone)) + '</a>'
      : '';

    return '<div class="board-cell" style="grid-column:' + col + '; grid-row:' + row + ' / span ' + span + '">' +
      '<div class="' + cls + '">' +
        '<span class="name" dir="auto">' + esc(booking.customer_name) + '</span>' +
        '<span class="time" dir="auto">' + esc(U.rangeLabel(booking.start_hour, booking.end_hour)) +
          ' · ' + esc(booking.reference) + '</span>' +
        phone +
        '<span class="row" style="gap:6px;flex-wrap:wrap;margin-top:4px">' +
          '<span class="badge ' + (booking.payment_status === 'paid' ? 'badge-paid' : 'badge-unpaid') + '">' +
            esc(t(booking.payment_status === 'paid' ? 'status.paid' : 'status.unpaid')) + '</span>' +
          tag +
        '</span>' +
        actions +
      '</div>' +
    '</div>';
  }

  function boardToolbar() {
    return '<div class="page-head">' +
        '<h1>' + esc(t('staff.boardTitle')) + '</h1>' +
        '<p>' + esc(t('staff.boardSub')) + '</p>' +
      '</div>' +
      '<div class="board-toolbar">' +
        '<button type="button" class="icon-btn" data-action="prev-day" aria-label="' + esc(t('common.prev')) + '">‹</button>' +
        '<input class="input date-input" type="date" id="boardDate" value="' + esc(state.date) + '" aria-label="' + esc(t('staff.pickDate')) + '" />' +
        '<button type="button" class="icon-btn" data-action="next-day" aria-label="' + esc(t('common.next')) + '">›</button>' +
        '<button type="button" class="btn btn-sm" data-action="today">' + esc(t('common.today')) + '</button>' +
        '<button type="button" class="btn btn-sm" data-action="reload">' + esc(t('staff.reload')) + '</button>' +
        '<button type="button" class="btn btn-sm" data-action="print">' + esc(t('staff.print')) + '</button>' +
        '<a class="btn btn-sm btn-accent" href="#/new" style="margin-inline-start:auto">' + esc(t('staff.addManually')) + '</a>' +
      '</div>';
  }

  function viewNew() {
    if (!state.board) return viewLoading();
    if (!state.form) seedForm(state.board);

    var board = state.board;
    var settings = board.settings || { open_hour: 8, close_hour: 22 };
    var courts = board.courts || [];
    var form = state.form;

    var hourOptions = function (selected) {
      var out = '';
      for (var h = settings.open_hour; h <= settings.close_hour; h += 1) {
        out += '<option value="' + h + '"' + (Number(selected) === h ? ' selected' : '') + '>' +
          esc(U.hourLabel(h)) + '</option>';
      }
      return out;
    };

    var courtOptions = courts.map(function (court) {
      return '<option value="' + esc(court.id) + '"' + (court.id === form.courtId ? ' selected' : '') + '>' +
        esc(U.courtName(court, lang())) + '</option>';
    }).join('');

    var error = state.formError
      ? '<div class="form-error" style="margin-bottom:16px">' + esc(state.formError) + '</div>' : '';

    return '<div class="page-head">' +
        '<button type="button" class="back-link" data-action="goto" data-href="#/bookings"><span class="arrow">←</span> ' + esc(t('staff.bookings')) + '</button>' +
        '<h1>' + esc(t('staff.newTitle')) + '</h1>' +
        '<p>' + esc(t('staff.newSub')) + '</p>' +
      '</div>' +
      '<div class="card" style="max-width:640px">' +
        error +
        '<form data-form="new-booking">' +
          '<div class="form-grid two">' +
            '<div class="field">' +
              '<label for="nb_date">' + esc(t('common.date')) + '</label>' +
              '<input class="input" id="nb_date" name="date" type="date" value="' + esc(form.date) + '" required />' +
            '</div>' +
            '<div class="field">' +
              '<label for="nb_name">' + esc(t('staff.customerName')) + '</label>' +
              '<input class="input" id="nb_name" name="name" type="text" value="' + esc(form.name) + '" required />' +
            '</div>' +
            '<div class="field">' +
              '<label for="nb_court">' + esc(t('staff.court')) + '</label>' +
              '<select class="select" id="nb_court" name="courtId" required>' + courtOptions + '</select>' +
            '</div>' +
            '<div class="field">' +
              '<label for="nb_phone">' + esc(t('auth.phone')) + ' <span class="muted">(' + esc(t('common.optional')) + ')</span></label>' +
              '<input class="input" id="nb_phone" name="phone" type="tel" placeholder="+962 79 123 4567" value="' + esc(form.phone || '') + '" />' +
            '</div>' +
            '<div class="field">' +
              '<label for="nb_start">' + esc(t('staff.fromHour')) + '</label>' +
              '<select class="select" id="nb_start" name="start" required>' + hourOptions(form.start) + '</select>' +
            '</div>' +
            '<div class="field">' +
              '<label for="nb_end">' + esc(t('staff.toHour')) + '</label>' +
              '<select class="select" id="nb_end" name="end" required>' + hourOptions(form.end) + '</select>' +
            '</div>' +
          '</div>' +
          '<button class="btn btn-primary btn-lg" type="submit" style="margin-top:20px"' +
            (state.busy ? ' disabled' : '') + '>' +
            esc(state.busy ? t('common.saving') : t('staff.saveBooking')) + '</button>' +
        '</form>' +
      '</div>';
  }

  /* ---------------------------------------------------------------- settings */

  function viewSettings() {
    if (!state.board) return viewLoading();

    var s = state.board.settings || {};
    var courts = state.board.courts || [];
    var draft = state.settingsDraft;

    var values = {
      academyName: draft ? draft.academyName : (s.academy_name || ''),
      phone: draft ? draft.phone : (s.phone || ''),
      cliqAlias: draft ? draft.cliqAlias : (s.cliq_alias || ''),
      address: draft ? draft.address : (s.address || ''),
      openHour: draft ? draft.openHour : (s.open_hour == null ? 8 : s.open_hour),
      closeHour: draft ? draft.closeHour : (s.close_hour == null ? 22 : s.close_hour),
      nightFromHour: draft ? draft.nightFromHour : (s.night_from_hour == null ? 18 : s.night_from_hour),
      requireVerification: draft
        ? draft.requireVerification
        : Boolean(s.require_verification)
    };

    var hourOptions = function (selected, min, max) {
      var out = '';
      for (var h = min; h <= max; h += 1) {
        out += '<option value="' + h + '"' + (Number(selected) === h ? ' selected' : '') + '>' +
          esc(h === 24 ? '24:00' : U.hourLabel(h)) + '</option>';
      }
      return out;
    };

    var rows = courts.map(function (court) {
      var saved = draft && draft.courts
        ? draft.courts.filter(function (c) { return c.id === court.id; })[0]
        : null;
      var value = saved || {
        name: court.name,
        name_ar: court.name_ar || '',
        price_per_hour: court.price_per_hour,
        night_price_per_hour: court.night_price_per_hour
      };
      return '<div class="court-price-row" data-court-row="' + esc(court.id) + '">' +
        '<div class="field">' +
          '<label>' + esc(t('staff.courtName')) + '</label>' +
          '<input class="input" data-field="name" type="text" value="' + esc(value.name) + '" required />' +
        '</div>' +
        '<div class="field">' +
          '<label>' + esc(t('staff.courtNameAr')) + '</label>' +
          '<input class="input" data-field="nameAr" type="text" dir="rtl" value="' + esc(value.name_ar || '') + '" />' +
        '</div>' +
        '<div class="field">' +
          '<label>' + esc(t('staff.dayPrice')) + '</label>' +
          '<input class="input" data-field="day" type="number" min="0" step="0.5" value="' + esc(value.price_per_hour) + '" required />' +
        '</div>' +
        '<div class="field">' +
          '<label>' + esc(t('staff.nightPrice')) + '</label>' +
          '<input class="input" data-field="night" type="number" min="0" step="0.5" value="' + esc(value.night_price_per_hour) + '" required />' +
        '</div>' +
      '</div>';
    }).join('');

    var error = state.formError
      ? '<div class="form-error" style="margin-bottom:16px">' + esc(state.formError) + '</div>' : '';

    return '<div class="page-head">' +
        '<h1>' + esc(t('staff.settingsTitle')) + '</h1>' +
        '<p>' + esc(t('staff.settingsSub')) + '</p>' +
      '</div>' +
      '<form data-form="settings" style="max-width:880px">' +
        error +

        '<div class="card">' +
          '<h2 style="font-size:17px">' + esc(t('staff.details')) + '</h2>' +
          '<div class="form-grid two">' +
            '<div class="field">' +
              '<label for="st_name">' + esc(t('staff.academyName')) + '</label>' +
              '<input class="input" id="st_name" name="academyName" type="text" value="' + esc(values.academyName) + '" required />' +
            '</div>' +
            '<div class="field">' +
              '<label for="st_phone">' + esc(t('staff.contactPhone')) + '</label>' +
              '<input class="input" id="st_phone" name="phone" type="tel" value="' + esc(values.phone) + '" />' +
            '</div>' +
            '<div class="field">' +
              '<label for="st_cliq">' + esc(t('staff.cliqAlias')) + '</label>' +
              '<input class="input" id="st_cliq" name="cliqAlias" type="text" value="' + esc(values.cliqAlias) + '" />' +
            '</div>' +
            '<div class="field">' +
              '<label for="st_address">' + esc(t('staff.address')) + '</label>' +
              '<input class="input" id="st_address" name="address" type="text" value="' + esc(values.address) + '" />' +
            '</div>' +
          '</div>' +
        '</div>' +

        '<div class="card">' +
          '<h2 style="font-size:17px">' + esc(t('staff.hoursTitle')) + '</h2>' +
          '<div class="form-grid three">' +
            '<div class="field">' +
              '<label for="st_open">' + esc(t('staff.openHour')) + '</label>' +
              '<select class="select" id="st_open" name="openHour">' + hourOptions(values.openHour, 0, 23) + '</select>' +
            '</div>' +
            '<div class="field">' +
              '<label for="st_close">' + esc(t('staff.closeHour')) + '</label>' +
              '<select class="select" id="st_close" name="closeHour">' + hourOptions(values.closeHour, 1, 24) + '</select>' +
            '</div>' +
            '<div class="field">' +
              '<label for="st_night">' + esc(t('staff.nightFrom')) + '</label>' +
              '<select class="select" id="st_night" name="nightFromHour">' + hourOptions(values.nightFromHour, 0, 24) + '</select>' +
            '</div>' +
          '</div>' +
          '<p class="hour-hint" style="margin-top:10px">' +
            esc(t('staff.pricingHint', {
              time: U.hourLabel(values.nightFromHour)
            })) +
          '</p>' +
        '</div>' +

        '<div class="card">' +
          '<h2 style="font-size:17px">' + esc(t('staff.phoneVerifyTitle')) + '</h2>' +
          '<label class="check-row" for="st_require_phone">' +
            '<input type="checkbox" id="st_require_phone" name="requireVerification"' +
              (values.requireVerification ? ' checked' : '') + ' />' +
            '<span>' +
              '<strong>' + esc(t('staff.requirePhone')) + '</strong>' +
              '<small>' + esc(t('staff.requirePhoneHint')) + '</small>' +
            '</span>' +
          '</label>' +
        '</div>' +

        '<div class="card">' +
          '<h2 style="font-size:17px">' + esc(t('staff.pricesTitle')) + '</h2>' +
          rows +
        '</div>' +

        '<div class="row" style="margin-top:16px">' +
          '<button class="btn btn-primary btn-lg" type="submit"' + (state.busy ? ' disabled' : '') + '>' +
            esc(state.busy ? t('common.saving') : t('staff.saveSettings')) +
          '</button>' +
        '</div>' +
      '</form>';
  }

  /* ---------------------------------------------------------------- render */

  function render() {
    if (!app) return;

    var html;
    if (!state.ready) {
      html = viewLoading();
    } else if (!B.configured()) {
      html = viewNotConfigured();
    } else if (!state.session) {
      html = viewSignIn();
    } else if (!isStaff()) {
      html = viewNotStaff();
    } else if (state.route === 'bookings') {
      html = viewBookings();
    } else if (state.route === 'new') {
      html = viewNew();
    } else if (state.route === 'settings') {
      html = viewSettings();
    } else {
      html = viewHome();
    }

    app.innerHTML = html + cancelDialog();
    updateChrome();
  }

  /* Reception types the reason before the booking disappears; it is stored on
     the notification, shown in the customer's Messages and emailed to them. */
  function cancelDialog() {
    var target = state.cancelTarget;
    if (!target) return '';
    return '<div class="modal-backdrop" data-action="cancel-close">' +
      '<form class="modal card" data-form="cancel" role="dialog" aria-modal="true" aria-labelledby="cancelTitle">' +
        '<h2 id="cancelTitle">' + esc(t('staff.cancelTitle', { ref: target.reference })) + '</h2>' +
        '<p class="muted small">' + esc(t('staff.cancelSub')) + '</p>' +
        (target.error ? '<div class="form-error" style="margin-top:12px">' + esc(target.error) + '</div>' : '') +
        '<div class="field" style="margin-top:14px">' +
          '<label for="cancelNote">' + esc(t('staff.cancelNote')) + '</label>' +
          '<textarea class="input" id="cancelNote" name="note" rows="3" maxlength="500" ' +
            'placeholder="' + esc(t('staff.cancelNotePlaceholder')) + '"' +
            (target.busy ? ' disabled' : '') + '>' + esc(target.note || '') + '</textarea>' +
          '<span class="hint">' + esc(t('staff.cancelNoteHint')) + '</span>' +
        '</div>' +
        '<div class="modal-actions">' +
          '<button type="button" class="btn" data-action="cancel-dismiss"' + (target.busy ? ' disabled' : '') + '>' +
            esc(t('common.cancel')) + '</button>' +
          '<button type="submit" class="btn btn-danger"' + (target.busy ? ' disabled' : '') + '>' +
            esc(t('staff.cancelConfirmBtn')) + '</button>' +
        '</div>' +
      '</form>' +
    '</div>';
  }

  function updateChrome() {
    var who = document.getElementById('staffWho');
    var whoName = document.getElementById('staffWhoName');
    var signOut = document.getElementById('staffSignOut');
    var nav = document.getElementById('staffNav');

    var signedIn = state.ready && state.session && isStaff();
    var settings = (state.board && state.board.settings) || {};

    if (settings.academy_name) {
      document.querySelectorAll('[data-brand-name]').forEach(function (node) {
        node.textContent = settings.academy_name;
      });
      var hasAcademyWord = /academy|أكاديمية/i.test(settings.academy_name);
      document.querySelectorAll('.brand-text small').forEach(function (node) {
        node.hidden = hasAcademyWord;
      });
      var title = settings.academy_name + ' — ' + t('nav.staff');
      if (document.title !== title) document.title = title;
    }

    var address = document.getElementById('footerAddress');
    if (address && settings.address) address.textContent = settings.address;

    if (who) who.hidden = !signedIn;
    if (signOut) signOut.hidden = !signedIn;
    if (whoName) whoName.textContent = signedIn ? (state.profile.full_name || state.profile.username || '') : '';
    if (nav) nav.hidden = !signedIn;

    document.querySelectorAll('[data-nav]').forEach(function (link) {
      link.classList.toggle('is-active', link.getAttribute('data-nav') === state.route);
    });
  }

  /* ---------------------------------------------------------------- actions */

  function signIn(form) {
    var data = new FormData(form);
    var username = String(data.get('username') || '').trim();
    var password = String(data.get('password') || '');
    if (!username || !password) return;

    var email = username.indexOf('@') === -1 ? username + '@' + STAFF_DOMAIN : username;

    state.busy = true;
    state.authError = '';
    render();

    B.signIn(email, password).then(function () {
      return refreshAuth();
    }).then(function () {
      state.busy = false;
      if (!isStaff()) {
        return B.signOut().then(function () {
          state.session = null;
          state.profile = null;
          state.authError = t('errors.notStaff');
          render();
        });
      }
      go('#/home');
      return null;
    }).catch(function (err) {
      state.busy = false;
      state.authError = B.friendlyError(err);
      render();
    });
  }

  function deleteBooking(id, reference) {
    state.cancelTarget = { id: id, reference: reference || '', note: '', error: '', busy: false };
    render();
  }

  function closeCancelDialog() {
    state.cancelTarget = null;
    render();
  }

  function confirmCancel(form) {
    var target = state.cancelTarget;
    if (!target || target.busy) return;
    var data = new FormData(form);
    var note = String(data.get('note') || '').trim();
    target.note = note;
    target.error = '';
    target.busy = true;
    render();

    B.staffCancelBooking(target.id, note).then(function (result) {
      target.busy = false;
      state.cancelTarget = null;
      toast(t('staff.deleted', { ref: target.reference }), 'ok');
      loadBoard(state.date, true);
      return notifyCancelled(result, note);
    }).catch(function (err) {
      if (state.cancelTarget) {
        state.cancelTarget.busy = false;
        state.cancelTarget.error = B.friendlyError(err);
      }
      render();
    });
  }

  /* The booking is already gone at this point, so a mail failure must never
     look like a failed cancellation — reception gets told to phone instead. */
  function notifyCancelled(result, note) {
    var booking = result || {};
    if (!booking.customer_email) {
      toast(t('staff.cancelNoEmail'), 'error');
      return Promise.resolve(false);
    }
    return B.sendCancelEmail(booking, note).then(function (sent) {
      if (sent) toast(t('staff.cancelEmailSent', { email: booking.customer_email }), 'ok');
      else toast(t('staff.cancelEmailFailed', { email: booking.customer_email }), 'error');
      return sent;
    });
  }

  function markPaid(id) {
    state.busy = true;
    render();
    B.staffSetPayment(id, 'paid').then(function (row) {
      state.busy = false;
      toast(t('staff.markedPaid', { ref: row.reference }), 'ok');
      loadBoard(state.date, true);
    }).catch(function (err) {
      state.busy = false;
      toast(B.friendlyError(err), 'error');
      render();
    });
  }

  function markUnpaid(id) {
    state.busy = true;
    render();
    B.staffSetPayment(id, 'unpaid').then(function (row) {
      state.busy = false;
      toast(t('staff.markedUnpaid', { ref: row.reference }), 'ok');
      loadBoard(state.date, true);
    }).catch(function (err) {
      state.busy = false;
      toast(B.friendlyError(err), 'error');
      render();
    });
  }

  function saveBooking(form) {
    var data = new FormData(form);
    var payload = {
      date: String(data.get('date') || ''),
      name: String(data.get('name') || '').trim(),
      courtId: String(data.get('courtId') || ''),
      start: Number(data.get('start')),
      end: Number(data.get('end')),
      phone: String(data.get('phone') || '').trim()
    };

    state.form = { date: payload.date, name: payload.name, courtId: payload.courtId, start: payload.start, end: payload.end, phone: payload.phone };
    state.formError = '';

    if (!payload.date) { state.formError = t('errors.invalidDate'); render(); return; }
    if (payload.name.length < 2) { state.formError = t('errors.invalidName'); render(); return; }
    if (!(payload.end > payload.start)) { state.formError = t('errors.invalidHours'); render(); return; }
    if (payload.phone) {
      var phoneCheck = U.validatePhone(payload.phone);
      if (!phoneCheck.ok) { state.formError = t('errors.phoneInvalid'); render(); return; }
      payload.phone = phoneCheck.e164;
    }

    state.busy = true;
    render();

    B.staffCreateBooking(payload).then(function (booking) {
      state.busy = false;
      toast(t('staff.saved', { ref: booking.reference }), 'ok');
      state.form = null;
      state.board = null;
      state.date = payload.date;
      go('#/bookings');
    }).catch(function (err) {
      state.busy = false;
      state.formError = B.friendlyError(err);
      toast(state.formError, 'error');
      render();
    });
  }

  function saveSettings(form) {
    var data = new FormData(form);
    var payload = {
      academyName: String(data.get('academyName') || '').trim(),
      phone: String(data.get('phone') || '').trim(),
      cliqAlias: String(data.get('cliqAlias') || '').trim(),
      address: String(data.get('address') || '').trim(),
      openHour: Number(data.get('openHour')),
      closeHour: Number(data.get('closeHour')),
      nightFromHour: Number(data.get('nightFromHour'))
    };
    payload.requireVerification = Boolean(data.get('requireVerification'));

    var courts = [];
    form.querySelectorAll('[data-court-row]').forEach(function (row) {
      courts.push({
        id: row.getAttribute('data-court-row'),
        name: row.querySelector('[data-field="name"]').value.trim(),
        name_ar: row.querySelector('[data-field="nameAr"]').value.trim(),
        price_per_hour: Number(row.querySelector('[data-field="day"]').value),
        night_price_per_hour: Number(row.querySelector('[data-field="night"]').value)
      });
    });

    state.settingsDraft = Object.assign({}, payload, { courts: courts });
    state.formError = '';

    var badCourt = courts.some(function (court) {
      return court.name.length < 2 || court.price_per_hour < 0 || court.night_price_per_hour < 0 ||
        !isFinite(court.price_per_hour) || !isFinite(court.night_price_per_hour);
    });

    if (payload.academyName.length < 2) {
      state.formError = t('errors.nameRequired');
    } else if (!(payload.closeHour > payload.openHour)) {
      state.formError = t('errors.invalidHours');
    } else if (payload.nightFromHour < payload.openHour || payload.nightFromHour > payload.closeHour) {
      state.formError = t('errors.invalidHours');
    } else if (badCourt) {
      state.formError = t('errors.invalidPrice');
    }

    if (state.formError) { render(); return; }

    state.busy = true;
    render();

    B.staffUpdateSettings(payload).then(function () {
      return B.staffUpdateCourts(courts);
    }).then(function () {
      state.busy = false;
      state.settingsDraft = null;
      state.form = null;
      state.board = null;
      toast(t('staff.settingsSaved'), 'ok');
      loadBoard(state.date, true);
    }).catch(function (err) {
      state.busy = false;
      state.formError = B.friendlyError(err);
      toast(state.formError, 'error');
      render();
    });
  }

  function signOut() {
    B.signOut().then(function () {
      state.session = null;
      state.profile = null;
      state.board = null;
      state.form = null;
      state.authError = '';
      state.date = U.todayISO();
      go('#/home');
    }).catch(function (err) {
      toast(B.friendlyError(err), 'error');
    });
  }

  /* ---------------------------------------------------------------- events */

  function wire() {
    document.addEventListener('click', function (ev) {
      var trigger = ev.target.closest('[data-action]');
      if (!trigger) return;
      var action = trigger.getAttribute('data-action');

      if (action === 'goto') {
        ev.preventDefault();
        go(trigger.getAttribute('data-href') || '#/home');
        return;
      }
      if (action === 'sign-out') { signOut(); return; }
      if (action === 'reload') { loadBoard(state.date, true); return; }
      if (action === 'today') {
        state.date = U.todayISO();
        state.board = null;
        go('#/bookings');
        loadBoard(state.date, true);
        return;
      }
      if (action === 'prev-day') { loadBoard(U.addDays(state.date, -1), true); return; }
      if (action === 'next-day') { loadBoard(U.addDays(state.date, 1), true); return; }
      if (action === 'print') { window.print(); return; }
      if (action === 'delete-booking') {
        deleteBooking(trigger.getAttribute('data-id'), trigger.getAttribute('data-ref'));
        return;
      }
      if (action === 'cancel-close') {
        /* Only the backdrop itself dismisses: a click on the dialog's own
           buttons bubbles up here and must not close anything. */
        if (ev.target !== trigger) return;
        if (state.cancelTarget && state.cancelTarget.busy) return;
        closeCancelDialog();
        return;
      }
      if (action === 'cancel-dismiss') {
        ev.preventDefault();
        if (state.cancelTarget && state.cancelTarget.busy) return;
        closeCancelDialog();
        return;
      }
      if (action === 'mark-paid') { markPaid(trigger.getAttribute('data-id')); return; }
      if (action === 'mark-unpaid') { markUnpaid(trigger.getAttribute('data-id')); return; }
      if (action === 'toggle-menu') {
        var nav = document.getElementById('staffNav');
        if (nav) nav.classList.toggle('is-open');
      }
    });

    document.addEventListener('change', function (ev) {
      if (ev.target.id === 'boardDate') {
        var value = ev.target.value;
        if (U.isValidISO(value)) loadBoard(value, true);
        return;
      }
      if (ev.target.form && ev.target.form.getAttribute('data-form') === 'new-booking' && state.form) {
        var data = new FormData(ev.target.form);
        state.form.date = String(data.get('date') || state.form.date);
        state.form.name = String(data.get('name') || '');
        state.form.courtId = String(data.get('courtId') || state.form.courtId);
        state.form.start = Number(data.get('start'));
        state.form.end = Number(data.get('end'));
        state.form.phone = String(data.get('phone') || '');
      }
    });

    document.addEventListener('submit', function (ev) {
      var form = ev.target.closest('form[data-form]');
      if (!form) return;
      ev.preventDefault();
      var kind = form.getAttribute('data-form');
      if (kind === 'signin') signIn(form);
      else if (kind === 'new-booking') saveBooking(form);
      else if (kind === 'settings') saveSettings(form);
      else if (kind === 'cancel') { ev.stopPropagation(); confirmCancel(form); }
    });

    var menuBtn = document.getElementById('menuBtn');
    if (menuBtn) {
      menuBtn.addEventListener('click', function () {
        var nav = document.getElementById('staffNav');
        if (!nav) return;
        var open = nav.classList.toggle('is-open');
        menuBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
      });
    }

    var langBtn = document.getElementById('langToggle');
    if (langBtn) {
      langBtn.addEventListener('click', function () {
        I.setLang(lang() === 'ar' ? 'en' : 'ar');
        applyLanguage();
        render();
      });
    }

    var signOutBtn = document.getElementById('staffSignOut');
    if (signOutBtn) signOutBtn.addEventListener('click', signOut);

    window.addEventListener('hashchange', route);

    if (B.configured()) {
      B.subscribeBookings(function () {
        if (isStaff() && state.board) loadBoard(state.date, true);
      });
    }
  }

  function applyLanguage() {
    I.setLang(I.lang());
    I.apply(document);
    var langBtn = document.getElementById('langToggle');
    if (langBtn) langBtn.textContent = lang() === 'ar' ? 'English' : 'العربية';
    var year = document.getElementById('year');
    if (year) year.textContent = String(new Date().getFullYear());
  }

  function start() {
    applyLanguage();
    wire();

    if (!B.configured()) {
      state.ready = true;
      render();
      return;
    }

    B.ensureClient()
      .then(refreshAuth)
      .then(function () {
        state.ready = true;
        if (isStaff()) state.date = U.todayISO();
        route();
      })
      .catch(function (err) {
        state.ready = true;
        state.authError = B.friendlyError(err);
        render();
      });

    B.onAuthStateChange(function (event, session) {
      if (event === 'SIGNED_OUT') {
        state.session = null;
        state.profile = null;
        state.board = null;
        render();
      } else if (event === 'SIGNED_IN' && session && !state.profile) {
        refreshAuth().then(render);
      }
    }).catch(function () {});
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }
}());
