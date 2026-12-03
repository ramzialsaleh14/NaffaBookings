/* Customer site: browse courts, pick free hours, sign in at checkout, confirm.
   Hash routes:
     #/            home
     #/book        pick a day, court and hours
     #/payment     choose cash or CliQ and confirm
     #/confirmed   reference and what happens next
     #/account     my bookings and messages
     #/auth/...    login, register, forgot, reset
*/
(function () {
  'use strict';

  var U = window.NaffaUtil;
  var I = window.NaffaI18n;
  var B = window.NaffaBackend;
  var CFG = window.NAFFA_CONFIG || {};
  var ACADEMY = Object.assign({
    name: 'Naffa Tennis Academy',
    phone: '+962 79 000 0000',
    cliqAlias: 'naffatennis',
    address: 'Al-Hussein Sports City, Amman, Jordan',
    latitude: 31.98104038178138,
    longitude: 35.906361953987705
  }, CFG.academy || {});

  /* Customers may book today and the next two days (the database enforces the
     same rule). */
  var BOOKING_WINDOW_DAYS = 2;
  var DAYS_AHEAD = BOOKING_WINDOW_DAYS + 1;
  var app = document.getElementById('app');
  var today = U.todayISO();

  var state = {
    boards: {},
    loadingDate: null,
    date: today,
    openCourt: null,
    sel: null,
    bookMode: 'any',
    anySel: null,
    session: null,
    profile: null,
    courts: null,
    authMode: 'login',
    authError: '',
    authNotice: '',
    verifyEmail: '',
    otpSentAt: 0,
    verifyTicker: null,
    pending: null,
    payment: null,
    confirmation: null,
    bookings: null,
    notes: null,
    busy: false,
    configError: false,
    route: { name: 'home' }
  };

  /* ---------------------------------------------------------------- helpers */

  function t(key, vars) { return I.t(key, vars); }
  function esc(value) { return U.escapeHtml(value); }
  function lang() { return I.lang(); }

  function currency() {
    var board = state.boards[state.date] || state.boards[today];
    return (board && board.settings && board.settings.currency) || 'JOD';
  }

  function money(amount) { return U.money(amount, currency(), lang()); }

  function courtById(id) {
    var list = state.courts || [];
    for (var i = 0; i < list.length; i += 1) if (list[i].id === id) return list[i];
    return null;
  }

  function courtLabel(id) {
    var court = courtById(id);
    return court ? U.courtName(court, lang()) : '—';
  }

  function boardFor(date) { return state.boards[date] || null; }

  function settingsFor(date) {
    var board = boardFor(date) || boardFor(today);
    return (board && board.settings) || {
      open_hour: 8,
      close_hour: 22,
      night_from_hour: 18,
      currency: 'JOD'
    };
  }

  /* Opening hours come from the academy settings (Staff → Settings), never from
     a literal, so a change there shows up here on the next load. */
  function hoursRange(date) {
    var s = settingsFor(date);
    return U.hourLabel(s.open_hour) + ' – ' + U.hourLabel(s.close_hour);
  }

  function academyInfo() {
    var s = settingsFor(state.date);
    return {
      name: s.academy_name || ACADEMY.name,
      phone: s.phone || ACADEMY.phone,
      cliqAlias: s.cliq_alias || ACADEMY.cliqAlias,
      address: s.address || ACADEMY.address,
      latitude: s.latitude == null ? ACADEMY.latitude : s.latitude,
      longitude: s.longitude == null ? ACADEMY.longitude : s.longitude
    };
  }

  function nightFrom(date) {
    var s = settingsFor(date);
    return s.night_from_hour == null ? 18 : Number(s.night_from_hour);
  }

  function verificationRequired() {
    return Boolean(settingsFor(state.date).require_verification);
  }

  function profileVerified() {
    return Boolean(state.profile && state.profile.verified);
  }

  function accountEmail() {
    return (state.session && state.session.user && state.session.user.email) || '';
  }

  function hourPrice(court, date, hour) {
    if (!court) return 0;
    return Number(hour < nightFrom(date) ? court.price_per_hour : court.night_price_per_hour);
  }

  function totalFor(court, date, start, end) {
    var total = 0;
    for (var h = start; h < end; h += 1) total += hourPrice(court, date, h);
    return total;
  }

  function bookedFor(date, courtId) {
    var board = boardFor(date);
    if (!board) return [];
    return (board.booked || []).filter(function (row) { return row.court_id === courtId; });
  }

  function hasStarted(date, hour) {
    var now = U.nowInAmman();
    if (date < now.date) return true;
    if (date > now.date) return false;
    return hour <= now.hour;
  }

  function isHourFree(date, courtId, hour) {
    var s = settingsFor(date);
    if (hour < s.open_hour || hour >= s.close_hour) return false;
    if (hasStarted(date, hour)) return false;
    return !bookedFor(date, courtId).some(function (row) {
      return hour >= row.start_hour && hour < row.end_hour;
    });
  }

  function freeHoursOn(date, courtId) {
    var s = settingsFor(date);
    var out = [];
    for (var h = s.open_hour; h < s.close_hour; h += 1) {
      if (isHourFree(date, courtId, h)) out.push(h);
    }
    return out;
  }

  function totalHoursOn(date) {
    var s = settingsFor(date);
    return Math.max(0, s.close_hour - s.open_hour);
  }

  function dailyLimitHours(date) {
    var limit = Number(settingsFor(date).daily_limit_hours);
    return limit > 0 ? limit : 2;
  }

  /* Hours this account already holds on the date, from the day board. */
  function hoursBookedByMe(date) {
    var board = boardFor(date);
    if (!board) return 0;
    return (board.my_booked || []).reduce(function (sum, row) {
      return sum + Math.max(0, Number(row.end_hour) - Number(row.start_hour));
    }, 0);
  }

  function hoursLeftForDay(date) {
    return Math.max(0, dailyLimitHours(date) - hoursBookedByMe(date));
  }

  function toast(message, kind) {
    var root = document.getElementById('toastRoot');
    if (!root) return;
    var node = document.createElement('div');
    node.className = 'toast' + (kind ? ' is-' + kind : '');
    node.textContent = message;
    root.append(node);
    setTimeout(function () { node.remove(); }, 4600);
  }

  function safe(fn, fallback) {
    try { return fn(); } catch (err) { return fallback; }
  }

  /* ---------------------------------------------------------------- routing */

  function currentRoute() {
    var hash = String(window.location.hash || '').replace(/^#\/?/, '');
    if (!hash) return { name: 'home' };
    var parts = hash.split('/');
    if (parts[0] === 'auth') return { name: 'auth', mode: parts[1] || 'login' };
    if (parts[0] === 'book') return { name: 'book' };
    if (parts[0] === 'payment') return { name: 'payment' };
    if (parts[0] === 'confirmed') return { name: 'confirmed' };
    if (parts[0] === 'account') return { name: 'account' };
    return { name: 'home' };
  }

  function go(hash) {
    if (window.location.hash === hash) { route(); return; }
    window.location.hash = hash;
  }

  function route() {
    var next = currentRoute();
    state.route = next;
    if (next.name === 'auth') state.authMode = next.mode;

    if (next.name === 'home') ensureBoard(today);
    if (next.name === 'book') ensureBoard(state.date);
    if (next.name === 'account' && state.session) loadAccount();

    render();
  }

  /* ---------------------------------------------------------------- loading */

  function ensureBoard(date) {
    if (state.boards[date] || state.loadingDate === date) return;
    if (!B.configured()) { state.configError = true; render(); return; }

    state.loadingDate = date;
    render();

    B.dayBoard(date).then(function (board) {
      state.loadingDate = null;
      if (!board) throw new Error('empty_board');
      state.boards[date] = board;
      state.courts = board.courts || state.courts;
      render();
    }).catch(function (err) {
      state.loadingDate = null;
      toast(B.friendlyError(err), 'error');
      render();
    });
  }

  function invalidateBoard(date) {
    delete state.boards[date];
  }

  function loadAccount() {
    if (state.bookings !== null) return;
    var courtsReady = state.courts ? Promise.resolve(state.courts) : B.courts().then(function (list) {
      state.courts = list;
    }).catch(function () {});
    Promise.all([B.myBookings(), B.notifications(), courtsReady]).then(function (result) {
      state.bookings = result[0];
      state.notes = result[1];
      render();
    }).catch(function (err) {
      toast(B.friendlyError(err), 'error');
      state.bookings = [];
      state.notes = [];
      render();
    });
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

  function displayName() {
    if (state.profile && state.profile.full_name) return state.profile.full_name;
    if (state.session && state.session.user && state.session.user.user_metadata) {
      var meta = state.session.user.user_metadata.full_name;
      if (meta) return meta;
    }
    if (state.session && state.session.user && state.session.user.email) {
      return state.session.user.email.split('@')[0];
    }
    return '';
  }

  /* ---------------------------------------------------------------- header */

  function updateChrome() {
    var slot = document.getElementById('authSlot');
    if (slot) {
      if (state.session) {
        var name = displayName();
        slot.innerHTML =
          '<button type="button" class="user-chip" data-action="goto" data-href="#/account">' +
            '<span class="avatar">' + esc(U.initials(name)) + '</span>' +
            '<span class="only-desktop">' + esc(name.split(' ')[0] || '') + '</span>' +
          '</button>';
      } else {
        slot.innerHTML =
          '<button type="button" class="btn btn-sm btn-primary" data-action="goto" data-href="#/auth/login">' +
            esc(t('nav.signin')) +
          '</button>';
      }
    }

    var navMap = { book: 'book', account: 'account', payment: 'book', confirmed: 'book' };
    document.querySelectorAll('[data-nav]').forEach(function (link) {
      link.classList.toggle('is-active', link.getAttribute('data-nav') === navMap[state.route.name]);
    });
  }

  function updateFooter() {
    var info = academyInfo();
    document.querySelectorAll('[data-brand-name]').forEach(function (node) {
      node.textContent = info.name;
    });
    var hasAcademyWord = /academy|أكاديمية/i.test(info.name);
    document.querySelectorAll('.brand-text small').forEach(function (node) {
      node.hidden = hasAcademyWord;
    });
    var title = info.name + ' — ' + t('book.title');
    if (document.title !== title) document.title = title;

    var phone = document.getElementById('footerPhone');
    if (phone) {
      phone.textContent = info.phone || '';
      phone.setAttribute('href', 'tel:' + String(info.phone || '').replace(/[^\d+]/g, ''));
    }

    var cliq = document.getElementById('footerCliq');
    if (cliq) cliq.textContent = info.cliqAlias ? t('footer.cliq', { alias: info.cliqAlias }) : '';

    var address = document.getElementById('footerAddress');
    if (address) address.textContent = info.address || '';

    var map = document.getElementById('footerMap');
    if (map) {
      if (info.latitude != null && info.longitude != null) {
        map.href = 'https://www.google.com/maps?q=' + info.latitude + ',' + info.longitude;
      } else {
        map.hidden = true;
      }
    }

    var hours = document.getElementById('footerHours');
    if (hours) {
      var s = settingsFor(state.date);
      hours.textContent = U.hourLabel(s.open_hour) + ' – ' + U.hourLabel(s.close_hour);
    }

    var year = document.getElementById('year');
    if (year) year.textContent = String(new Date().getFullYear());
  }

  /* ---------------------------------------------------------------- views */

  function skeletonPanel() {
    return '<div class="panel"><div class="skeleton loading-block"></div>' +
      '<p class="muted small" style="margin-top:12px">' + esc(t('common.loading')) + '</p></div>';
  }

  function configProblem() {
    return '<div class="panel">' +
      '<h1 class="section-title">' + esc(t('brand.name')) + '</h1>' +
      '<p class="muted" style="margin-top:8px">' + esc(t('errors.config')) + '</p>' +
      '<p class="small muted" style="margin-top:12px">js/config.js → supabaseUrl and supabaseAnonKey.</p>' +
    '</div>';
  }

  function viewHome() {
    var board = boardFor(today);
    var langNow = lang();
    var factsCourts = board && board.courts && board.courts.length
      ? t('home.factCourtsCount', { n: board.courts.length })
      : t('home.factCourts');
    var factsHours = board ? hoursRange(today) : t('home.factHours');

    var courtsHtml;
    if (!board) {
      courtsHtml = '<div class="quick-courts">' +
        [1, 2, 3].map(function () {
          return '<div class="quick-court"><div class="skeleton" style="height:86px"></div></div>';
        }).join('') + '</div>';
    } else {
      state.courts = board.courts || state.courts;
      var total = totalHoursOn(today);
      courtsHtml = '<div class="quick-courts">' + board.courts.map(function (court, index) {
        var free = freeHoursOn(today, court.id).length;
        var pct = total ? Math.round((free / total) * 100) : 0;
        return '<button type="button" class="quick-court" data-action="open-court" data-id="' + esc(court.id) + '">' +
          '<h3>' + esc(U.courtName(court, langNow)) + '</h3>' +
          '<div class="big">' + free + ' <small>' + esc(t('common.free')) + '</small></div>' +
          '<div class="meter"><i style="width:' + pct + '%"></i></div>' +
          '<span class="small muted">' + esc(t('home.freeHoursCount', { n: free, total: total })) + '</span>' +
        '</button>';
      }).join('') + '</div>';
    }

    return '' +
      '<section class="hero">' +
        '<div>' +
          '<p class="eyebrow">' + esc(t('home.eyebrow')) + '</p>' +
          '<h1>' + t('home.title') + '</h1>' +
          '<p class="lede">' + esc(t('home.lede')) + '</p>' +
          '<div class="hero-actions">' +
            '<a class="btn btn-primary btn-lg" href="#/book">' + esc(t('home.cta')) + '</a>' +
            '<a class="btn btn-quiet btn-lg" href="#/account">' + esc(t('home.ctaSecondary')) + '</a>' +
          '</div>' +
          '<ul class="hero-facts">' +
            '<li>' + esc(factsCourts) + '</li>' +
            '<li>' + esc(factsHours) + '</li>' +
            '<li>' + esc(t('home.factPay')) + '</li>' +
          '</ul>' +
        '</div>' +
        '<div class="hero-art" aria-hidden="true">' + heroArt() +
          '<div class="float-card"><span>' + esc(t('common.today')) + '</span><strong>' +
            esc(factsCourts + ' · ' + factsHours) + '</strong></div>' +
        '</div>' +
      '</section>' +

      '<section class="panel" style="margin-top:34px">' +
        '<div class="panel-head">' +
          '<div>' +
            '<h2>' + esc(t('home.todayTitle')) + '</h2>' +
            '<p>' + esc(t('home.todaySub', { date: U.formatDateLong(today, langNow) })) + '</p>' +
          '</div>' +
          '<a class="btn btn-sm" href="#/book">' + esc(t('home.openCourt')) + '</a>' +
        '</div>' +
        courtsHtml +
      '</section>' +

      '<section style="margin-top:34px">' +
        '<h2 class="section-title">' + esc(t('home.stepsTitle')) + '</h2>' +
        '<p class="section-sub">' + esc(t('home.stepsSub')) + '</p>' +
        '<div class="steps">' +
          stepCard('1', t('home.step1Title'), t('home.step1Text')) +
          stepCard('2', t('home.step2Title'), t('home.step2Text')) +
          stepCard('3', t('home.step3Title'), t('home.step3Text')) +
        '</div>' +
      '</section>';
  }

  function stepCard(num, title, text) {
    return '<div class="step"><div class="num">' + num + '</div>' +
      '<h3>' + esc(title) + '</h3><p>' + esc(text) + '</p></div>';
  }

  function heroArt() {
    return '<svg viewBox="0 0 400 340" preserveAspectRatio="xMidYMid slice" role="presentation">' +
      '<defs>' +
        '<linearGradient id="courtGrad" x1="0" y1="0" x2="1" y2="1">' +
          '<stop offset="0" stop-color="#1d3a63"/><stop offset="1" stop-color="#050f22"/>' +
        '</linearGradient>' +
      '</defs>' +
      '<rect width="400" height="340" fill="url(#courtGrad)"/>' +
      '<g fill="none" stroke="#16e60f" stroke-opacity=".82" stroke-width="2">' +
        '<rect x="56" y="66" width="288" height="214" rx="3"/>' +
        '<rect x="56" y="112" width="288" height="122"/>' +
        '<line x1="200" y1="66" x2="200" y2="280"/>' +
        '<line x1="200" y1="112" x2="200" y2="234"/>' +
        '<line x1="56" y1="173" x2="344" y2="173"/>' +
        '<line x1="90" y1="66" x2="90" y2="280"/>' +
        '<line x1="310" y1="66" x2="310" y2="280"/>' +
      '</g>' +
      '<circle cx="286" cy="96" r="13" fill="#16e60f" opacity=".93"/>' +
      '<path d="M275 89c5 4 8 10 8 17M297 104c-5-4-8-10-8-17" stroke="#06152b" stroke-width="2" fill="none" opacity=".55"/>' +
      '<circle cx="118" cy="252" r="7" fill="#16e60f" opacity=".35"/>' +
      '</svg>';
  }

  function dateStrip() {
    var html = '<div class="datestrip-wrap"><div class="datestrip" role="tablist" aria-label="' + esc(t('book.pickDate')) + '">';
    for (var i = 0; i < DAYS_AHEAD; i += 1) {
      var iso = U.addDays(today, i);
      var selected = iso === state.date;
      html += '<button type="button" class="day-btn' + (selected ? ' is-selected' : '') + (iso === today ? ' is-today' : '') + '"' +
        ' data-action="pick-day" data-date="' + iso + '" role="tab" aria-selected="' + (selected ? 'true' : 'false') + '">' +
        '<span class="dow">' + esc(U.weekdayShort(iso, lang())) + '</span>' +
        '<span class="dom">' + esc(U.dayNumber(iso)) + '</span>' +
        '<span class="mon">' + esc(U.monthShort(iso, lang())) + '</span>' +
      '</button>';
    }
    html += '</div></div>';
    return html;
  }

  function viewBook() {
    if (!B.configured()) return configProblem();

    var board = boardFor(state.date);
    var head = '' +
      '<div class="page-head">' +
        '<h1>' + esc(t('book.title')) + '</h1>' +
        '<p>' + esc(t('book.sub')) + '</p>' +
      '</div>' +
        dateStrip() +
        '<p class="hour-hint" style="margin:-6px 0 18px">' + esc(t('book.window', { days: BOOKING_WINDOW_DAYS })) + '</p>';

    if (!board) return '<div class="book-page">' + head + skeletonPanel() + '</div>';

    state.courts = board.courts || state.courts;

    if (state.session) {
      head += '<p class="hour-hint" style="margin:-6px 0 18px">' + esc(t('book.dailyHint', {
        hours: dailyLimitHours(state.date),
        left: hoursLeftForDay(state.date)
      })) + '</p>';
    }

    var mode = state.bookMode === 'court' ? 'court' : 'any';
    var modeTabs = '<div class="tabs book-mode" role="tablist">' +
      modeTab('any', 'book.modeAny', mode) +
      modeTab('court', 'book.modeCourt', mode) +
      '</div>';

    var body = mode === 'court'
      ? '<div class="court-list">' + board.courts.map(function (court) {
          return courtCard(court, board);
        }).join('') + '</div>'
      : anyCourtPanel(board);

    return '<div class="book-page">' + head + modeTabs + body +
      (state.sel ? summaryBar() : '<p class="hour-hint" style="margin-top:16px">' + esc(t('book.rangeHint')) + '</p>') +
      '</div>';  }

  function modeTab(value, labelKey, current) {
    var active = value === current;
    return '<button type="button" role="tab" aria-selected="' + (active ? 'true' : 'false') + '"' +
      ' class="' + (active ? 'is-active' : '') + '"' +
      ' data-action="book-mode" data-mode="' + value + '">' + esc(t(labelKey)) + '</button>';
  }

  function courtsFreeFor(date, start, end) {
    var board = boardFor(date);
    if (!board) return [];
    return U.courtsFreeForRange(board.courts || [], start, end, function (courtId, hour) {
      return isHourFree(date, courtId, hour);
    });
  }

  function anyStartHours(date) {
    if (hoursLeftForDay(date) < 1) return [];
    var s = settingsFor(date);
    var out = [];
    for (var h = s.open_hour; h < s.close_hour; h += 1) {
      if (courtsFreeFor(date, h, h + 1).length) out.push(h);
    }
    return out;
  }

  /* End hours that at least one court can cover; the run is contiguous because
     a longer range can never free up a court that a shorter one lost. */
  function anyEndHours(date, start) {
    var s = settingsFor(date);
    var maxEnd = Math.min(s.close_hour, start + hoursLeftForDay(date));
    var out = [];
    for (var end = start + 1; end <= maxEnd; end += 1) {
      if (!courtsFreeFor(date, start, end).length) break;
      out.push(end);
    }
    return out;
  }

  /* Keeps state.sel pointing at a court that really can take the whole range,
     preferring the one the customer already picked. */
  function syncAnyCourt() {
    var range = state.anySel;
    if (!range) { state.sel = null; return; }
    var free = courtsFreeFor(state.date, range.start, range.end);
    if (!free.length) { state.sel = null; return; }
    var keep = state.sel && free.some(function (court) { return court.id === state.sel.courtId; })
      ? state.sel.courtId
      : free[0].id;
    state.sel = { courtId: keep, start: range.start, end: range.end };
  }

  function anyCourtPanel(board) {
    var range = state.anySel;
    var starts = anyStartHours(state.date);
    var left = hoursLeftForDay(state.date);

    var startChips = left < 1
      ? '<p class="hour-empty">' + esc(t('book.dailyLimitReached', { hours: dailyLimitHours(state.date) })) + '</p>'
      : starts.length
        ? '<div class="hour-grid">' + starts.map(function (h) {
            var on = range && h === range.start;
            return '<button type="button" class="hour-chip' + (on ? ' is-selected is-edge' : '') + '"' +
              ' data-action="any-start" data-hour="' + h + '">' + esc(U.hourLabel(h)) + '</button>';
          }).join('') + '</div>'
        : '<p class="hour-empty">' + esc(t('book.noneFree')) + '</p>';

    var tail = '';
    if (range && left > 0) {
      var ends = anyEndHours(state.date, range.start);
      tail += '<p class="pick-label">' + esc(t('book.pickEnd')) + '</p>' + (ends.length
        ? '<div class="hour-grid">' + ends.map(function (h) {
            var on = h === range.end;
            return '<button type="button" class="hour-chip' + (on ? ' is-selected is-edge' : '') + '"' +
              ' data-action="any-end" data-hour="' + h + '">' + esc(U.hourLabel(h)) + '</button>';
          }).join('') + '</div>'
        : '<p class="hour-empty">' + esc(t('book.noCourt')) + '</p>');

      var free = courtsFreeFor(state.date, range.start, range.end);
      if (free.length) {
        tail += '<p class="pick-label">' + esc(t('book.courtAvailable')) + '</p>' +
          '<div class="court-pick">' + free.map(function (court) {
            var on = state.sel && state.sel.courtId === court.id;
            return '<button type="button" class="hour-chip court-pick-chip' + (on ? ' is-selected' : '') + '"' +
              ' data-action="pick-any-court" data-id="' + esc(court.id) + '">' +
              esc(U.courtName(court, lang())) + ' · ' +
              esc(money(totalFor(court, state.date, range.start, range.end))) +
              '</button>';
          }).join('') + '</div>';
      }
    }

    return '<div class="panel">' +
      '<div class="panel-head"><div>' +
        '<h2>' + esc(t('book.anyTitle')) + '</h2>' +
        '<p>' + esc(t('book.anySub')) + '</p>' +
      '</div></div>' +
      '<p class="pick-label">' + esc(t('book.pickStart')) + '</p>' + startChips + tail +
    '</div>';
  }

  function courtCard(court, board) {
    var free = freeHoursOn(state.date, court.id);
    var open = state.openCourt === court.id;
    var s = settingsFor(state.date);
    var digits = String(court.name || '').replace(/\D/g, '') || '';

    var chips = '';
    if (open && hoursLeftForDay(state.date) < 1) {
      chips = '<p class="hour-empty">' + esc(t('book.dailyLimitReached', { hours: dailyLimitHours(state.date) })) + '</p>';
    } else if (open) {
      var hours = free;
      chips = hours.length
        ? '<div class="hour-grid">' + hours.map(function (h) {
            var selected = state.sel && state.sel.courtId === court.id && h >= state.sel.start && h < state.sel.end;
            var edge = state.sel && state.sel.courtId === court.id && (h === state.sel.start || h === state.sel.end - 1);
            return '<button type="button" class="hour-chip' + (selected ? ' is-selected' : '') + (edge ? ' is-edge' : '') + '"' +
              ' data-action="pick-hour" data-court="' + esc(court.id) + '" data-hour="' + h + '">' +
              esc(U.hourLabel(h)) + '</button>';
          }).join('') + '</div>'
        : '<p class="hour-empty">' + esc(t('book.noneFree')) + '</p>';

      var hint = (state.date === today && U.nowInAmman().hour >= s.open_hour)
        ? '<p class="hour-hint">' + esc(t('book.legend')) + '</p>'
        : '<p class="hour-hint">' + esc(t('book.rangeHint')) + '</p>';
      chips += hint;
    }

    return '<article class="court-card' + (open ? ' is-open' : '') + '">' +
      '<button type="button" class="court-head" data-action="toggle-court" data-id="' + esc(court.id) + '" aria-expanded="' + (open ? 'true' : 'false') + '">' +
        '<span class="court-avatar" aria-hidden="true">' + esc(digits || '•') + '</span>' +
        '<span class="grow" style="text-align:start">' +
          '<span class="court-name">' + esc(U.courtName(court, lang())) + '</span>' +
          '<span class="court-meta">' + esc(money(court.price_per_hour)) + ' ' + esc(t('common.perHour')) +
            ' ' + esc(t('price.until', { time: U.hourLabel(nightFrom(state.date)) })) +
            ' · ' + esc(money(court.night_price_per_hour)) +
            ' ' + esc(t('price.after', { time: U.hourLabel(nightFrom(state.date)) })) +
          '</span>' +
        '</span>' +
        '<span class="court-free' + (free.length ? '' : ' is-full') + '">' +
          '<strong>' + free.length + '</strong>' +
          '<span>' + esc(free.length ? t('common.free') : t('book.full')) + '</span>' +
        '</span>' +
        '<span class="court-chevron">▾</span>' +
      '</button>' +
      (open ? '<div class="court-body">' + chips + '</div>' : '') +
    '</article>';
  }

  function selectionDetails() {
    if (!state.sel) return null;
    var court = courtById(state.sel.courtId);
    if (!court) return null;
    var start = state.sel.start;
    var end = state.sel.end;
    var hours = end - start;
    var night = nightFrom(state.date);
    var dayHours = Math.max(0, Math.min(end, night) - start);
    var nightHours = hours - dayHours;
    return {
      court: court,
      courtName: U.courtName(court, lang()),
      date: state.date,
      start: start,
      end: end,
      hours: hours,
      dayHours: dayHours,
      nightHours: nightHours,
      total: totalFor(court, state.date, start, end)
    };
  }

  function summaryBar() {
    var detail = selectionDetails();
    if (!detail) return '';
    var rateParts = [];
    if (detail.dayHours > 0) {
      rateParts.push(detail.dayHours + ' × ' + money(hourPrice(detail.court, detail.date, detail.start)));
    }
    if (detail.nightHours > 0) {
      rateParts.push(detail.nightHours + ' × ' + money(hourPrice(detail.court, detail.date, detail.start + detail.dayHours)));
    }
    return '<div class="summary-bar">' +
      '<div class="grow">' +
        '<div class="sum-label">' + esc(t('book.summaryLabel')) + '</div>' +
        '<div class="sum-main">' + esc(detail.courtName) + ' · <bdi>' + esc(U.rangeLabel(detail.start, detail.end)) +
          '</bdi> · ' + esc(I.hoursLabel(detail.hours)) + '</div>' +
        (rateParts.length ? '<div class="sum-sub">' + esc(rateParts.join(' · ')) + '</div>' : '') +
      '</div>' +
      '<div class="sum-total">' +
        '<div class="sum-label">' + esc(t('common.total')) + '</div>' +
        '<strong>' + esc(money(detail.total)) + '</strong>' +
      '</div>' +
      '<button type="button" class="btn btn-quiet btn-sm" style="color:rgba(255,255,255,.75)" data-action="clear-selection">' +
        esc(t('book.clear')) +
      '</button>' +
      '<button type="button" class="btn btn-accent" data-action="continue" data-href="#/payment">' +
        esc(t('book.continue')) +
      '</button>' +
    '</div>';
  }

  function viewAuth() {
    var mode = state.authMode || 'login';
    var notice = state.authNotice
      ? '<div class="form-ok" style="margin-bottom:16px">' + esc(state.authNotice) + '</div>' : '';
    var error = state.authError
      ? '<div class="form-error" style="margin-bottom:16px">' + esc(state.authError) + '</div>' : '';

    var body = '';

    if (mode === 'register') {
      body = '<form data-form="register" novalidate>' +
        '<div class="form-grid">' +
          field('fullName', 'text', 'auth.name', 'name', 'autocomplete="name" autofocus') +
          field('email', 'email', 'auth.email', 'email', 'autocomplete="email" inputmode="email"') +
          field('phone', 'tel', 'auth.phone', 'tel', 'autocomplete="tel" inputmode="tel" placeholder="+962 79 123 4567"') +
          field('password', 'password', 'auth.password', 'current-password', 'autocomplete="new-password" minlength="6"') +
        '</div>' +
        '<div style="margin-top:18px"><button class="btn btn-primary btn-block btn-lg" type="submit"' +
          (state.busy ? ' disabled' : '') + '>' + esc(t('auth.registerBtn')) + '</button></div>' +
        '<p class="form-note small">' + esc(t('auth.terms')) + '</p>' +
      '</form>' +
      '<p class="form-note">' + esc(t('auth.haveAccount')) + ' ' +
        '<a class="link" href="#/auth/login">' + esc(t('auth.loginLink')) + '</a></p>';
    } else if (mode === 'forgot') {
      body = '<form data-form="forgot" novalidate>' +
        '<div class="form-grid">' + field('email', 'email', 'auth.email', 'email', 'autocomplete="email" inputmode="email" autofocus') + '</div>' +
        '<div style="margin-top:18px"><button class="btn btn-primary btn-block btn-lg" type="submit"' +
          (state.busy ? ' disabled' : '') + '>' + esc(t('auth.resetSend')) + '</button></div>' +
      '</form>' +
      '<p class="form-note"><a class="link" href="#/auth/login">' + esc(t('auth.backToLogin')) + '</a></p>';
    } else if (mode === 'reset') {
      body = '<form data-form="reset" novalidate>' +
        '<div class="form-grid">' + field('password', 'password', 'auth.newPassword', 'password', 'autocomplete="new-password" minlength="6" autofocus') + '</div>' +
        '<div style="margin-top:18px"><button class="btn btn-primary btn-block btn-lg" type="submit"' +
          (state.busy ? ' disabled' : '') + '>' + esc(t('auth.updatePassword')) + '</button></div>' +
      '</form>';
    } else if (mode === 'verify') {
      var target = state.verifyEmail || accountEmail();
      body = profileVerified()
        ? '<div class="form-ok" style="margin-bottom:16px">' + esc(t('auth.phoneVerified')) + '</div>' +
          '<button type="button" class="btn btn-primary btn-block btn-lg" data-action="skip-verify">' +
            esc(t('common.continue')) + '</button>'
        : target
        ? '<form data-form="verify" novalidate>' +
            '<div class="form-grid">' +
              '<div class="field">' +
                '<label for="f_code">' + esc(t('auth.code')) + '</label>' +
                '<input class="input" id="f_code" name="token" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="8" pattern="[0-9]*" required autofocus />' +
              '</div>' +
            '</div>' +
            '<div style="margin-top:18px"><button class="btn btn-primary btn-block btn-lg" type="submit"' +
              (state.busy ? ' disabled' : '') + '>' + esc(t('auth.verifyBtn')) + '</button></div>' +
          '</form>' +
          '<p class="form-note">' +
            '<button type="button" class="link" id="resendCode" data-action="resend-code">' + esc(t('auth.resend')) + '</button>' +
            (state.session ? ' · <button type="button" class="link" data-action="skip-verify">' + esc(t('auth.skip')) + '</button>' : '') +
          '</p>' +
          '<p class="hour-hint" style="text-align:center;margin-top:6px">' + esc(t('auth.orLink')) + '</p>'
        : '<p class="muted">' + esc(t('auth.noPhone')) + '</p>' +
          '<p class="form-note"><a class="link" href="#/account">' + esc(t('account.profile')) + '</a></p>';
    } else {
      body = '<form data-form="login" novalidate>' +
        '<div class="form-grid">' +
          field('email', 'email', 'auth.email', 'email', 'autocomplete="email" inputmode="email" autofocus') +
          field('password', 'password', 'auth.password', 'password', 'autocomplete="current-password"') +
        '</div>' +
        '<div class="row-between" style="margin-top:10px">' +
          '<span></span>' +
          '<a class="link small" href="#/auth/forgot">' + esc(t('auth.forgot')) + '</a>' +
        '</div>' +
        '<div style="margin-top:18px"><button class="btn btn-primary btn-block btn-lg" type="submit"' +
          (state.busy ? ' disabled' : '') + '>' + esc(t('auth.loginBtn')) + '</button></div>' +
      '</form>' +
      '<p class="form-note">' + esc(t('auth.newHere')) + ' ' +
        '<a class="link" href="#/auth/register">' + esc(t('auth.registerLink')) + '</a></p>';
    }

    var titles = {
      login: ['auth.loginTitle', 'auth.loginSub'],
      register: ['auth.registerTitle', 'auth.registerSub'],
      forgot: ['auth.resetTitle', 'auth.resetSub'],
      reset: ['auth.resetTitle', 'auth.resetSub'],
      verify: ['auth.verifyTitle', 'auth.verifySub']
    };
    var pair = titles[mode] || titles.login;

    var gate = state.pending && mode !== 'verify'
      ? '<div class="form-ok" style="margin-bottom:16px"><strong>' + esc(t('auth.gate')) + '</strong><br>' + esc(t('auth.gateSub')) + '</div>'
      : '';

    return '<div class="auth-wrap">' +
      '<div class="card">' +
        gate + notice + error +
        '<h1>' + esc(t(pair[0])) + '</h1>' +
        '<p class="muted">' + esc(t(pair[1], { email: state.verifyEmail || accountEmail() })) + '</p>' +
        body +
      '</div>' +
    '</div>';
  }

  function field(name, type, labelKey, id, extra, hintKey) {
    return '<div class="field">' +
      '<label for="f_' + id + '">' + esc(t(labelKey)) + '</label>' +
      '<input class="input" id="f_' + id + '" name="' + name + '" type="' + type + '"' + (extra ? ' ' + extra : '') + ' required />' +
      (hintKey ? '<span class="hint">' + esc(t(hintKey)) + '</span>' : '') +
    '</div>';
  }

  function viewPayment() {
    var payment = state.payment;
    if (!payment) {
      return '<div class="page-head"><h1>' + esc(t('payment.title')) + '</h1></div>' +
        '<div class="empty"><strong>' + esc(t('book.summaryEmpty')) + '</strong>' +
        '<a class="btn btn-primary" style="margin-top:14px" href="#/book">' + esc(t('home.cta')) + '</a></div>';
    }

    var court = courtById(payment.courtId);
    var hours = payment.end - payment.start;
    var total = court ? totalFor(court, payment.date, payment.start, payment.end) : 0;
    var email = state.session && state.session.user ? state.session.user.email : '';
    var night = nightFrom(payment.date);

    return '<div class="page-head">' +
        '<button type="button" class="back-link" data-action="goto" data-href="#/book"><span class="arrow">←</span> ' + esc(t('common.back')) + '</button>' +
        '<h1>' + esc(t('payment.title')) + '</h1>' +
        '<p>' + esc(t('payment.sub')) + '</p>' +
      '</div>' +
      '<div class="auth-wrap" style="max-width:560px">' +
        '<div class="summary-card">' +
          '<div class="row-between" style="margin-bottom:8px">' +
            '<strong>' + esc(t('payment.summary')) + '</strong>' +
            (email ? '<span class="small muted">' + esc(t('payment.loginNote', { email: email })) + '</span>' : '') +
          '</div>' +
          '<dl style="margin:0">' +
            row(t('common.date'), U.formatDateLong(payment.date, lang())) +
            row(t('common.court'), court ? U.courtName(court, lang()) : '—') +
            row(t('common.time'), U.rangeLabel(payment.start, payment.end)) +
            (court
              ? row(t('payment.rate'),
                  money(court.price_per_hour) + ' ' + t('price.until', { time: U.hourLabel(night) }) +
                  ' · ' + money(court.night_price_per_hour) + ' ' + t('price.after', { time: U.hourLabel(night) }))
              : '') +
            row(t('common.total') + ' · ' + I.hoursLabel(hours), money(total)) +
          '</dl>' +
          '<div class="summary-total"><span>' + esc(t('common.total')) + '</span><strong>' + esc(money(total)) + '</strong></div>' +
        '</div>' +

        '<div class="card" style="margin-top:16px">' +
          '<h2 style="font-size:18px">' + esc(t('payment.method')) + '</h2>' +
          '<div class="pay-options">' +
            payOption('cash', t('payment.cash'), t('payment.cashDesc'), payment.method === 'cash') +
            payOption('cliq', t('payment.cliq'), t('payment.cliqDesc', { alias: academyInfo().cliqAlias }), payment.method === 'cliq') +
          '</div>' +
          '<button type="button" class="btn btn-primary btn-block btn-lg" style="margin-top:20px" data-action="confirm-booking"' +
            (state.busy ? ' disabled' : '') + '>' +
            esc(state.busy ? t('common.saving') : t('payment.confirm')) +
          '</button>' +
          (verificationRequired() && !profileVerified()
            ? '<p class="form-error" style="margin-top:12px">' + esc(t('payment.verifyNote')) + '</p>' +
              '<button type="button" class="btn btn-block" style="margin-top:10px" data-action="verify-email">' +
                esc(t('auth.verifyEmailCta')) + '</button>'
            : '') +
        '</div>' +
      '</div>';
  }

  function row(label, value) {
    return '<div class="summary-row"><dt>' + esc(label) + '</dt><dd><bdi>' + esc(value) + '</bdi></dd></div>';
  }

  function payOption(value, title, desc, checked) {
    return '<label class="pay-option">' +
      '<input type="radio" name="pay" value="' + esc(value) + '" data-pay-method' + (checked ? ' checked' : '') + ' />' +
      '<span class="grow">' +
        '<span class="pay-title">' + esc(title) + '</span>' +
        '<span class="pay-desc">' + esc(desc) + '</span>' +
      '</span>' +
    '</label>';
  }

  function viewConfirmed() {
    var confirmation = state.confirmation;
    if (!confirmation) {
      return '<div class="empty" style="margin-top:40px">' +
        '<strong>' + esc(t('confirmed.title')) + '</strong>' +
        '<a class="btn btn-primary" style="margin-top:14px" href="#/book">' + esc(t('home.cta')) + '</a></div>';
    }

    var b = confirmation.booking;
    var note = b.payment_method === 'cliq'
      ? t('confirmed.cliqNote', { alias: academyInfo().cliqAlias })
      : t('confirmed.cashNote');

    return '<div class="auth-wrap" style="max-width:560px">' +
      '<div class="confirm-hero">' +
        '<span class="check-badge" aria-hidden="true">' +
          '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12.5l5 5L20 6.5"/></svg>' +
        '</span>' +
        '<h1>' + esc(t('confirmed.title')) + '</h1>' +
        '<p>' + esc(t('confirmed.sub')) + '</p>' +
        '<span class="ref-pill"><span>' + esc(t('confirmed.ref')) + '</span><strong>' + esc(b.reference) + '</strong></span>' +
      '</div>' +

      '<div class="summary-card">' +
        '<dl style="margin:0">' +
          row(t('common.court'), confirmation.courtName) +
          row(t('common.date'), U.formatDateLong(b.booking_date, lang())) +
          row(t('common.time'), U.rangeLabel(b.start_hour, b.end_hour)) +
          row(t('common.payment'), b.payment_method === 'cliq' ? t('payment.cliq') : t('payment.cash')) +
          row(t('common.status'), t(b.payment_status === 'paid' ? 'status.paid' : 'status.unpaid')) +
        '</dl>' +
        '<div class="summary-total"><span>' + esc(t('common.total')) + '</span><strong>' + esc(money(b.total)) + '</strong></div>' +
      '</div>' +

      '<div class="card" style="margin-top:16px">' +
        '<h2 style="font-size:16px">' + esc(t('confirmed.whatNext')) + '</h2>' +
        '<p class="muted" style="margin-top:6px">' + esc(note) + '</p>' +
      '</div>' +

      '<div class="row" style="margin-top:16px;flex-wrap:wrap">' +
        '<a class="btn btn-primary grow" href="#/account">' + esc(t('confirmed.viewBookings')) + '</a>' +
        '<a class="btn grow" href="#/book">' + esc(t('confirmed.bookAnother')) + '</a>' +
      '</div>' +
    '</div>';
  }

  function viewAccount() {
    if (!state.session) {
      return '<div class="auth-wrap" style="max-width:520px;margin-top:30px">' +
        '<div class="card" style="text-align:center">' +
          '<h1>' + esc(t('account.title')) + '</h1>' +
          '<p class="muted" style="margin-top:8px">' + esc(t('account.notSignedIn')) + '</p>' +
          '<a class="btn btn-primary btn-lg" style="margin-top:18px" href="#/auth/login">' + esc(t('account.signInCta')) + '</a>' +
        '</div>' +
      '</div>';
    }

    var unread = (state.notes || []).filter(function (n) { return !n.read_at; }).length;

    return '<div class="page-head">' +
        '<div class="row-between" style="flex-wrap:wrap">' +
          '<div>' +
            '<h1>' + esc(t('account.title')) + '</h1>' +
            '<p>' + esc(t('account.sub')) + '</p>' +
          '</div>' +
          '<button type="button" class="btn btn-sm" data-action="logout">' + esc(t('account.logout')) + '</button>' +
        '</div>' +
      '</div>' +

      profileCard() +

      '<div class="panel" style="margin-top:20px">' +
        '<div class="panel-head"><div><h2>' + esc(t('account.messages')) + '</h2></div>' +
          (unread ? '<button type="button" class="btn btn-sm" data-action="mark-read">' + esc(t('account.markRead')) + '</button>' : '') +
        '</div>' +
        messagesList() +
      '</div>' +

      '<div class="panel" style="margin-top:20px">' +
        '<div class="panel-head"><div><h2>' + esc(t('account.upcoming')) + '</h2></div>' +
          '<a class="btn btn-sm btn-primary" href="#/book">' + esc(t('account.bookNow')) + '</a>' +
        '</div>' +
        bookingsList(false) +
        (pastBookings().length
          ? '<h2 style="font-size:17px;margin:26px 0 12px">' + esc(t('account.past')) + '</h2>' + bookingsList(true)
          : '') +
      '</div>';
  }

  function profileCard() {
    var name = state.profile ? state.profile.full_name : displayName();
    var phone = state.profile ? state.profile.phone : '';
    var verified = profileVerified();
    return '<div class="card">' +
      '<div class="row" style="gap:14px">' +
        '<span class="court-avatar" style="width:52px;height:52px;border-radius:16px;font-size:17px">' + esc(U.initials(name)) + '</span>' +
        '<div class="grow">' +
          '<strong style="font-size:17px">' + esc(name || '') + '</strong>' +
          '<p class="small muted" style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">' +
            '<bdi>' + esc(state.session.user.email) + '</bdi>' +
            '<span class="badge ' + (verified ? 'badge-paid' : 'badge-unpaid') + '">' +
              esc(t(verified ? 'account.phoneVerified' : 'account.phoneUnverified')) + '</span>' +
            (verified ? '' : '<button type="button" class="link small" data-action="verify-email">' +
              esc(t('account.verifyPhone')) + '</button>') +
          '</p>' +
          (phone
            ? '<p class="small muted"><bdi>' + esc(U.formatPhone(phone)) + '</bdi></p>'
            : '') +
        '</div>' +
      '</div>' +
      '<form data-form="profile" style="margin-top:18px">' +
        '<div class="form-grid two">' +
          '<div class="field"><label for="p_name">' + esc(t('auth.name')) + '</label>' +
            '<input class="input" id="p_name" name="fullName" type="text" value="' + esc(name || '') + '" required /></div>' +
          '<div class="field"><label for="p_phone">' + esc(t('auth.phone')) + '</label>' +
            '<input class="input" id="p_phone" name="phone" type="tel" placeholder="+962 79 123 4567" value="' + esc(phone || '') + '" /></div>' +
        '</div>' +
        '<button class="btn btn-sm" type="submit" style="margin-top:14px"' + (state.busy ? ' disabled' : '') + '>' +
          esc(t('account.editProfile')) + '</button>' +
      '</form>' +
    '</div>';
  }

  function isPastBooking(b) {
    var now = U.nowInAmman();
    if (b.booking_date < now.date) return true;
    if (b.booking_date > now.date) return false;
    return Number(b.end_hour) <= now.hour;
  }

  function upcomingBookings() {
    return (state.bookings || []).filter(function (b) { return !isPastBooking(b); });
  }

  function pastBookings() {
    return (state.bookings || []).filter(isPastBooking).sort(function (a, b) {
      if (a.booking_date === b.booking_date) return b.start_hour - a.start_hour;
      return a.booking_date < b.booking_date ? 1 : -1;
    });
  }

  function bookingsList(showPast) {
    if (state.bookings === null) return '<div class="skeleton loading-block"></div>';
    var list = showPast ? pastBookings() : upcomingBookings();
    if (!list.length) {
      if (showPast) return '';
      return '<div class="empty"><strong>' + esc(t('account.none')) + '</strong>' + esc(t('account.noneSub')) + '</div>';
    }
    var cancelable = !showPast && list.some(function (b) { return U.canCancel(b); });
    return '<div class="list">' + list.map(function (b) {
      var court = courtLabel(b.court_id);
      return '<div class="list-item">' +
        '<div class="when"><div class="d">' + esc(U.dayNumber(b.booking_date)) + '</div>' +
          '<div class="m">' + esc(U.monthShort(b.booking_date, lang())) + '</div></div>' +
        '<div class="grow">' +
          '<h3><span dir="auto">' + esc(court) + '</span> · <bdi>' + esc(U.rangeLabel(b.start_hour, b.end_hour)) + '</bdi></h3>' +
          '<p dir="auto">' + esc(U.formatDateLong(b.booking_date, lang())) + ' · <bdi>' + esc(money(b.total)) + '</bdi></p>' +
          '<div class="tag-row">' +
            '<span class="badge ' + (b.payment_status === 'paid' ? 'badge-paid' : 'badge-unpaid') + '">' +
              esc(t(b.payment_status === 'paid' ? 'status.paid' : 'status.unpaid')) + '</span>' +
            '<span class="badge badge-ghost">' + esc(b.reference) + '</span>' +
            '<span class="badge badge-ghost">' + esc(b.payment_method === 'cliq' ? t('payment.cliq') : t('payment.cash')) + '</span>' +
          '</div>' +
          (!showPast && U.canCancel(b)
            ? '<button type="button" class="btn btn-danger btn-sm" style="margin-top:10px" data-action="cancel-booking" data-id="' +
              esc(b.id) + '" data-ref="' + esc(b.reference) + '">' + esc(t('account.cancel')) + '</button>'
            : '') +
          (!showPast && b.payment_status === 'unpaid' && !U.canCancel(b)
            ? '<p class="muted small" style="margin-top:8px">' + esc(t('account.cancelTooLate')) + '</p>'
            : '') +
        '</div>' +
      '</div>';
    }).join('') + '</div>' +
      (cancelable ? '<p class="muted small" style="margin-top:10px">' + esc(t('account.cancelHint')) + '</p>' : '');
  }

  function messagesList() {
    if (state.notes === null) return '<div class="skeleton loading-block"></div>';
    if (!state.notes.length) {
      return '<p class="muted small">' + esc(t('account.noMessages')) + '</p>';
    }
    return '<div class="list">' + state.notes.map(function (n) {
      var payload = n.payload || {};
      var body = n.kind === 'booking_cancelled'
        ? t('notif.cancelledBody', {
            date: U.formatDateShort(payload.booking_date, lang()),
            court: payload.court_name || '',
            time: U.rangeLabel(payload.start_hour, payload.end_hour)
          })
        : '';
      return '<div class="list-item' + (n.read_at ? '' : ' is-alert') + '">' +
        '<div class="grow">' +
          '<h3>' + esc(t('notif.cancelledTitle')) + (payload.reference ? ' · ' + esc(payload.reference) : '') + '</h3>' +
          '<p>' + esc(body) + '</p>' +
          (payload.note
            ? '<p class="note-quote" dir="auto">' + esc(payload.note) + '</p>'
            : '') +
        '</div>' +
      '</div>';
    }).join('') + '</div>';
  }

  /* ---------------------------------------------------------------- render */

  function render() {
    updateChrome();
    updateFooter();

    if (!app) return;

    var html;
    switch (state.route.name) {
      case 'book': html = viewBook(); break;
      case 'auth': html = viewAuth(); break;
      case 'payment': html = viewPayment(); break;
      case 'confirmed': html = viewConfirmed(); break;
      case 'account': html = viewAccount(); break;
      default: html = state.configError ? configProblem() : viewHome();
    }
    app.innerHTML = html;
    if (state.route.name === 'auth' && state.authMode === 'verify') {
      updateResendLabel();
    } else {
      stopResendTicker();
    }
  }

  /* ---------------------------------------------------------------- actions */

  function clearAuthMessages() {
    state.authError = '';
    state.authNotice = '';
  }

  /* Rebuilds the selection's day board after sign-in so the daily limit is
     checked against this account's own hours before the payment screen. */
  function resumePendingPayment(pending) {
    var date = pending.date || state.date;
    state.date = date;
    return B.dayBoard(date).then(function (board) {
      if (board) {
        state.boards[date] = board;
        state.courts = board.courts || state.courts;
      }
      if (pending.end - pending.start > hoursLeftForDay(date)) {
        toast(t('book.dailyLimitReached', { hours: dailyLimitHours(date) }), 'error');
        state.sel = null;
        state.anySel = null;
        state.payment = null;
        go('#/book');
        return;
      }
      state.payment = {
        courtId: pending.courtId,
        start: pending.start,
        end: pending.end,
        method: 'cash',
        date: date
      };
      go('#/payment');
    }).catch(function () {
      /* The database still enforces the limit, so a failed refresh must not
         block a legitimate booking. */
      state.payment = {
        courtId: pending.courtId,
        start: pending.start,
        end: pending.end,
        method: 'cash',
        date: date
      };
      go('#/payment');
    });
  }

  function afterSignIn() {
    stopResendTicker();
    return refreshAuth().then(function () {
      state.verifyEmail = '';
      state.boards = {};
      if (state.bookings !== null) { state.bookings = null; state.notes = null; }
      if (state.pending) {
        var pending = state.pending;
        state.pending = null;
        return resumePendingPayment(pending);
      }
      go('#/account');
    });
  }

  function handleAuthSubmit(form) {
    var mode = form.getAttribute('data-form');
    var data = new FormData(form);
    clearAuthMessages();
    state.busy = true;
    render();

    var done = function (err) {
      state.busy = false;
      if (err) {
        state.authError = B.friendlyError(err);
        render();
      }
    };

    if (mode === 'login') {
      B.signIn(String(data.get('email') || '').trim(), String(data.get('password') || ''))
        .then(function () {
          state.busy = false;
          return afterSignIn();
        })
        .catch(done);
    } else if (mode === 'register') {
      var email = String(data.get('email') || '').trim();
      var phoneCheck = U.validatePhone(String(data.get('phone') || ''));
      if (!phoneCheck.ok) {
        state.busy = false;
        state.authError = t('errors.phoneInvalid');
        render();
        return;
      }
      var phone = phoneCheck.e164;
      B.signUp({
        email: email,
        password: String(data.get('password') || ''),
        fullName: String(data.get('fullName') || '').trim(),
        phone: phone
      }).then(function (result) {
        state.busy = false;
        if (!result.session) {
          /* Confirmation is required: Supabase already sent the signup email,
             and the account cannot sign in until it is confirmed, so show the
             code screen rather than a login form. */
          state.authMode = 'verify';
          state.verifyEmail = email;
          state.authError = '';
          state.authNotice = t('auth.verifyEmail');
          state.otpSentAt = Date.now();
          startResendTicker();
          go('#/auth/verify');
          return null;
        }
        return refreshAuth().then(function () {
          return beginEmailVerification(email).then(function () {
            go('#/auth/verify');
          });
        });
      }).catch(done);
    } else if (mode === 'forgot') {
      B.resetPassword(String(data.get('email') || '').trim()).then(function () {
        state.busy = false;
        state.authMode = 'login';
        state.authNotice = t('auth.resetRequested');
        go('#/auth/login');
      }).catch(done);
    } else if (mode === 'reset') {
      B.updatePassword(String(data.get('password') || '')).then(function () {
        state.busy = false;
        state.authNotice = t('auth.passwordUpdated');
        return afterSignIn();
      }).catch(done);
    } else if (mode === 'verify') {
      var token = String(data.get('token') || '').replace(/\D/g, '');
      if (token.length < 6) {
        state.busy = false;
        state.authError = t('errors.otpInvalid');
        render();
        return;
      }
      B.verifyEmailOtp(state.verifyEmail || accountEmail(), token, state.session ? 'email' : 'signup').then(function () {
        return refreshAuth();
      }).then(function () {
        state.busy = false;
        state.verifyEmail = '';
        state.authError = '';
        toast(t('auth.phoneVerified'), 'ok');
        return afterSignIn();
      }).catch(done);
    }
  }

  /* Sends (or re-sends) the 6-digit code by email. Never throws: the verify
     screen shows the problem and still offers "skip for now". */
  function beginEmailVerification(email) {
    state.verifyEmail = email || accountEmail();
    state.authError = '';
    state.authNotice = '';
    state.otpSentAt = Date.now();
    startResendTicker();

    return B.sendEmailOtp(state.verifyEmail).then(function () {
      return true;
    }).catch(function (err) {
      state.authError = B.friendlyError(err);
      return false;
    });
  }

  function startResendTicker() {
    stopResendTicker();
    state.verifyTicker = setInterval(updateResendLabel, 1000);
  }

  function stopResendTicker() {
    if (state.verifyTicker) {
      clearInterval(state.verifyTicker);
      state.verifyTicker = null;
    }
  }

  function updateResendLabel() {
    var button = document.getElementById('resendCode');
    if (!button) { stopResendTicker(); return; }
    var left = Math.ceil((60000 - (Date.now() - state.otpSentAt)) / 1000);
    if (left > 0) {
      button.disabled = true;
      button.textContent = t('auth.resendIn', { s: left });
    } else {
      button.disabled = false;
      button.textContent = t('auth.resend');
    }
  }

  function handleProfileSubmit(form) {
    var data = new FormData(form);
    var rawPhone = String(data.get('phone') || '').trim();
    var phoneCheck = rawPhone ? U.validatePhone(rawPhone) : { ok: true, e164: '' };
    if (!phoneCheck.ok) {
      toast(t('errors.phoneInvalid'), 'error');
      return;
    }
    state.busy = true;
    render();
    B.updateProfile({
      id: state.session.user.id,
      fullName: String(data.get('fullName') || '').trim(),
      phone: phoneCheck.e164
    }).then(function (profile) {
      state.busy = false;
      state.profile = profile;
      toast(t('account.saved'), 'ok');
      render();
    }).catch(function (err) {
      state.busy = false;
      toast(B.friendlyError(err), 'error');
      render();
    });
  }

  function continueToPayment() {
    var detail = selectionDetails();
    if (!detail) {
      toast(t('book.summaryEmpty'), 'error');
      return;
    }
    if (detail.total <= 0) {
      toast(t('errors.invalidHours'), 'error');
      return;
    }
    if (detail.hours > hoursLeftForDay(state.date)) {
      toast(t('book.dailyLimitReached', { hours: dailyLimitHours(state.date) }), 'error');
      return;
    }
    if (!state.session) {
      state.pending = { courtId: detail.court.id, start: detail.start, end: detail.end, date: state.date };
      go('#/auth/login');
      return;
    }
    if (verificationRequired() && !profileVerified()) {
      state.pending = { courtId: detail.court.id, start: detail.start, end: detail.end, date: state.date };
      state.verifyPhone = profilePhone();
      go('#/auth/verify');
      return;
    }
    state.payment = { courtId: detail.court.id, start: detail.start, end: detail.end, method: 'cash', date: state.date };
    go('#/payment');
  }

  function confirmBooking() {
    if (!state.payment || state.busy) return;
    var payment = state.payment;
    var name = displayName();
    var phone = (state.profile && state.profile.phone) || '';

    if (!payment.method) payment.method = 'cash';

    state.busy = true;
    render();

    B.createBooking({
      courtId: payment.courtId,
      date: payment.date,
      start: payment.start,
      end: payment.end,
      method: payment.method,
      name: name,
      phone: phone
    }).then(function (booking) {
      state.busy = false;
      state.confirmation = {
        booking: booking,
        courtName: courtLabel(booking.court_id)
      };
      state.sel = null;
      state.anySel = null;
      state.payment = null;
      state.openCourt = null;
      state.bookings = null;
      state.notes = null;
      invalidateBoard(booking.booking_date);
      go('#/confirmed');
    }).catch(function (err) {
      state.busy = false;
      toast(B.friendlyError(err), 'error');
      var message = String(err && err.message);
      if (message === 'slot_taken' || message === 'daily_limit') {
        invalidateBoard(payment.date);
        state.date = payment.date;
        state.payment = null;
        state.sel = null;
        state.anySel = null;
        go('#/book');
        ensureBoard(payment.date);
      } else {
        render();
      }
    });
  }

  function logout() {
    B.signOut().then(function () {
      state.session = null;
      state.profile = null;
      state.bookings = null;
      state.notes = null;
      state.pending = null;
      state.payment = null;
      toast(t('account.signedOut'), 'ok');
      go('#/');
    }).catch(function (err) {
      toast(B.friendlyError(err), 'error');
    });
  }

  /* ---------------------------------------------------------------- events */

  function wireEvents() {
    document.addEventListener('click', function (ev) {
      var trigger = ev.target.closest('[data-action]');
      if (!trigger) return;
      var action = trigger.getAttribute('data-action');

      if (action === 'goto') {
        ev.preventDefault();
        go(trigger.getAttribute('data-href') || '#/');
        return;
      }

      if (action === 'open-court') {
        var id = trigger.getAttribute('data-id');
        state.openCourt = id;
        state.sel = null;
        state.anySel = null;
        if (state.date !== today) { state.date = today; ensureBoard(today); }
        go('#/book');
        return;
      }

      if (action === 'pick-day') {
        var date = trigger.getAttribute('data-date');
        state.date = date;
        state.sel = null;
        state.anySel = null;
        state.openCourt = null;
        invalidateBoard(date);
        ensureBoard(date);
        render();
        return;
      }

      if (action === 'toggle-court') {
        var courtId = trigger.getAttribute('data-id');
        state.openCourt = state.openCourt === courtId ? null : courtId;
        render();
        return;
      }

      if (action === 'pick-hour') {
        var court = trigger.getAttribute('data-court');
        var hour = Number(trigger.getAttribute('data-hour'));
        pickHour(court, hour);
        render();
        return;
      }

      if (action === 'book-mode') {
        state.bookMode = trigger.getAttribute('data-mode') === 'court' ? 'court' : 'any';
        if (state.bookMode === 'any' && state.sel && !state.anySel) {
          state.anySel = { start: state.sel.start, end: state.sel.end };
        }
        render();
        return;
      }

      if (action === 'any-start') {
        var anyStart = Number(trigger.getAttribute('data-hour'));
        state.anySel = { start: anyStart, end: anyStart + 1 };
        syncAnyCourt();
        render();
        return;
      }

      if (action === 'any-end') {
        if (!state.anySel) return;
        state.anySel = { start: state.anySel.start, end: Number(trigger.getAttribute('data-hour')) };
        syncAnyCourt();
        render();
        return;
      }

      if (action === 'pick-any-court') {
        if (!state.sel) return;
        state.sel = {
          courtId: trigger.getAttribute('data-id'),
          start: state.sel.start,
          end: state.sel.end
        };
        render();
        return;
      }

      if (action === 'clear-selection') {
        state.sel = null;
        state.anySel = null;
        render();
        return;
      }

      if (action === 'continue') {
        continueToPayment();
        return;
      }

      if (action === 'confirm-booking') {
        confirmBooking();
        return;
      }

      if (action === 'logout') {
        logout();
        return;
      }

      if (action === 'mark-read') {
        B.markNotificationsRead().then(function () {
          state.notes = (state.notes || []).map(function (n) {
            return Object.assign({}, n, { read_at: n.read_at || new Date().toISOString() });
          });
          render();
        }).catch(function (err) { toast(B.friendlyError(err), 'error'); });
        return;
      }

      if (action === 'cancel-booking') {
        var bookingId = trigger.getAttribute('data-id');
        var reference = trigger.getAttribute('data-ref') || '';
        if (!bookingId) return;
        if (!window.confirm(t('account.cancelConfirm', { ref: reference }))) return;
        B.cancelBooking(bookingId).then(function () {
          toast(t('account.cancelled'), 'ok');
          state.bookings = null;
          state.boards = {};
          loadAccount();
        }).catch(function (err) {
          toast(B.friendlyError(err), 'error');
          state.bookings = null;
          loadAccount();
        });
        return;
      }

      if (action === 'resend-code') {
        var target = state.verifyEmail || accountEmail();
        if (target) beginEmailVerification(target).then(render);
        return;
      }

      if (action === 'skip-verify') {
        afterSignIn();
        return;
      }

      if (action === 'verify-email' || action === 'verify-phone') {
        var email = accountEmail();
        if (!email) {
          toast(t('auth.noPhone'), 'error');
          return;
        }
        beginEmailVerification(email).then(function () { go('#/auth/verify'); });
        return;
      }

      if (action === 'toggle-menu') {
        var nav = document.getElementById('siteNav');
        if (nav) nav.classList.toggle('is-open');
      }
    });

    document.addEventListener('change', function (ev) {
      var radio = ev.target.closest('[data-pay-method]');
      if (radio && state.payment) {
        state.payment.method = radio.value;
      }
    });

    document.addEventListener('submit', function (ev) {
      var form = ev.target.closest('form[data-form]');
      if (!form) return;
      ev.preventDefault();
      var kind = form.getAttribute('data-form');
      if (kind === 'profile') handleProfileSubmit(form);
      else handleAuthSubmit(form);
    });

    var menuBtn = document.getElementById('menuBtn');
    if (menuBtn) {
      menuBtn.addEventListener('click', function () {
        var nav = document.getElementById('siteNav');
        if (!nav) return;
        var open = nav.classList.toggle('is-open');
        menuBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
      });
    }

    document.querySelectorAll('#siteNav a').forEach(function (link) {
      link.addEventListener('click', function () {
        var nav = document.getElementById('siteNav');
        if (nav) nav.classList.remove('is-open');
      });
    });

    var langBtn = document.getElementById('langToggle');
    if (langBtn) {
      langBtn.addEventListener('click', function () {
        I.setLang(lang() === 'ar' ? 'en' : 'ar');
        applyLanguage();
        if (state.route.name === 'book' || state.route.name === 'home') {
          var date = state.route.name === 'home' ? today : state.date;
          invalidateBoard(date);
          ensureBoard(date);
        }
        render();
      });
    }

    window.addEventListener('hashchange', route);

    if (B.configured()) {
      B.subscribeNotifications(function () {
        if (state.notes !== null) {
          state.notes = null;
          if (state.session) loadAccount();
        }
      });
    }
  }

  function applyLanguage() {
    I.setLang(I.lang());
    I.apply(document);
    var langBtn = document.getElementById('langToggle');
    if (langBtn) langBtn.textContent = lang() === 'ar' ? 'English' : 'العربية';
  }

  function pickHour(courtId, hour) {
    var sel = state.sel;
    var left = hoursLeftForDay(state.date);
    if (left < 1) {
      toast(t('book.dailyLimitReached', { hours: dailyLimitHours(state.date) }), 'error');
      return;
    }
    if (!sel || sel.courtId !== courtId) {
      state.sel = { courtId: courtId, start: hour, end: hour + 1 };
      return;
    }
    if (hour < sel.start) {
      state.sel = { courtId: courtId, start: hour, end: hour + 1 };
      return;
    }
    if (hour === sel.start) {
      if (sel.end === sel.start + 1) return;
      state.sel = { courtId: courtId, start: hour, end: hour + 1 };
      return;
    }

    var maxEnd = sel.start + left;
    var end = Math.min(hour + 1, maxEnd);
    if (hour + 1 > maxEnd) {
      toast(t('book.dailyLimitReached', { hours: dailyLimitHours(state.date) }), 'error');
    }
    var free = true;
    for (var h = sel.start; h < end; h += 1) {
      if (!isHourFree(state.date, courtId, h)) { free = false; break; }
    }
    if (free) state.sel = { courtId: courtId, start: sel.start, end: end };
    else state.sel = { courtId: courtId, start: hour, end: hour + 1 };
  }

  /* Landing back from the email link (or re-entering the verify screen after
     the code was accepted) should continue the booking, not show the form. */
  function verificationComplete() {
    var r = currentRoute();
    return r.name === 'auth' && r.mode === 'verify' && profileVerified();
  }

  /* ---------------------------------------------------------------- start */

  function start() {
    applyLanguage();
    wireEvents();

    /* Supabase consumes #access_token=…&type=recovery while the client is
       created, so create it first, then take over the hash. */
    var recovery = /type=recovery/.test(window.location.hash || '');

    var ready = B.configured() ? B.ensureClient() : Promise.resolve(null);

    ready.then(function () {
      if (recovery) {
        state.authMode = 'reset';
        try { window.history.replaceState(null, '', window.location.pathname + '#/auth/reset'); }
        catch (err) { window.location.hash = '#/auth/reset'; }
        return null;
      }
      return refreshAuth();
    }).catch(function (err) {
      state.configError = !B.configured();
      if (B.configured()) toast(B.friendlyError(err), 'error');
    }).then(function () {
      if (!B.configured() || state.courts) return null;
      return B.courts().then(function (list) { state.courts = list; }).catch(function () { return null; });
    }).then(function () {
      if (B.configured()) {
        B.onAuthStateChange(function (event, session) {
          var changed = Boolean(session) !== Boolean(state.session) ||
            (session && state.session && session.user && state.session.user &&
              session.user.id !== state.session.user.id);
          state.session = session;
          if (changed) {
            B.profile().then(function (profile) {
              state.profile = profile;
              if (verificationComplete()) afterSignIn();
              else render();
            }).catch(function () { render(); });
          }
          if (event === 'SIGNED_OUT') {
            state.profile = null;
            state.bookings = null;
            state.notes = null;
            state.boards = {};
            render();
          }
        }).catch(function () {});
      }
      if (verificationComplete()) afterSignIn();
      else route();
      if (B.configured()) ensureBoard(today);
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }
}());
