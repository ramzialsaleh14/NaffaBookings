/* Emails a customer that reception cancelled their booking, including the
   note the staff member typed.

   Only a signed-in staff account may call it: the caller's Supabase token is
   passed through to the `is_staff()` RPC, so the rule stays in the database.
   SMTP settings live in Netlify environment variables, never in the repo. */

'use strict';

const { sendMail } = require('./lib/smtp');

const SUPABASE_URL = process.env.SUPABASE_URL || '';
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || '';

const SMTP = {
  host: process.env.SMTP_HOST || 'smtp-relay.brevo.com',
  port: process.env.SMTP_PORT || '587',
  user: process.env.SMTP_USER || '',
  pass: process.env.SMTP_PASS || '',
  from: process.env.MAIL_FROM || ''
};

const FROM_NAME = process.env.MAIL_FROM_NAME || 'Naffa Tennis Academy';
const SITE_URL = process.env.SITE_URL || 'https://naffatennisacademy.netlify.app';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function esc(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function pad(n) {
  return String(n).padStart(2, '0');
}

function dateLabel(iso) {
  const parts = String(iso || '').split('-');
  if (parts.length !== 3) return String(iso || '');
  const day = Number(parts[2]);
  return day + ' ' + (MONTHS[Number(parts[1]) - 1] || '') + ' ' + parts[0];
}

function hoursLabel(start, end) {
  return pad(start) + ':00 – ' + pad(end) + ':00';
}

function answer(body) {
  return {
    statusCode: 200,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
    body: JSON.stringify(body)
  };
}

function fail(statusCode, message) {
  return {
    statusCode,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
    body: JSON.stringify({ ok: false, error: message })
  };
}

async function isStaff(token) {
  const res = await fetch(SUPABASE_URL + '/rest/v1/rpc/is_staff', {
    method: 'POST',
    headers: {
      apikey: SUPABASE_ANON_KEY,
      Authorization: 'Bearer ' + token,
      'Content-Type': 'application/json'
    },
    body: '{}'
  });
  if (!res.ok) return false;
  return (await res.json()) === true;
}

function render(d) {
  const note = d.note
    ? '<div style="margin:18px 0 0;padding:14px 16px;background:#f1f5fb;border-left:3px solid #16e60f;border-radius:8px;">' +
        '<div style="font-size:11px;letter-spacing:.12em;text-transform:uppercase;color:#5c6b85;font-weight:600;">Note from the academy</div>' +
        '<div style="color:#0c1d37;font-size:15px;line-height:1.5;margin-top:6px;">' + esc(d.note) + '</div>' +
      '</div>'
    : '';

  return '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f7fb;margin:0;padding:24px 0;font-family:-apple-system,BlinkMacSystemFont,\'Segoe UI\',Roboto,Helvetica,Arial,sans-serif;">' +
    '<tr><td align="center">' +
      '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border:1px solid #e0e7f1;border-radius:14px;overflow:hidden;">' +
        '<tr><td style="background:#0c1d37;padding:22px 28px;">' +
          '<img src="' + esc(SITE_URL) + '/assets/logo-mark.png" width="104" height="56" alt="Naffa Tennis Academy" style="display:block;border:0;width:104px;height:56px;" />' +
          '<div style="color:#ffffff;font-size:17px;font-weight:700;margin-top:12px;">Naffa Tennis Academy</div>' +
          '<div style="color:#16e60f;font-size:12px;font-weight:600;letter-spacing:.6px;text-transform:uppercase;margin-top:4px;">Al-Hussein Sports City &middot; Amman</div>' +
        '</td></tr>' +
        '<tr><td style="padding:28px 28px 8px;">' +
          '<div style="color:#0c1d37;font-size:20px;font-weight:700;">Your booking was cancelled</div>' +
          '<div style="color:#5c6b85;font-size:14px;margin-top:6px;direction:rtl;text-align:right;">تم إلغاء حجزك</div>' +
          '<p style="color:#22314c;font-size:15px;line-height:1.55;margin:16px 0 0;">' +
            'Hello ' + esc(d.customer_name || 'there') + ', reception has cancelled this reservation:' +
          '</p>' +
          note +
        '</td></tr>' +
        '<tr><td style="padding:18px 28px 6px;">' +
          '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:14px;color:#22314c;">' +
            '<tr><td style="padding:6px 0;color:#5c6b85;width:110px;">Reference</td><td style="padding:6px 0;font-weight:600;">' + esc(d.reference) + '</td></tr>' +
            '<tr><td style="padding:6px 0;color:#5c6b85;">Court</td><td style="padding:6px 0;">' + esc(d.court_name) + '</td></tr>' +
            '<tr><td style="padding:6px 0;color:#5c6b85;">Date</td><td style="padding:6px 0;">' + esc(dateLabel(d.booking_date)) + '</td></tr>' +
            '<tr><td style="padding:6px 0;color:#5c6b85;">Time</td><td style="padding:6px 0;">' + esc(hoursLabel(d.start_hour, d.end_hour)) + '</td></tr>' +
          '</table>' +
        '</td></tr>' +
        '<tr><td style="padding:8px 28px 0;">' +
          '<p style="color:#5c6b85;font-size:13px;line-height:1.55;margin:0;">' +
            'Nothing was charged. You can book another hour at any time.' +
          '</p>' +
        '</td></tr>' +
        '<tr><td align="center" style="padding:16px 28px 28px;">' +
          '<a href="' + esc(SITE_URL) + '/#/book" style="display:inline-block;background:#16e60f;color:#06152b;text-decoration:none;font-size:15px;font-weight:600;padding:13px 26px;border-radius:9px;">Book another court</a>' +
        '</td></tr>' +
        '<tr><td style="padding:0 28px 24px;">' +
          '<div style="border-top:1px solid #e0e7f1;padding-top:16px;color:#8794a8;font-size:12px;line-height:1.6;">' +
            'Questions? Reply to this email or call +962 78 814 9916.<br>Naffa Tennis Academy &middot; Al-Hussein Sports City, Amman' +
          '</div>' +
        '</td></tr>' +
      '</table>' +
    '</td></tr>' +
  '</table>';
}

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') return fail(405, 'method_not_allowed');

  const auth = (event.headers && (event.headers.authorization || event.headers.Authorization)) || '';
  const token = auth.replace(/^Bearer\s+/i, '');
  if (!token) return fail(401, 'not_signed_in');
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) return fail(500, 'not_configured');

  let staff = false;
  try {
    staff = await isStaff(token);
  } catch (err) {
    return fail(502, 'auth_unreachable');
  }
  if (!staff) return fail(403, 'not_staff');

  let payload;
  try {
    payload = JSON.parse(event.body || '{}');
  } catch (err) {
    return fail(400, 'bad_json');
  }

  const booking = payload.booking || {};
  const to = String(booking.customer_email || '').trim();
  if (!to || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to)) return fail(422, 'no_recipient');

  if (!SMTP.user || !SMTP.pass || !SMTP.from) return fail(500, 'smtp_not_configured');

  const subject = booking.note
    ? 'Cancelled: ' + booking.reference + ' (' + dateLabel(booking.booking_date) + ')'
    : 'Your booking ' + booking.reference + ' was cancelled';

  try {
    await sendMail(SMTP, {
      to,
      fromName: FROM_NAME,
      subject,
      html: render(Object.assign({}, booking, { note: payload.note || booking.note || '' }))
    });
  } catch (err) {
    return fail(502, String((err && err.message) || err).slice(0, 300));
  }

  return answer({ ok: true, to });
};
