/* Emails reception about a new booking.

   The database trigger public.notify_new_booking() posts the booking here with
   pg_net, so the message goes out even when nobody has the staff portal open.
   This function never trusts the request for the destination: it reads
   academy_settings (which staff edit in Settings) and sends only when
   "email me on every new booking" is on.

   SMTP settings live in Netlify environment variables, never in the repo.
   When BOOKING_ALERT_SECRET is set, the x-alert-secret header must match it. */

'use strict';

const { sendMail } = require('./lib/smtp');

const SUPABASE_URL = process.env.SUPABASE_URL || '';
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || '';
const ALERT_SECRET = process.env.BOOKING_ALERT_SECRET || '';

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

/* Request text ends up in the subject and the HTML. Drop line breaks (header
   injection), collapse whitespace and cap the length. */
function cleanText(value, max) {
  return String(value == null ? '' : value)
    .replace(/[\r\n]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max || 120);
}

function dateLabel(iso) {
  const parts = String(iso || '').split('-');
  if (parts.length !== 3) return String(iso || '');
  const day = Number(parts[2]);
  return day + ' ' + (MONTHS[Number(parts[1]) - 1] || '') + ' ' + parts[0];
}

function hoursLabel(start, end) {
  return pad(start) + ':00 - ' + pad(end) + ':00';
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

/* The switch and the address are the source of truth, not the request. */
async function notificationSettings() {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) return null;
  const url = SUPABASE_URL + '/rest/v1/academy_settings?id=eq.1&select=notify_on_booking,notify_email';
  const res = await fetch(url, {
    headers: {
      apikey: SUPABASE_ANON_KEY,
      Authorization: 'Bearer ' + SUPABASE_ANON_KEY
    }
  });
  if (!res.ok) return null;
  const rows = await res.json();
  return rows && rows[0] ? rows[0] : null;
}

