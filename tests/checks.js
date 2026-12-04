/* Node checks for the pure logic: dates in Jordan time, money, and that the
   Arabic dictionary never falls behind the English one.

   Run:  node tests/checks.js
*/
'use strict';

const assert = require('node:assert/strict');
const path = require('node:path');

const U = require(path.join(__dirname, '..', 'js', 'util.js'));
const I18n = require(path.join(__dirname, '..', 'js', 'i18n.js'));

let passed = 0;
function check(name, fn) {
  try {
    fn();
    passed += 1;
    console.log('  ok  ' + name);
  } catch (err) {
    console.error('  FAIL  ' + name + '\n        ' + err.message);
    process.exitCode = 1;
  }
}

console.log('i18n');

check('English and Arabic define the same keys', () => {
  const en = Object.keys(I18n.STRINGS.en).sort();
  const ar = Object.keys(I18n.STRINGS.ar).sort();
  const missingAr = en.filter((k) => !(k in I18n.STRINGS.ar));
  const extraAr = ar.filter((k) => !(k in I18n.STRINGS.en));
  assert.deepEqual(missingAr, [], 'missing in ar: ' + missingAr.join(', '));
  assert.deepEqual(extraAr, [], 'not in en: ' + extraAr.join(', '));
});

check('placeholders match between languages', () => {
  const tokens = (text) => (String(text).match(/\{\w+\}/g) || []).sort();
  Object.keys(I18n.STRINGS.en).forEach((key) => {
    assert.deepEqual(tokens(I18n.STRINGS.ar[key]), tokens(I18n.STRINGS.en[key]), key);
  });
});

check('no empty translations', () => {
  ['en', 'ar'].forEach((lang) => {
    Object.keys(I18n.STRINGS[lang]).forEach((key) => {
      assert.ok(String(I18n.STRINGS[lang][key]).trim().length > 0, lang + ' ' + key);
    });
  });
});

console.log('dates');

