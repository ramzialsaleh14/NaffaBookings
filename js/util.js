/* Shared helpers: dates in Jordan time, money, small DOM utilities.
   Written as a UMD-ish module so tests/checks.mjs can import it in Node. */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.NaffaUtil = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var TZ = 'Asia/Amman';

  function pad2(n) { return String(n).padStart(2, '0'); }

  /* ---------- Dates (Jordan wall clock, no UTC drift) ---------- */

  function parseISO(iso) {
    var parts = String(iso || '').split('-');
    if (parts.length !== 3) return null;
    return { y: Number(parts[0]), m: Number(parts[1]), d: Number(parts[2]) };
  }

  function isoDate(date) {
    return date.getFullYear() + '-' + pad2(date.getMonth() + 1) + '-' + pad2(date.getDate());
  }

  function isValidISO(iso) {
    var p = parseISO(iso);
    if (!p) return false;
    var d = new Date(Date.UTC(p.y, p.m - 1, p.d));
    return d.getUTCFullYear() === p.y && d.getUTCMonth() === p.m - 1 && d.getUTCDate() === p.d;
  }

  function addDays(iso, days) {
    var p = parseISO(iso);
    if (!p) return iso;
    var d = new Date(Date.UTC(p.y, p.m - 1, p.d + Number(days || 0)));
    return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate());
  }

  function dayOfWeek(iso) {
    var p = parseISO(iso);
    if (!p) return 0;
    return new Date(Date.UTC(p.y, p.m - 1, p.d)).getUTCDay();
  }

  /* Current date/time in Amman. Uses Intl so the result is correct even when
     the device is set to another time zone. */
  function nowInAmman() {
    var fmt = new Intl.DateTimeFormat('en-CA', {
      timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
    });
    var out = {};
    fmt.formatToParts(new Date()).forEach(function (part) {
      if (part.type !== 'literal') out[part.type] = part.value;
    });
    var hour = Number(out.hour);
    if (hour === 24) hour = 0;
    return {
      date: out.year + '-' + out.month + '-' + out.day,
      hour: hour,
      minute: Number(out.minute)
    };
  }

  function todayISO() { return nowInAmman().date; }

  /* ---------- Memberships ---------- */

  var MEMBERSHIP_SOON_DAYS = 7;

  /* Whole days from one ISO date to another (negative when `to` is earlier). */
  function daysBetween(fromISO, toISO) {
    var a = utcDateFromISO(fromISO);
    var b = utcDateFromISO(toISO);
    if (isNaN(a.getTime()) || isNaN(b.getTime())) return 0;
    return Math.round((b - a) / 86400000);
  }

  /* Where a membership stands on `today`:
       upcoming  the period has not started yet
       active    running, with more than MEMBERSHIP_SOON_DAYS days left
       expiring  running, and ending within MEMBERSHIP_SOON_DAYS days
       expired   the last day has passed
     `daysLeft` is the number of whole days left (0 on the last day). */
  function membershipState(membership, today) {
    if (!membership || !membership.starts_on || !membership.ends_on) {
      return { state: 'expired', daysLeft: 0, startsIn: 0 };
    }
    var t = today || todayISO();
    if (String(membership.starts_on) > t) {
      return { state: 'upcoming', daysLeft: 0, startsIn: daysBetween(t, membership.starts_on) };
    }
    if (String(membership.ends_on) < t) {
      return { state: 'expired', daysLeft: 0, startsIn: 0 };
    }
    var left = daysBetween(t, membership.ends_on);
    return {
      state: left <= MEMBERSHIP_SOON_DAYS ? 'expiring' : 'active',
      daysLeft: left,
      startsIn: 0
    };
  }

  /* ---------- Cancellation window ---------- */

  var CANCEL_LEAD_MINUTES = 60;

  /* Whole minutes from the Amman wall clock "now" until the booking starts;
     negative once it has begun. */
  function minutesUntilStart(booking, now) {
    var n = now || nowInAmman();
    var days = Math.round((utcDateFromISO(booking.booking_date) - utcDateFromISO(n.date)) / 86400000);
    return days * 1440 + Number(booking.start_hour) * 60 - (n.hour * 60 + n.minute);
  }

  /* A customer may release an unpaid booking until an hour before it starts. */
  function canCancel(booking, now) {
    if (!booking || booking.payment_status !== 'unpaid') return false;
    return minutesUntilStart(booking, now) >= CANCEL_LEAD_MINUTES;
  }

  /* Courts with every hour of [start, end) free. `isFree(courtId, hour)` keeps
     the availability rules in one place. */
  function courtsFreeForRange(courts, start, end, isFree) {
    if (!courts || !(end > start)) return [];
    return courts.filter(function (court) {
      for (var h = start; h < end; h += 1) {
        if (!isFree(court.id, h)) return false;
      }
      return true;
    });
  }

  function utcDateFromISO(iso) {
    var p = parseISO(iso);
    if (!p) return new Date(NaN);
    return new Date(Date.UTC(p.y, p.m - 1, p.d));
  }

  function intlDate(iso, locale, options) {
    var d = utcDateFromISO(iso);
    if (isNaN(d.getTime())) return '';
    var opts = Object.assign({ timeZone: 'UTC' }, options);
    return new Intl.DateTimeFormat(locale, opts).format(d);
  }

  /* "Thu 1 Oct 2026" */
  function formatDateLong(iso, lang) {
    return intlDate(iso, lang === 'ar' ? 'ar-JO-u-nu-latn' : 'en-GB', {
      weekday: 'short', day: 'numeric', month: 'short', year: 'numeric'
    });
  }

  /* "1 Oct 2026" */
  function formatDateShort(iso, lang) {
    return intlDate(iso, lang === 'ar' ? 'ar-JO-u-nu-latn' : 'en-GB', {
      day: 'numeric', month: 'short', year: 'numeric'
    });
  }

  function weekdayShort(iso, lang) {
    return intlDate(iso, lang === 'ar' ? 'ar-JO-u-nu-latn' : 'en-GB', { weekday: 'short' });
  }

  function weekdayLong(iso, lang) {
    return intlDate(iso, lang === 'ar' ? 'ar-JO-u-nu-latn' : 'en-GB', { weekday: 'long' });
  }

  function monthShort(iso, lang) {
    return intlDate(iso, lang === 'ar' ? 'ar-JO-u-nu-latn' : 'en-GB', { month: 'short' });
  }

  function dayNumber(iso) {
    var p = parseISO(iso);
    return p ? String(p.d) : '';
  }

  /* "08:00" — 24-hour clock in both languages */
  function hourLabel(hour) {
    var h = Math.max(0, Math.min(24, Number(hour)));
    return pad2(h % 24) + ':00';
  }

  /* "17:00 – 19:00" */
  function rangeLabel(start, end) {
    return hourLabel(start) + ' – ' + hourLabel(end);
  }

  /* Used for the date strip heading: "Dec 2026" */
  function monthYear(iso, lang) {
    return intlDate(iso, lang === 'ar' ? 'ar-JO-u-nu-latn' : 'en-GB', { month: 'long', year: 'numeric' });
  }

  /* ---------- Money ---------- */

  function money(amount, currency, lang) {
    var value = Number(amount);
    if (!isFinite(value)) value = 0;
    var fractionDigits = Math.abs(value % 1) > 0.0001 ? 2 : 0;
    try {
      return new Intl.NumberFormat(lang === 'ar' ? 'ar-JO-u-nu-latn' : 'en-JO', {
        style: 'currency',
        currency: currency || 'JOD',
        minimumFractionDigits: fractionDigits,
        maximumFractionDigits: fractionDigits
      }).format(value);
    } catch (err) {
      return (currency || 'JOD') + ' ' + value.toFixed(fractionDigits);
    }
  }

  /* ---------- Text ---------- */

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function initials(name) {
    var parts = String(name || '').trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return '?';
    return (parts[0].charAt(0) + (parts[1] ? parts[1].charAt(0) : '')).toUpperCase();
  }

  /* Supabase stores phone numbers as E.164 digits without the plus. Display
     them the same way everywhere, including numbers saved before this rule. */
  function formatPhone(value) {
    var raw = String(value == null ? '' : value).trim();
    if (!raw) return '';
    if (/^[+\d][\d\s\-().]*$/.test(raw)) return normalizePhone(raw);
    return raw;
  }

  /* Jordanian numbers are typed every way possible: 0792093186, 792093186,
     +962792093186. Supabase wants E.164, so normalise before sending a code. */
  function normalizePhone(value) {
    var raw = String(value == null ? '' : value).trim().replace(/[\s\-().]/g, '');
    if (!raw) return '';
    if (raw.charAt(0) === '+') return raw;
    if (/^00/.test(raw)) return '+' + raw.slice(2);
    if (/^0\d{8,9}$/.test(raw)) return '+962' + raw.slice(1);
    if (/^962\d{7,9}$/.test(raw)) return '+' + raw;
    if (/^7\d{8}$/.test(raw)) return '+962' + raw;
    return raw;
  }

  /* Offline validity check — no SMS, no API. Accepts Jordanian mobiles
     (+962 77/78/79 xxxxxxx), Jordanian landlines and any other E.164 number. */
  function validatePhone(value) {
    var raw = String(value == null ? '' : value).trim();
    if (!raw) return { ok: false, empty: true, e164: '' };
    var e164 = normalizePhone(raw);
    if (/^\+9627[789]\d{7}$/.test(e164)) return { ok: true, e164: e164, type: 'mobile' };
    if (/^\+962[2-9]\d{7}$/.test(e164)) return { ok: true, e164: e164, type: 'landline' };
    if (/^\+[1-9]\d{7,14}$/.test(e164)) return { ok: true, e164: e164, type: 'international' };
    return { ok: false, empty: false, e164: e164 };
  }

  /* Localised court name: name_ar when the interface is Arabic and the
     academy filled one in. */
  function courtName(court, lang) {
    if (!court) return '';
    if (lang === 'ar' && court.name_ar) return court.name_ar;
    return court.name || '';
  }

  /* ---------- Small DOM helpers (browser only) ---------- */

  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (key) {
        if (key === 'class') node.className = attrs[key];
        else if (key === 'text') node.textContent = attrs[key];
        else if (key === 'html') node.innerHTML = attrs[key];
        else if (key.slice(0, 2) === 'on' && typeof attrs[key] === 'function') {
          node.addEventListener(key.slice(2).toLowerCase(), attrs[key]);
        } else if (attrs[key] != null && attrs[key] !== false) {
          node.setAttribute(key, attrs[key]);
        }
      });
    }
    for (var i = 2; i < arguments.length; i += 1) {
      var child = arguments[i];
      if (child == null || child === false) continue;
      if (Array.isArray(child)) child.forEach(function (c) { if (c != null) node.append(c); });
      else node.append(child.nodeType ? child : document.createTextNode(String(child)));
    }
    return node;
  }

  function on(root, event, selector, handler) {
    root.addEventListener(event, function (ev) {
      var target = ev.target.closest(selector);
      if (target && root.contains(target)) handler(ev, target);
    });
  }

  function debounce(fn, wait) {
    var timer = null;
    return function () {
      var args = arguments, self = this;
      clearTimeout(timer);
      timer = setTimeout(function () { fn.apply(self, args); }, wait || 200);
    };
  }

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  return {
    TZ: TZ,
    parseISO: parseISO,
    isoDate: isoDate,
    isValidISO: isValidISO,
    addDays: addDays,
    dayOfWeek: dayOfWeek,
    nowInAmman: nowInAmman,
    todayISO: todayISO,
    MEMBERSHIP_SOON_DAYS: MEMBERSHIP_SOON_DAYS,
    daysBetween: daysBetween,
    membershipState: membershipState,
    minutesUntilStart: minutesUntilStart,
    canCancel: canCancel,
    courtsFreeForRange: courtsFreeForRange,
    formatDateLong: formatDateLong,
    formatDateShort: formatDateShort,
    weekdayShort: weekdayShort,
    weekdayLong: weekdayLong,
    monthShort: monthShort,
    dayNumber: dayNumber,
    hourLabel: hourLabel,
    rangeLabel: rangeLabel,
    monthYear: monthYear,
    money: money,
    escapeHtml: escapeHtml,
    initials: initials,
    formatPhone: formatPhone,
    normalizePhone: normalizePhone,
    validatePhone: validatePhone,
    courtName: courtName,
    el: el,
    on: on,
    debounce: debounce,
    clamp: clamp
  };
});