function render(d) {
  const training = d.is_training
    ? '<div style="margin:18px 0 0;padding:12px 16px;background:#edfce9;border-left:3px solid #16e60f;border-radius:8px;">' +
        '<div style="font-size:11px;letter-spacing:.12em;text-transform:uppercase;color:#5c6b85;font-weight:600;">Training session</div>' +
        '<div style="color:#0c1d37;font-size:15px;margin-top:4px;">' + esc(d.staff_name || 'No staff member assigned') + '</div>' +
      '</div>'
    : '';

  const phone = d.customer_phone ? esc(d.customer_phone) : 'Not given';

  return '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f7fb;margin:0;padding:24px 0;font-family:-apple-system,BlinkMacSystemFont,\'Segoe UI\',Roboto,Helvetica,Arial,sans-serif;">' +
    '<tr><td align="center">' +
      '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border:1px solid #e0e7f1;border-radius:14px;overflow:hidden;">' +
        '<tr><td style="background:#0c1d37;padding:22px 28px;">' +
          '<img src="' + esc(SITE_URL) + '/assets/logo-mark.png" width="104" height="56" alt="Naffa Tennis Academy" style="display:block;border:0;width:104px;height:56px;" />' +
          '<div style="color:#ffffff;font-size:17px;font-weight:700;margin-top:12px;">Naffa Tennis Academy</div>' +
          '<div style="color:#16e60f;font-size:12px;font-weight:600;letter-spacing:.6px;text-transform:uppercase;margin-top:4px;">New booking</div>' +
        '</td></tr>' +
        '<tr><td style="padding:28px 28px 8px;">' +
          '<div style="color:#0c1d37;font-size:20px;font-weight:700;">' + esc(d.customer_name || 'A customer') + ' booked a court</div>' +
          '<p style="color:#22314c;font-size:15px;line-height:1.55;margin:12px 0 0;">' +
            esc(d.court_name || '') + ' · ' + esc(dateLabel(d.booking_date)) + ' · ' + esc(hoursLabel(d.start_hour, d.end_hour)) +
          '</p>' +
          training +
        '</td></tr>' +
        '<tr><td style="padding:18px 28px 6px;">' +
          '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:14px;color:#22314c;">' +
            '<tr><td style="padding:6px 0;color:#5c6b85;width:120px;">Reference</td><td style="padding:6px 0;font-weight:600;">' + esc(d.reference) + '</td></tr>' +
            '<tr><td style="padding:6px 0;color:#5c6b85;">Customer</td><td style="padding:6px 0;">' + esc(d.customer_name || '') + '</td></tr>' +
            '<tr><td style="padding:6px 0;color:#5c6b85;">Phone</td><td style="padding:6px 0;">' + phone + '</td></tr>' +
            '<tr><td style="padding:6px 0;color:#5c6b85;">Court</td><td style="padding:6px 0;">' + esc(d.court_name || '') + '</td></tr>' +
            '<tr><td style="padding:6px 0;color:#5c6b85;">Date</td><td style="padding:6px 0;">' + esc(dateLabel(d.booking_date)) + '</td></tr>' +
            '<tr><td style="padding:6px 0;color:#5c6b85;">Time</td><td style="padding:6px 0;">' + esc(hoursLabel(d.start_hour, d.end_hour)) + '</td></tr>' +
            '<tr><td style="padding:6px 0;color:#5c6b85;">Payment</td><td style="padding:6px 0;">' +
              esc(d.payment_method === 'cliq' ? 'CliQ' : 'Cash') + ' · ' + esc(d.payment_status === 'paid' ? 'Paid' : 'Unpaid') + '</td></tr>' +
            '<tr><td style="padding:6px 0;color:#5c6b85;">Source</td><td style="padding:6px 0;">' +
              esc(d.source === 'manual' ? 'Added at the desk' : 'Booked online') + '</td></tr>' +
          '</table>' +
        '</td></tr>' +
        '<tr><td align="center" style="padding:16px 28px 28px;">' +
          '<a href="' + esc(SITE_URL) + '/staff.html#/bookings" style="display:inline-block;background:#16e60f;color:#06152b;text-decoration:none;font-size:15px;font-weight:600;padding:13px 26px;border-radius:9px;">Open the staff board</a>' +
        '</td></tr>' +
        '<tr><td style="padding:0 28px 24px;">' +
          '<div style="border-top:1px solid #e0e7f1;padding-top:16px;color:#8794a8;font-size:12px;line-height:1.6;">' +
            'Turn this email off under Staff portal → Settings → New booking notifications.' +
          '</div>' +
        '</td></tr>' +
      '</table>' +
    '</td></tr>' +
  '</table>';
}

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') return fail(405, 'method_not_allowed');

  if (ALERT_SECRET) {
    const supplied = (event.headers && (event.headers['x-alert-secret'] || event.headers['X-Alert-Secret'])) || '';
    if (supplied !== ALERT_SECRET) return fail(403, 'bad_secret');
  }

  let payload;
  try {
    payload = JSON.parse(event.body || '{}');
  } catch (err) {
    return fail(400, 'bad_json');
  }

  let settings;
  try {
    settings = await notificationSettings();
  } catch (err) {
    return fail(502, 'settings_unreachable');
  }
  if (!settings || !settings.notify_on_booking) return answer({ ok: false, error: 'disabled' });

  const to = String(settings.notify_email || '').trim();
  if (!to || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to)) return fail(422, 'no_recipient');
  if (!SMTP.user || !SMTP.pass || !SMTP.from) return fail(500, 'smtp_not_configured');

  const booking = payload.booking || {};

  const reference = String(booking.reference || '').trim();
  const bookingDate = String(booking.booking_date || '');
  const start = Number(booking.start_hour);
  const end = Number(booking.end_hour);

  if (!/^[A-Za-z0-9-]{1,32}$/.test(reference)) return fail(422, 'bad_booking');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(bookingDate)) return fail(422, 'bad_booking');
  if (!Number.isInteger(start) || !Number.isInteger(end) ||
      start < 0 || end > 24 || end <= start) {
    return fail(422, 'bad_booking');
  }

  const b = {
    reference,
    booking_date: bookingDate,
    start_hour: start,
    end_hour: end,
    court_name: cleanText(booking.court_name, 80),
    customer_name: cleanText(booking.customer_name, 120),
    customer_phone: cleanText(booking.customer_phone, 40),
    payment_method: booking.payment_method === 'cliq' ? 'cliq' : 'cash',
    payment_status: booking.payment_status === 'paid' ? 'paid' : 'unpaid',
    source: booking.source === 'manual' ? 'manual' : 'online',
    is_training: Boolean(booking.is_training),
    staff_name: cleanText(booking.staff_name, 120)
  };

  const subject = 'New booking: ' + b.reference + ' - ' + dateLabel(b.booking_date) +
    ' ' + hoursLabel(b.start_hour, b.end_hour);

  try {
    await sendMail(SMTP, {
      to,
      fromName: FROM_NAME,
      subject,
      html: render(b)
    });
  } catch (err) {
    return fail(502, String((err && err.message) || err).slice(0, 300));
  }

  return answer({ ok: true, to });
};