check('addDays crosses months and years', () => {
  assert.equal(U.addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(U.addDays('2026-03-01', -1), '2026-02-28');
  assert.equal(U.addDays('2028-02-28', 1), '2028-02-29');
  assert.equal(U.addDays('2026-10-01', 30), '2026-10-31');
});

check('isValidISO rejects impossible dates', () => {
  assert.equal(U.isValidISO('2026-10-01'), true);
  assert.equal(U.isValidISO('2026-02-30'), false);
  assert.equal(U.isValidISO('2026-13-01'), false);
  assert.equal(U.isValidISO('01-10-2026'), false);
});

check('weekday is time-zone independent', () => {
  // 1 Oct 2026 is a Thursday in Amman and everywhere else.
  assert.equal(U.dayOfWeek('2026-10-01'), 4);
  assert.equal(U.weekdayShort('2026-10-01', 'en'), 'Thu');
});

check('hours are padded 24-hour labels', () => {
  assert.equal(U.hourLabel(8), '08:00');
  assert.equal(U.hourLabel(17), '17:00');
  assert.equal(U.hourLabel(0), '00:00');
  assert.equal(U.rangeLabel(17, 19), '17:00 – 19:00');
});

check('nowInAmman returns a valid Amman date and hour', () => {
  const now = U.nowInAmman();
  assert.equal(U.isValidISO(now.date), true);
  assert.ok(now.hour >= 0 && now.hour <= 23, 'hour ' + now.hour);
});

console.log('memberships');

check('daysBetween counts whole days between ISO dates', () => {
  assert.equal(U.daysBetween('2026-12-01', '2026-12-31'), 30);
  assert.equal(U.daysBetween('2026-12-31', '2026-12-01'), -30);
  assert.equal(U.daysBetween('2028-02-28', '2028-03-01'), 2);
});

check('membership state follows the from/to dates', () => {
  const today = '2026-12-04';
  assert.equal(U.membershipState({ starts_on: '2026-12-01', ends_on: '2026-12-31' }, today).state, 'active');
  assert.equal(U.membershipState({ starts_on: '2026-12-01', ends_on: '2026-12-11' }, today).state, 'expiring');
  assert.equal(U.membershipState({ starts_on: '2026-12-10', ends_on: '2027-01-10' }, today).state, 'upcoming');
  assert.equal(U.membershipState({ starts_on: '2026-11-01', ends_on: '2026-12-03' }, today).state, 'expired');
});

check('a membership ends today but still counts as expiring', () => {
  const today = '2026-12-04';
  const s = U.membershipState({ starts_on: '2026-12-01', ends_on: '2026-12-04' }, today);
  assert.equal(s.state, 'expiring');
  assert.equal(s.daysLeft, 0);
});

check('the first and last day are inside the membership', () => {
  const today = '2026-12-04';
  assert.equal(U.membershipState({ starts_on: today, ends_on: today }, today).state, 'expiring');
  assert.equal(U.membershipState({ starts_on: '2026-12-05', ends_on: '2026-12-20' }, today).startsIn, 1);
});

check('a broken membership never looks active', () => {
  assert.equal(U.membershipState(null, '2026-12-04').state, 'expired');
  assert.equal(U.membershipState({ starts_on: '2026-12-01' }, '2026-12-04').state, 'expired');
});

console.log('display');

check('money keeps Latin digits in Arabic', () => {
  const ar = U.money(30, 'JOD', 'ar');
  assert.match(ar, /[0-9]/, 'expected Latin digits, got ' + ar);
  assert.match(U.money(30, 'JOD', 'en'), /30/);
});

check('court names fall back to the English name', () => {
  const court = { name: 'Court 2', name_ar: 'الملعب 2' };
  assert.equal(U.courtName(court, 'ar'), 'الملعب 2');
  assert.equal(U.courtName({ name: 'Court 3' }, 'ar'), 'Court 3');
  assert.equal(U.courtName(court, 'en'), 'Court 2');
});

check('initials are two letters at most', () => {
  assert.equal(U.initials('Omar Haddad'), 'OH');
  assert.equal(U.initials('Dana'), 'D');
  assert.equal(U.initials(''), '?');
});

check('phone numbers display in E.164', () => {
  assert.equal(U.formatPhone('962790000000'), '+962790000000');
  assert.equal(U.formatPhone('+962 79 000 0000'), '+962790000000');
  assert.equal(U.formatPhone('0792093186'), '+962792093186');
  assert.equal(U.formatPhone(''), '');
});

check('local Jordanian numbers become E.164', () => {
  assert.equal(U.normalizePhone('0792093186'), '+962792093186');
  assert.equal(U.normalizePhone('792093186'), '+962792093186');
  assert.equal(U.normalizePhone('00962792093186'), '+962792093186');
  assert.equal(U.normalizePhone('+962 79 209 3186'), '+962792093186');
  assert.equal(U.normalizePhone(''), '');
});

check('phone validity check accepts real formats and rejects junk', () => {
  assert.equal(U.validatePhone('0792093186').ok, true);
  assert.equal(U.validatePhone('0792093186').e164, '+962792093186');
  assert.equal(U.validatePhone('+962 78 123 4567').ok, true);
  assert.equal(U.validatePhone('+962 6 555 1234').type, 'landline');
  assert.equal(U.validatePhone('+1 415 555 2671').ok, true);
  assert.equal(U.validatePhone('07920931').ok, false);
  assert.equal(U.validatePhone('12345').ok, false);
  assert.equal(U.validatePhone('not a phone').ok, false);
  assert.equal(U.validatePhone('').empty, true);
});

console.log('cancellation window');

check('an unpaid booking can be cancelled more than an hour ahead', () => {
  const now = { date: '2026-12-02', hour: 16, minute: 0 };
  assert.equal(U.canCancel({ booking_date: '2026-12-02', start_hour: 17, payment_status: 'unpaid' }, now), true);
  assert.equal(U.canCancel({ booking_date: '2026-12-03', start_hour: 10, payment_status: 'unpaid' }, now), true);
  assert.equal(U.minutesUntilStart({ booking_date: '2026-12-03', start_hour: 10 }, now), 1080);
});

check('the cutoff is exactly one hour before the start', () => {
  const now = { date: '2026-12-02', hour: 16, minute: 0 };
  assert.equal(U.canCancel({ booking_date: '2026-12-02', start_hour: 17, payment_status: 'unpaid' },
    { date: '2026-12-02', hour: 16, minute: 1 }), false);
  assert.equal(U.canCancel({ booking_date: '2026-12-02', start_hour: 17, payment_status: 'unpaid' }, now), true);
  assert.equal(U.canCancel({ booking_date: '2026-12-02', start_hour: 16, payment_status: 'unpaid' }, now), false);
});

check('paid or past bookings cannot be cancelled', () => {
  const now = { date: '2026-12-02', hour: 10, minute: 30 };
  assert.equal(U.canCancel({ booking_date: '2026-12-05', start_hour: 20, payment_status: 'paid' }, now), false);
  assert.equal(U.canCancel({ booking_date: '2026-12-01', start_hour: 20, payment_status: 'unpaid' }, now), false);
  assert.equal(U.canCancel(null, now), false);
});

console.log('finding a free court');

check('a range is free only when every hour of it is free on that court', () => {
  const courts = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  const busy = { a: [10], b: [11], c: [] };
  const isFree = (id, hour) => !busy[id].includes(hour);

  assert.deepEqual(U.courtsFreeForRange(courts, 10, 12, isFree).map((c) => c.id), ['c']);
  assert.deepEqual(U.courtsFreeForRange(courts, 12, 13, isFree).map((c) => c.id), ['a', 'b', 'c']);
  assert.deepEqual(U.courtsFreeForRange(courts, 10, 11, isFree).map((c) => c.id), ['b', 'c']);
});

check('degenerate ranges return no courts', () => {
  const courts = [{ id: 'a' }];
  const isFree = () => true;
  assert.deepEqual(U.courtsFreeForRange(courts, 10, 10, isFree), []);
  assert.deepEqual(U.courtsFreeForRange(courts, 12, 10, isFree), []);
  assert.deepEqual(U.courtsFreeForRange([], 10, 12, isFree), []);
});

check('html escaping neutralises markup', () => {
  assert.equal(U.escapeHtml('<img src=x onerror="a">'), '&lt;img src=x onerror=&quot;a&quot;&gt;');
});

console.log('\n' + passed + ' checks passed' + (process.exitCode ? ' — with failures' : ''));
