/* Supabase access: one lazily-created client, the RPC calls the app needs, and
   friendly error messages. Nothing here holds data of its own. */
(function (global) {
  'use strict';

  var CDN = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.js';
  var CONFIG = global.NAFFA_CONFIG || {};
  var URL = String(CONFIG.supabaseUrl || '').trim().replace(/\/+$/, '');
  var KEY = String(CONFIG.supabaseAnonKey || '').trim();

  var client = null;
  var clientPromise = null;

  function configured() {
    return Boolean(URL && KEY);
  }

  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      var existing = document.querySelector('script[data-supabase-client]');
      if (global.supabase) { resolve(); return; }
      if (existing) {
        existing.addEventListener('load', function () { resolve(); });
        existing.addEventListener('error', function () { reject(new Error('supabase_load')); });
        return;
      }
      var tag = document.createElement('script');
      tag.src = src;
      tag.async = true;
      tag.setAttribute('data-supabase-client', '1');
      tag.onload = function () { resolve(); };
      tag.onerror = function () { reject(new Error('supabase_load')); };
      document.head.append(tag);
    });
  }

  function ensureClient() {
    if (!configured()) return Promise.reject(new Error('not_configured'));
    if (client) return Promise.resolve(client);
    if (clientPromise) return clientPromise;

    clientPromise = loadScript(CDN).then(function () {
      if (!global.supabase || typeof global.supabase.createClient !== 'function') {
        throw new Error('supabase_load');
      }
      client = global.supabase.createClient(URL, KEY, {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true
        }
      });
      return client;
    });

    return clientPromise;
  }

  /* ---------- Error messages ---------- */

  var ERROR_KEYS = {
    slot_taken: 'errors.slotTaken',
    not_signed_in: 'errors.notSignedIn',
    not_staff: 'errors.notStaff',
    booking_paid: 'errors.bookingPaid',
    booking_not_found: 'errors.notFound',
    invalid_hours: 'errors.invalidHours',
    invalid_date: 'errors.invalidDate',
    slot_in_past: 'errors.slotPast',
    daily_limit: 'errors.dailyLimit',
    too_far_ahead: 'errors.tooFarAhead',
    invalid_name: 'errors.invalidName',
    invalid_payment_method: 'errors.invalidPayment',
    invalid_price: 'errors.invalidPrice',
    duplicate_court_name: 'errors.duplicateCourtName',
    not_verified: 'errors.notVerified',
    court_not_found: 'errors.courtNotFound',
    too_late_to_cancel: 'errors.tooLateCancel',
    not_your_booking: 'errors.notYours',
    invalid_status: 'errors.generic',
    invalid_user: 'errors.invalidUser',
    invalid_staff: 'errors.invalidStaff',
    invalid_membership: 'errors.invalidMembership',
    membership_overlap: 'errors.membershipOverlap',
    membership_not_found: 'errors.membershipNotFound',
    invalid_email: 'errors.invalidEmail'
  };

  function friendlyError(err) {
    var t = global.NaffaI18n ? global.NaffaI18n.t : function (k) { return k; };
    if (!err) return t('errors.generic');
    if (err.message === 'not_configured') return t('errors.config');
    if (err.message === 'supabase_load' || err.name === 'TypeError') return t('errors.network');

    var raw = String(err.message || '');
    if (ERROR_KEYS[raw]) return t(ERROR_KEYS[raw]);

    var code = String(err.code || '');
    if (code === '23P01' || /overlap|exclusion/i.test(raw)) return t('errors.slotTaken');
    if (code === '42501') return t('errors.notStaff');

    if (/invalid login credentials/i.test(raw)) return t('errors.badCredentials');
    if (/already registered|already been registered/i.test(raw)) return t('errors.emailTaken');
    if (/password should be at least/i.test(raw)) return t('errors.weakPassword');
    if (/unable to validate email|invalid email/i.test(raw)) return t('errors.invalidEmail');
    if (/invalid token|token has expired|invalid otp|otp.*expired|invalid.*verification/i.test(raw)) {
      return t('errors.otpInvalid');
    }
    if (/email rate limit|security purposes|only request this after|rate limit|too many/i.test(raw)) return t('errors.otpTooMany');
    if (/phone provider|error sending|sms|unable to send|invalid phone/i.test(raw)) return t('errors.smsNotConfigured');
    if (/error sending.*email|smtp|email.*not.*(sent|configured)|unable to send/i.test(raw)) return t('errors.emailNotConfigured');
    if (/failed to fetch|networkerror|load failed/i.test(raw)) return t('errors.network');

    return t('errors.generic');
  }

  /* ---------- Auth ---------- */

  function getSession() {
    return ensureClient().then(function (sb) {
      return sb.auth.getSession().then(function (res) { return res.data.session || null; });
    });
  }

  function signIn(email, password) {
    return ensureClient().then(function (sb) {
      return sb.auth.signInWithPassword({ email: email, password: password });
    }).then(function (res) {
      if (res.error) throw res.error;
      return res.data.session;
    });
  }

  function signUp(payload) {
    return ensureClient().then(function (sb) {
      return sb.auth.signUp({
        email: payload.email,
        password: payload.password,
        options: {
          data: { full_name: payload.fullName || '', phone: payload.phone || '' },
          emailRedirectTo: global.location.origin + global.location.pathname
        }
      });
    }).then(function (res) {
      if (res.error) throw res.error;
      return { session: res.data.session || null, user: res.data.user || null };
    });
  }

  function signOut() {
    return ensureClient().then(function (sb) { return sb.auth.signOut(); });
  }

  function resetPassword(email) {
    return ensureClient().then(function (sb) {
      return sb.auth.resetPasswordForEmail(email, {
        redirectTo: global.location.origin + global.location.pathname
      });
    }).then(function (res) {
      if (res.error) throw res.error;
      return true;
    });
  }

  function updatePassword(password) {
    return ensureClient().then(function (sb) {
      return sb.auth.updateUser({ password: password });
    }).then(function (res) {
      if (res.error) throw res.error;
      return true;
    });
  }

  /* Sends a verification code by email (Supabase Auth). The account must exist,
     so a stray call cannot create users. A pending sign-up gets the signup
     confirmation resent; a confirmed account gets a one-time code. */
  function sendEmailOtp(email) {
    return ensureClient().then(function (sb) {
      var redirectTo = global.location.origin + global.location.pathname;
      return sb.auth.signInWithOtp({
        email: email,
        options: {
          shouldCreateUser: false,
          emailRedirectTo: redirectTo
        }
      }).then(function (res) {
        if (!res.error) return true;
        return sb.auth.resend({ type: 'signup', email: email, options: { emailRedirectTo: redirectTo } })
          .then(function (again) {
            if (again.error) throw again.error;
            return true;
          });
      });
    });
  }

  /* Confirms an email with the code from the message. A pending sign-up uses
     type 'signup', an already-confirmed account uses 'email'; try the expected
     one first, then the other so either screen works. */
  function verifyEmailOtp(email, token, type) {
    var types = type === 'signup' ? ['signup', 'email'] : ['email', 'signup'];
    return ensureClient().then(function (sb) {
      function attempt(index) {
        return sb.auth.verifyOtp({ email: email, token: token, type: types[index] }).then(function (res) {
          if (!res.error) return res.data.session || null;
          if (index + 1 < types.length) return attempt(index + 1);
          throw res.error;
        });
      }
      return attempt(0);
    });
  }

  function onAuthStateChange(handler) {
    return ensureClient().then(function (sb) {
      return sb.auth.onAuthStateChange(function (event, session) {
        handler(event, session || null);
      });
    });
  }

  function profile() {
    return ensureClient().then(function (sb) {
      return sb.auth.getUser().then(function (res) {
        var user = res.data && res.data.user;
        if (!user) return null;
        return sb.from('profiles')
          .select('id, full_name, phone, verified, role, username')
          .eq('id', user.id)
          .maybeSingle()
          .then(function (row) {
            if (row.error) throw row.error;
            return row.data;
          });
      });
    });
  }

  function updateProfile(changes) {
    return ensureClient().then(function (sb) {
      return sb.from('profiles')
        .update({ full_name: changes.fullName, phone: changes.phone })
        .eq('id', changes.id)
        .select('id, full_name, phone, role, username')
        .maybeSingle();
    }).then(function (res) {
      if (res.error) throw res.error;
      return res.data;
    });
  }

  /* ---------- Customer data ---------- */

  function dayBoard(date) {
    return ensureClient().then(function (sb) {
      return sb.rpc('day_board', { p_date: date });
    }).then(function (res) {
      if (res.error) throw res.error;
      return res.data;
    });
  }

  function createBooking(payload) {
    return ensureClient().then(function (sb) {
      return sb.rpc('create_booking', {
        p_court_id: payload.courtId,
        p_date: payload.date,
        p_start: payload.start,
        p_end: payload.end,
        p_method: payload.method,
        p_name: payload.name,
        p_phone: payload.phone
      });
    }).then(function (res) {
      if (res.error) throw res.error;
      return res.data;
    });
  }

  function courts() {
    return ensureClient().then(function (sb) {
      return sb.from('courts')
        .select('id, name, name_ar, price_per_hour, sort_order')
        .eq('is_active', true)
        .order('sort_order', { ascending: true });
    }).then(function (res) {
      if (res.error) throw res.error;
      return res.data || [];
    });
  }

  function myBookings() {
    return ensureClient().then(function (sb) {
      return sb.auth.getUser().then(function (res) {
        var user = res.data && res.data.user;
        if (!user) return [];
        return sb.from('bookings')
          .select('id, reference, court_id, booking_date, start_hour, end_hour, payment_method, payment_status, source, total, customer_name, customer_phone, created_at')
          .eq('user_id', user.id)
          .order('booking_date', { ascending: true })
          .order('start_hour', { ascending: true })
          .then(function (rows) {
            if (rows.error) throw rows.error;
            return rows.data || [];
          });
      });
    });
  }

  /* Releases a customer's own unpaid booking. The database enforces both the
     ownership and the one-hour cutoff, so a stale screen cannot slip through. */
  function cancelBooking(bookingId) {
    return ensureClient().then(function (sb) {
      return sb.rpc('customer_cancel_booking', { p_booking: bookingId });
    }).then(function (res) {
      if (res.error) throw res.error;
      return res.data || null;
    });
  }

  function notifications() {
    return ensureClient().then(function (sb) {
      return sb.from('notifications')
        .select('id, kind, payload, created_at, read_at')
        .order('created_at', { ascending: false });
    }).then(function (res) {
      if (res.error) throw res.error;
      return res.data || [];
    });
  }

  function markNotificationsRead() {
    return ensureClient().then(function (sb) {
      return sb.rpc('mark_notifications_read');
    }).then(function (res) {
      if (res.error) throw res.error;
      return true;
    });
  }

  /* ---------- Staff data ---------- */

  function staffBoard(date) {
    return ensureClient().then(function (sb) {
      return sb.rpc('staff_board', { p_date: date });
    }).then(function (res) {
      if (res.error) throw res.error;
      return res.data;
    });
  }

  function staffCreateBooking(payload) {
    return ensureClient().then(function (sb) {
      return sb.rpc('staff_create_booking', {
        p_date: payload.date,
        p_name: payload.name,
        p_court: payload.courtId,
        p_start: payload.start,
        p_end: payload.end,
        p_phone: payload.phone || '',
        p_training: Boolean(payload.training),
        p_staff: payload.staffId || null
      });
    }).then(function (res) {
      if (res.error) throw res.error;
      return res.data;
    });
  }

  function staffDashboard() {
    return ensureClient().then(function (sb) {
      return sb.rpc('staff_dashboard');
    }).then(function (res) {
      if (res.error) throw res.error;
      return res.data;
    });
  }

  function staffMemberships() {
    return ensureClient().then(function (sb) {
      return sb.rpc('staff_memberships');
    }).then(function (res) {
      if (res.error) throw res.error;
      return res.data;
    });
  }

  function staffCreateMembership(payload) {
    return ensureClient().then(function (sb) {
      return sb.rpc('staff_create_membership', {
        p_user: payload.userId,
        p_start: payload.start,
        p_end: payload.end
      });
    }).then(function (res) {
      if (res.error) throw res.error;
      return res.data;
    });
  }

  function staffDeleteMembership(membershipId) {
    return ensureClient().then(function (sb) {
      return sb.rpc('staff_delete_membership', { p_membership: membershipId });
    }).then(function (res) {
      if (res.error) throw res.error;
      return res.data || null;
    });
  }

  function staffCancelBooking(bookingId, note) {
    return ensureClient().then(function (sb) {
      return sb.rpc('staff_cancel_booking', { p_booking: bookingId, p_note: note || null });
    }).then(function (res) {
      if (res.error) throw res.error;
      return res.data || null;
    });
  }

  /* Posts the cancellation to the Netlify function, which re-checks our staff
     role server-side before talking to SMTP. Resolves false rather than
     throwing: the booking is already cancelled, so the caller just warns. */
  function sendCancelEmail(booking, note) {
    return ensureClient().then(function (sb) {
      return sb.auth.getSession().then(function (res) {
        var session = res.data && res.data.session;
        if (!session) return false;
        return global.fetch('/.netlify/functions/cancel-email', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer ' + session.access_token
          },
          body: JSON.stringify({ booking: booking, note: note || '' })
        }).then(function (response) {
          if (response.ok) return response.json().then(function (body) { return Boolean(body && body.ok); });
          return response.text().then(function (text) {
            global.console.warn('cancel email failed', response.status, text.slice(0, 200));
            return false;
          });
        });
      });
    }).catch(function () {
      return false;
    });
  }

  function staffSetPayment(bookingId, status) {
    return ensureClient().then(function (sb) {
      return sb.rpc('staff_set_payment', { p_booking: bookingId, p_status: status });
    }).then(function (res) {
      if (res.error) throw res.error;
      return res.data;
    });
  }

  function staffUpdateSettings(payload) {
    return ensureClient().then(function (sb) {
      return sb.rpc('staff_update_settings', {
        p_academy_name: payload.academyName,
        p_phone: payload.phone,
        p_cliq_alias: payload.cliqAlias,
        p_address: payload.address,
        p_open_hour: payload.openHour,
        p_close_hour: payload.closeHour,
        p_night_from_hour: payload.nightFromHour,
        p_require_verification: Boolean(payload.requireVerification),
        p_longitude: payload.longitude == null ? null : payload.longitude,
        p_notify_on_booking: Boolean(payload.notifyOnBooking),
        p_notify_email: payload.notifyEmail || ''
      });
    }).then(function (res) {
      if (res.error) throw res.error;
      return res.data;
    });
  }

  function staffUpdateCourts(courts) {
    return ensureClient().then(function (sb) {
      return sb.rpc('staff_update_courts', { p_courts: courts });
    }).then(function (res) {
      if (res.error) throw res.error;
      return res.data;
    });
  }

  /* ---------- Realtime ---------- */

  /* Calls onChange whenever a booking row changes. Returns a function that
     stops the subscription. */
  function subscribeBookings(onChange) {
    var channel = null;
    var cancelled = false;

    ensureClient().then(function (sb) {
      if (cancelled) return;
      channel = sb.channel('naffa-bookings')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'bookings' }, onChange)
        .subscribe();
    }).catch(function () { /* realtime is a bonus, never a blocker */ });

    return function unsubscribe() {
      cancelled = true;
      if (channel && client) client.removeChannel(channel);
    };
  }

  function subscribeNotifications(onChange) {
    var channel = null;
    var cancelled = false;

    ensureClient().then(function (sb) {
      if (cancelled) return;
      channel = sb.channel('naffa-notifications')
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications' }, onChange)
        .subscribe();
    }).catch(function () {});

    return function unsubscribe() {
      cancelled = true;
      if (channel && client) client.removeChannel(channel);
    };
  }

  global.NaffaBackend = {
    configured: configured,
    ensureClient: ensureClient,
    friendlyError: friendlyError,
    getSession: getSession,
    signIn: signIn,
    signUp: signUp,
    signOut: signOut,
    resetPassword: resetPassword,
    updatePassword: updatePassword,
    sendEmailOtp: sendEmailOtp,
    verifyEmailOtp: verifyEmailOtp,
    onAuthStateChange: onAuthStateChange,
    profile: profile,
    updateProfile: updateProfile,
    dayBoard: dayBoard,
    courts: courts,
    createBooking: createBooking,
    myBookings: myBookings,
    cancelBooking: cancelBooking,
    notifications: notifications,
    markNotificationsRead: markNotificationsRead,
    staffBoard: staffBoard,
    staffCreateBooking: staffCreateBooking,
    staffDashboard: staffDashboard,
    staffMemberships: staffMemberships,
    staffCreateMembership: staffCreateMembership,
    staffDeleteMembership: staffDeleteMembership,
    staffSetPayment: staffSetPayment,
    staffCancelBooking: staffCancelBooking,
    sendCancelEmail: sendCancelEmail,
    staffUpdateSettings: staffUpdateSettings,
    staffUpdateCourts: staffUpdateCourts,
    subscribeBookings: subscribeBookings,
    subscribeNotifications: subscribeNotifications
  };
}(window));
