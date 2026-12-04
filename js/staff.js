/* Staff portal: issued accounts only.
   Hash routes: #/home · #/bookings · #/memberships · #/new · #/settings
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
    dash: null,
    memberships: null,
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
    memberTarget: null,
    memberForm: null,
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

  function settingsNow() {
    return (state.board && state.board.settings) ||
      (state.dash && state.dash.settings) || {};
  }

  function courtsNow() {
    return (state.board && state.board.courts) ||
      (state.dash && state.dash.courts) || [];
  }

  function money(amount) {
    var currency = settingsNow().currency || 'JOD';
    return U.money(amount, currency, lang());
  }

  function courtLabel(courtId) {
    var court = courtsNow().filter(function (c) { return c.id === courtId; })[0];
    return court ? U.courtName(court, lang()) : '—';
  }

  /* "just now" / "12 min ago" / "3 h ago" for a timestamptz string. */
  function relativeTime(iso) {
    var then = Date.parse(iso || '');
    if (!isFinite(then)) return '';
    var minutes = Math.round((Date.now() - then) / 60000);
    if (minutes < 1) return t('staff.justNow');
    if (minutes < 60) return t('staff.minutesAgo', { n: minutes });
    var hours = Math.round(minutes / 60);
    if (hours < 24) return t('staff.hoursAgo', { n: hours });
    return t('staff.daysAgo', { n: Math.round(hours / 24) });
  }

  /* Today / Tomorrow / "1 Dec 2026" for a booking date. */
  function dayLabel(iso) {
    var today = U.todayISO();
    if (iso === today) return t('common.today');
    if (iso === U.addDays(today, 1)) return t('common.tomorrow');
    return U.formatDateShort(iso, lang());
  }

  /* A customer booking arrives over realtime: show it straight away. */
  function announceBooking(booking) {
    toast(t('staff.newBookingToast', {
      name: booking.customer_name || '',
      court: courtLabel(booking.court_id),
      date: dayLabel(booking.booking_date),
      time: U.rangeLabel(booking.start_hour, booking.end_hour)
    }), 'ok');
  }

  function trainingBadge(booking) {
    if (!booking || !booking.is_training) return '';
    var label = t('staff.trainingTag');
    if (booking.staff_name) label += ' · ' + booking.staff_name;
    return '<span class="badge badge-training">' + esc(label) + '</span>';
  }

  function paymentBadge(booking) {
    return '<span class="badge ' + (booking.payment_status === 'paid' ? 'badge-paid' : 'badge-unpaid') + '">' +
      esc(t(booking.payment_status === 'paid' ? 'status.paid' : 'status.unpaid')) + '</span>';
  }

  /* ---------------------------------------------------------------- routing */

  function currentRoute() {
    var hash = String(window.location.hash || '').replace(/^#\/?/, '');
    if (hash === 'bookings') return 'bookings';
    if (hash === 'memberships') return 'memberships';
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
      state.memberTarget = null;
      if (next !== 'settings') state.settingsDraft = null;
    }
    state.route = next;
    if (isStaff()) {
      if (state.route === 'home') loadDashboard();
      if (state.route === 'bookings') loadBoard(state.date);
      if (state.route === 'new' && (!state.board || state.board.date !== state.date)) loadBoard(state.date);
      if (state.route === 'settings' && !state.board) loadBoard(state.date);
      if (state.route === 'memberships') loadMemberships();
    }
    render();
  }

  /* ---------------------------------------------------------------- loading */

  function loadDashboard(force) {
    if (!isStaff()) return;
    if (!force && state.dash) { render(); return; }
    state.loading = true;
    var seq = ++loadSeq;
    render();

    B.staffDashboard().then(function (dash) {
      if (seq !== loadSeq) return;
      state.loading = false;
      state.dash = dash;
      state.connectionError = '';
      render();
    }).catch(function (err) {
      if (seq !== loadSeq) return;
      state.loading = false;
      state.connectionError = B.friendlyError(err);
      toast(state.connectionError, 'error');
      render();
    });
  }

  function loadMemberships(force) {
    if (!isStaff()) return;
    if (!force && state.memberships) { render(); return; }
    state.loading = true;
    var seq = ++loadSeq;
    render();

    B.staffMemberships().then(function (data) {
      if (seq !== loadSeq) return;
      state.loading = false;
      state.memberships = data;
      state.connectionError = '';
      if (!state.memberForm) seedMemberForm(data);
      render();
    }).catch(function (err) {
      if (seq !== loadSeq) return;
      state.loading = false;
      state.connectionError = B.friendlyError(err);
      toast(state.connectionError, 'error');
      render();
    });
  }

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
      state.dash = null;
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
      end: Math.min(settings.open_hour + 1, settings.close_hour),
      phone: '',
      training: false,
      staffId: ''
    };
  }

  function seedMemberForm(data) {
    var customers = (data && data.customers) || [];
    var today = U.todayISO();
    state.memberForm = {
      userId: customers[0] ? customers[0].id : '',
      start: today,
      end: U.addDays(today, 30)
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
    var bookings = board.bookings || board.today || [];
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

  function daysLeftLabel(days) {
    if (!days || days <= 0) return t('staff.memberEndsToday');
    if (days === 1) return t('staff.memberOneDay');
    return t('staff.memberDaysLeft', { n: days });
  }

  function membershipBadge(membership) {
    var s = U.membershipState(membership, U.todayISO());
    if (s.state === 'active') {
      return '<span class="badge badge-paid">' + esc(t('staff.memberActive')) + '</span>';
    }
    if (s.state === 'expiring') {
      return '<span class="badge badge-unpaid">' + esc(daysLeftLabel(s.daysLeft)) + '</span>';
    }
    if (s.state === 'upcoming') {
      return '<span class="badge badge-manual">' +
        esc(t('staff.memberUpcoming', { date: U.formatDateShort(membership.starts_on, lang()) })) + '</span>';
    }
    return '<span class="badge badge-ghost">' +
      esc(t('staff.memberExpired', { date: U.formatDateShort(membership.ends_on, lang()) })) + '</span>';
  }

  function feedEmpty(message) {
    return '<div class="empty" style="padding:24px 16px">' + esc(message) + '</div>';
  }

  function viewHome() {
    if (!state.dash) return viewLoading();
    var dash = state.dash;
    var s = stats(dash);
    var soonDays = (dash.counts && dash.counts.soon_days) || U.MEMBERSHIP_SOON_DAYS;
    var activeMembers = (dash.counts && dash.counts.members_active) || 0;

    var courtCards = (dash.courts || []).map(function (court) {
      var hours = 0;
      (dash.today || []).forEach(function (b) {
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

    var upcoming = (dash.upcoming || []).map(function (b) {
      return '<div class="feed-item">' +
        '<div class="feed-when">' +
          '<strong>' + esc(dayLabel(b.booking_date)) + '</strong>' +
          '<span>' + esc(U.rangeLabel(b.start_hour, b.end_hour)) + '</span>' +
        '</div>' +
        '<div class="grow">' +
          '<strong dir="auto">' + esc(b.customer_name) + '</strong>' +
          '<p class="small muted">' + esc(b.court_name || courtLabel(b.court_id)) +
            ' · ' + esc(b.reference) + '</p>' +
          '<div class="tag-row">' + paymentBadge(b) + trainingBadge(b) + '</div>' +
        '</div>' +
      '</div>';
    }).join('');

    var recent = (dash.recent || []).map(function (b) {
      var sourceTag = '<span class="badge badge-ghost">' +
        esc(t(b.source === 'manual' ? 'common.manual' : 'common.online')) + '</span>';
      return '<div class="feed-item">' +
        '<div class="grow">' +
          '<strong dir="auto">' + esc(b.customer_name) + '</strong>' +
          '<p class="small muted">' + esc(b.court_name || courtLabel(b.court_id)) +
            ' · ' + esc(dayLabel(b.booking_date)) + ' ' + esc(U.rangeLabel(b.start_hour, b.end_hour)) + '</p>' +
          '<div class="tag-row">' + paymentBadge(b) + trainingBadge(b) +
            '<span class="badge badge-ghost">' + esc(relativeTime(b.created_at)) + '</span>' + sourceTag +
          '</div>' +
        '</div>' +
      '</div>';
    }).join('');

    var expiring = (dash.expiring || []).map(function (m) {
      var phone = m.phone
        ? '<a class="small" dir="ltr" href="tel:' + esc(U.normalizePhone(m.phone)) + '">' +
            esc(U.formatPhone(m.phone)) + '</a>'
        : '';
      return '<div class="feed-item">' +
        '<div class="feed-when">' +
          '<strong>' + esc(U.formatDateShort(m.ends_on, lang())) + '</strong>' +
          '<span>' + esc(daysLeftLabel(m.days_left)) + '</span>' +
        '</div>' +
        '<div class="grow">' +
          '<strong dir="auto">' + esc(m.full_name) + '</strong>' +
          (phone ? '<p class="small muted">' + phone + '</p>' : '') +
        '</div>' +
      '</div>';
    }).join('');

    return '<div class="page-head" style="margin-top:8px">' +
        '<h1>' + esc(t('staff.todayTitle')) + '</h1>' +
        '<p>' + esc(t('staff.todaySub', { date: U.formatDateLong(dash.date || state.date, lang()) })) + '</p>' +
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
        '<div class="stat-card">' +
          '<span class="k">' + esc(t('staff.statMembers')) + '</span>' +
          '<span class="v">' + activeMembers + '</span>' +
          '<span class="small muted">' + esc(t('staff.memberships')) + '</span>' +
        '</div>' +
      '</div>' +

      '<div class="dash-grid" style="margin-top:20px">' +
        '<div class="panel">' +
          '<div class="panel-head">' +
            '<div>' +
              '<h2>' + esc(t('staff.upcomingTitle')) + '</h2>' +
              '<p class="small muted" style="margin-top:4px">' + esc(t('staff.upcomingSub')) + '</p>' +
            '</div>' +
            '<a class="btn btn-sm" href="#/bookings">' + esc(t('staff.checkBookings')) + '</a>' +
          '</div>' +
          '<div class="feed">' +
            (upcoming || feedEmpty(t('staff.noUpcoming'))) +
          '</div>' +
        '</div>' +

        '<div class="panel">' +
          '<div class="panel-head">' +
            '<div>' +
              '<h2>' + esc(t('staff.newBookingsTitle')) + '</h2>' +
              '<p class="small muted" style="margin-top:4px">' + esc(t('staff.newBookingsSub')) + '</p>' +
            '</div>' +
          '</div>' +
          '<div class="feed">' +
            (recent || feedEmpty(t('staff.noRecent'))) +
          '</div>' +
        '</div>' +
      '</div>' +

      '<div class="panel" style="margin-top:16px">' +
        '<div class="panel-head">' +
          '<div>' +
            '<h2>' + esc(t('staff.endsSoonTitle')) + '</h2>' +
            '<p class="small muted" style="margin-top:4px">' +
              esc(t('staff.endsSoonSub', { n: soonDays })) + '</p>' +
          '</div>' +
          '<a class="btn btn-sm btn-accent" href="#/memberships">' + esc(t('staff.memberships')) + '</a>' +
        '</div>' +
        '<div class="feed">' +
          (expiring || feedEmpty(t('staff.noEndingSoon', { n: soonDays }))) +
        '</div>' +
      '</div>' +

      '<div class="panel" style="margin-top:16px">' +
        '<div class="row-between" style="flex-wrap:wrap;margin-bottom:16px">' +
          '<p class="small muted">' + esc(t('staff.hoursBooked', { n: s.booked, total: s.totalHours })) +
            ' · ' + esc(t('staff.statUnpaid')) + ': ' + s.unpaid + '</p>' +
          '<div class="row" style="flex-wrap:wrap">' +
            '<button type="button" class="btn btn-sm" data-action="reload">' + esc(t('staff.reload')) + '</button>' +
            '<a class="btn btn-sm btn-primary" href="#/bookings">' + esc(t('staff.checkBookings')) + '</a>' +
            '<a class="btn btn-sm btn-accent" href="#/new">' + esc(t('staff.addManually')) + '</a>' +
          '</div>' +
        '</div>' +
        '<div class="stat-grid">' + courtCards + '</div>' +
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
          paymentBadge(booking) +
          tag +
          trainingBadge(booking) +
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

    var staffOptions = (board.staff || []).map(function (member) {
      return '<option value="' + esc(member.id) + '"' + (member.id === form.staffId ? ' selected' : '') + '>' +
        esc(member.name) + '</option>';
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
            '<div class="field" style="grid-column:1 / -1">' +
              '<label class="check-row" for="nb_training" style="margin-top:0">' +
                '<input type="checkbox" id="nb_training" name="training"' + (form.training ? ' checked' : '') + ' />' +
                '<span>' +
                  '<strong>' + esc(t('staff.trainingSession')) + '</strong>' +
                  '<small>' + esc(t('staff.trainingHint')) + '</small>' +
                '</span>' +
              '</label>' +
            '</div>' +
            '<div class="field" id="nb_staff_field"' + (form.training ? '' : ' hidden') + '>' +
              '<label for="nb_staff">' + esc(t('staff.assignedStaff')) + '</label>' +
              '<select class="select" id="nb_staff" name="staffId"' + (form.training ? '' : ' disabled') + '>' +
                '<option value="">' + esc(t('staff.chooseStaff')) + '</option>' + staffOptions +
              '</select>' +
            '</div>' +
          '</div>' +
          '<button class="btn btn-primary btn-lg" type="submit" style="margin-top:20px"' +
            (state.busy ? ' disabled' : '') + '>' +
            esc(state.busy ? t('common.saving') : t('staff.saveBooking')) + '</button>' +
        '</form>' +
      '</div>';
  }

  /* ---------------------------------------------------------------- memberships */

  function viewMemberships() {
    if (!state.memberships) return viewLoading();

    var data = state.memberships;
    var customers = data.customers || [];
    var today = U.todayISO();
    var form = state.memberForm || { userId: '', start: today, end: U.addDays(today, 30) };

    var customerOptions = customers.map(function (customer) {
      var label = customer.full_name || customer.email || '';
      if (customer.phone) label += ' · ' + U.formatPhone(customer.phone);
      return '<option value="' + esc(customer.id) + '"' +
        (customer.id === form.userId ? ' selected' : '') + '>' + esc(label) + '</option>';
    }).join('');

    var rank = { expiring: 0, active: 1, upcoming: 2, expired: 3 };
    var rows = (data.members || []).slice().sort(function (a, b) {
      var ra = rank[U.membershipState(a, today).state];
      var rb = rank[U.membershipState(b, today).state];
      if (ra !== rb) return ra - rb;
      return String(a.ends_on).localeCompare(String(b.ends_on));
    }).map(function (member) {
      var phone = member.phone
        ? '<a class="small muted" dir="ltr" href="tel:' + esc(U.normalizePhone(member.phone)) + '">' +
            esc(U.formatPhone(member.phone)) + '</a>'
        : '';
      var email = member.email
        ? '<span class="small muted" dir="ltr">' + esc(member.email) + '</span>'
        : '';
      return '<div class="member-row">' +
        '<div class="member-main">' +
          '<strong dir="auto">' + esc(member.full_name) + '</strong>' +
          (phone || email ? '<div class="row" style="gap:8px;flex-wrap:wrap">' + phone + email + '</div>' : '') +
        '</div>' +
        '<div class="member-dates">' +
          esc(U.formatDateShort(member.starts_on, lang())) + ' &ndash; ' +
          esc(U.formatDateShort(member.ends_on, lang())) +
        '</div>' +
        membershipBadge(member) +
        '<button type="button" class="btn btn-sm btn-danger" data-action="remove-membership"' +
          ' data-id="' + esc(member.id) + '"' +
          ' data-name="' + esc(member.full_name) + '"' +
          ' data-from="' + esc(U.formatDateShort(member.starts_on, lang())) + '"' +
          ' data-to="' + esc(U.formatDateShort(member.ends_on, lang())) + '">' +
          esc(t('staff.memberRemove')) + '</button>' +
      '</div>';
    }).join('');

    var error = state.formError
      ? '<div class="form-error" style="margin-bottom:16px">' + esc(state.formError) + '</div>' : '';

    var noCustomers = customers.length
      ? ''
      : '<p class="small muted" style="margin-top:12px">' + esc(t('staff.noCustomers')) + '</p>';

    return '<div class="page-head">' +
        '<h1>' + esc(t('staff.membershipsTitle')) + '</h1>' +
        '<p>' + esc(t('staff.membershipsSub')) + '</p>' +
      '</div>' +

      '<form data-form="membership" style="max-width:880px">' +
        error +
        '<div class="card">' +
          '<h2 style="font-size:17px">' + esc(t('staff.addMember')) + '</h2>' +
          '<div class="form-grid three">' +
            '<div class="field">' +
              '<label for="mb_user">' + esc(t('staff.memberUser')) + '</label>' +
              '<select class="select" id="mb_user" name="userId"' + (customers.length ? '' : ' disabled') + '>' +
                '<option value="">' + esc(t('staff.memberPick')) + '</option>' + customerOptions +
              '</select>' +
            '</div>' +
            '<div class="field">' +
              '<label for="mb_start">' + esc(t('staff.memberFrom')) + '</label>' +
              '<input class="input" id="mb_start" name="start" type="date" value="' + esc(form.start) + '" required />' +
            '</div>' +
            '<div class="field">' +
              '<label for="mb_end">' + esc(t('staff.memberTo')) + '</label>' +
              '<input class="input" id="mb_end" name="end" type="date" value="' + esc(form.end) + '" required />' +
            '</div>' +
          '</div>' +
          noCustomers +
          '<button class="btn btn-primary" type="submit" style="margin-top:18px"' +
            (state.busy || !customers.length ? ' disabled' : '') + '>' +
            esc(state.busy ? t('common.saving') : t('staff.addMember')) + '</button>' +
        '</div>' +
      '</form>' +

      '<div class="panel" style="margin-top:16px">' +
        '<div class="panel-head">' +
          '<h2>' + esc(t('staff.membershipsTitle')) + '</h2>' +
        '</div>' +
        (rows
          ? '<div class="members">' + rows + '</div>'
          : feedEmpty(t('staff.noMembers'))) +
      '</div>';
  }

  /* Removing a period is destructive, so it goes through a small dialog. */
  function membershipDialog() {
    var target = state.memberTarget;
    if (!target) return '';
    return '<div class="modal-backdrop" data-action="member-close">' +
      '<div class="modal card" role="dialog" aria-modal="true" aria-labelledby="memberTitle">' +
        '<h2 id="memberTitle">' + esc(t('staff.memberRemoveTitle')) + '</h2>' +
        '<p class="muted small">' +
          esc(t('staff.memberRemoveSub', { name: target.name, from: target.from, to: target.to })) + '</p>' +
        (target.error ? '<div class="form-error" style="margin-top:12px">' + esc(target.error) + '</div>' : '') +
        '<div class="modal-actions">' +
          '<button type="button" class="btn" data-action="member-dismiss"' +
            (target.busy ? ' disabled' : '') + '>' + esc(t('common.cancel')) + '</button>' +
          '<button type="button" class="btn btn-danger" data-action="member-confirm"' +
            (target.busy ? ' disabled' : '') + '>' + esc(t('staff.memberRemoveBtn')) + '</button>' +
        '</div>' +
      '</div>' +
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
        : Boolean(s.require_verification),
      notifyOnBooking: draft ? draft.notifyOnBooking : Boolean(s.notify_on_booking),
      notifyEmail: draft ? draft.notifyEmail : (s.notify_email || '')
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
          '<h2 style="font-size:17px">' + esc(t('staff.notifyTitle')) + '</h2>' +
          '<label class="check-row" for="st_notify_booking">' +
            '<input type="checkbox" id="st_notify_booking" name="notifyOnBooking"' +
              (values.notifyOnBooking ? ' checked' : '') + ' />' +
            '<span>' +
              '<strong>' + esc(t('staff.notifyOnBooking')) + '</strong>' +
              '<small>' + esc(t('staff.notifyOnBookingHint')) + '</small>' +
            '</span>' +
          '</label>' +
          '<div class="field" style="margin-top:16px;max-width:420px">' +
            '<label for="st_notify_email">' + esc(t('staff.notifyEmail')) + '</label>' +
            '<input class="input" id="st_notify_email" name="notifyEmail" type="email" dir="ltr" ' +
              'value="' + esc(values.notifyEmail) + '" placeholder="reception@example.com" />' +
            '<span class="hint">' + esc(t('staff.notifyEmailHint')) + '</span>' +
          '</div>' +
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
    } else if (state.route === 'memberships') {
      html = viewMemberships();
    } else if (state.route === 'new') {
      html = viewNew();
    } else if (state.route === 'settings') {
      html = viewSettings();
    } else {
      html = viewHome();
    }

    app.innerHTML = html + cancelDialog() + membershipDialog();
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
    var settings = settingsNow();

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
      phone: String(data.get('phone') || '').trim(),
      training: Boolean(data.get('training')),
      staffId: String(data.get('staffId') || '')
    };

    state.form = {
      date: payload.date, name: payload.name, courtId: payload.courtId,
      start: payload.start, end: payload.end, phone: payload.phone,
      training: payload.training, staffId: payload.staffId
    };
    state.formError = '';

    if (!payload.date) { state.formError = t('errors.invalidDate'); render(); return; }
    if (payload.name.length < 2) { state.formError = t('errors.invalidName'); render(); return; }
    if (!(payload.end > payload.start)) { state.formError = t('errors.invalidHours'); render(); return; }
    if (payload.training && !payload.staffId) { state.formError = t('errors.invalidStaff'); render(); return; }
    if (payload.phone) {
      var phoneCheck = U.validatePhone(payload.phone);
      if (!phoneCheck.ok) { state.formError = t('errors.phoneInvalid'); render(); return; }
      payload.phone = phoneCheck.e164;
    }
    if (!payload.training) payload.staffId = '';

    state.busy = true;
    render();

    B.staffCreateBooking(payload).then(function (booking) {
      state.busy = false;
      toast(t('staff.saved', { ref: booking.reference }), 'ok');
      state.form = null;
      state.board = null;
      state.dash = null;
      state.date = payload.date;
      go('#/bookings');
    }).catch(function (err) {
      state.busy = false;
      state.formError = B.friendlyError(err);
      toast(state.formError, 'error');
      render();
    });
  }

  function saveMembership(form) {
    var data = new FormData(form);
    var payload = {
      userId: String(data.get('userId') || ''),
      start: String(data.get('start') || ''),
      end: String(data.get('end') || '')
    };

    state.memberForm = payload;
    state.formError = '';

    if (!payload.userId) { state.formError = t('errors.invalidUser'); render(); return; }
    if (!U.isValidISO(payload.start) || !U.isValidISO(payload.end)) {
      state.formError = t('errors.invalidDate'); render(); return;
    }
    if (payload.end < payload.start) { state.formError = t('errors.invalidMembership'); render(); return; }

    var customers = (state.memberships && state.memberships.customers) || [];
    var chosen = customers.filter(function (c) { return c.id === payload.userId; })[0];

    state.busy = true;
    render();

    B.staffCreateMembership(payload).then(function () {
      state.busy = false;
      state.memberForm = null;
      state.memberships = null;
      state.dash = null;
      toast(t('staff.memberSaved', { name: (chosen && chosen.full_name) || '' }), 'ok');
      loadMemberships(true);
    }).catch(function (err) {
      state.busy = false;
      state.formError = B.friendlyError(err);
      toast(state.formError, 'error');
      render();
    });
  }

  function openMemberDialog(id, name, from, to) {
    state.memberTarget = { id: id, name: name || '', from: from || '', to: to || '', error: '', busy: false };
    render();
  }

  function closeMemberDialog() {
    state.memberTarget = null;
    render();
  }

  function removeMembership() {
    var target = state.memberTarget;
    if (!target || target.busy) return;
    target.busy = true;
    target.error = '';
    render();

    B.staffDeleteMembership(target.id).then(function () {
      state.memberTarget = null;
      state.memberships = null;
      state.dash = null;
      toast(t('staff.memberRemoved'), 'ok');
      loadMemberships(true);
    }).catch(function (err) {
      if (!state.memberTarget) return;
      state.memberTarget.busy = false;
      state.memberTarget.error = B.friendlyError(err);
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
      nightFromHour: Number(data.get('nightFromHour')),
      notifyOnBooking: Boolean(data.get('notifyOnBooking')),
      notifyEmail: String(data.get('notifyEmail') || '').trim()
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
    } else if (payload.notifyOnBooking && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(payload.notifyEmail)) {
      state.formError = t('errors.invalidEmail');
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
      state.dash = null;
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
      state.dash = null;
      state.memberships = null;
      state.form = null;
      state.memberForm = null;
      state.memberTarget = null;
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
      if (action === 'reload') {
        if (state.route === 'home') loadDashboard(true);
        else if (state.route === 'memberships') loadMemberships(true);
        else loadBoard(state.date, true);
        return;
      }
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
      if (action === 'remove-membership') {
        openMemberDialog(
          trigger.getAttribute('data-id'),
          trigger.getAttribute('data-name'),
          trigger.getAttribute('data-from'),
          trigger.getAttribute('data-to')
        );
        return;
      }
      if (action === 'member-close') {
        if (ev.target !== trigger) return;
        if (state.memberTarget && state.memberTarget.busy) return;
        closeMemberDialog();
        return;
      }
      if (action === 'member-dismiss') {
        ev.preventDefault();
        if (state.memberTarget && state.memberTarget.busy) return;
        closeMemberDialog();
        return;
      }
      if (action === 'member-confirm') { removeMembership(); return; }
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
      if (ev.target.id === 'nb_training') {
        var staffField = document.getElementById('nb_staff_field');
        var staffSelect = document.getElementById('nb_staff');
        var on = Boolean(ev.target.checked);
        if (staffField) staffField.hidden = !on;
        if (staffSelect) {
          staffSelect.disabled = !on;
          if (!on) staffSelect.value = '';
        }
      }
      if (ev.target.form && ev.target.form.getAttribute('data-form') === 'new-booking' && state.form) {
        var data = new FormData(ev.target.form);
        state.form.date = String(data.get('date') || state.form.date);
        state.form.name = String(data.get('name') || '');
        state.form.courtId = String(data.get('courtId') || state.form.courtId);
        state.form.start = Number(data.get('start'));
        state.form.end = Number(data.get('end'));
        state.form.phone = String(data.get('phone') || '');
        state.form.training = Boolean(data.get('training'));
        state.form.staffId = String(data.get('staffId') || '');
      }
      if (ev.target.form && ev.target.form.getAttribute('data-form') === 'membership' && state.memberForm) {
        var memberData = new FormData(ev.target.form);
        state.memberForm.userId = String(memberData.get('userId') || state.memberForm.userId);
        state.memberForm.start = String(memberData.get('start') || state.memberForm.start);
        state.memberForm.end = String(memberData.get('end') || state.memberForm.end);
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
      else if (kind === 'membership') saveMembership(form);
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
      B.subscribeBookings(function (event) {
        if (!isStaff()) return;
        if (event && event.eventType === 'INSERT' && event.new && event.new.source !== 'manual') {
          announceBooking(event.new);
        }
        if (state.route === 'home') loadDashboard(true);
        else if (state.board) loadBoard(state.date, true);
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
        state.dash = null;
        state.memberships = null;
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
