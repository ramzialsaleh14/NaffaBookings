# Naffa Tennis Academy

Court booking website and staff portal for **Naffa Tennis Academy**, Amman.
Static site (no build step) on **Netlify**, data in **Supabase** (Postgres +
Auth + Row Level Security). English and Arabic, with a full RTL layout.

**Live:** <https://naffatennisacademy.netlify.app> · **Staff:** <https://naffatennisacademy.netlify.app/staff>

> Already deployed and wired to project `ssyfekvrjmvqmkhlepsu`: the schema is
> applied, e-mail confirmation is off, and one staff account exists
> (`reception01`). Change that password in *Authentication → Users* and set your
> real phone / CliQ alias in [`js/config.js`](js/config.js).

Built from the *Naffa Tennis Booking Concept Demo* PDF and modelled on the
structure of the `invoicespayments` project: plain HTML/CSS/JS, `supabase-js`
loaded from a CDN, and a `sql/` folder you run once in the dashboard.

---

## Run it locally

```powershell
python tools\serve.py          # http://localhost:8888
```

- Customer site — <http://localhost:8888/>
- Staff portal — <http://localhost:8888/staff> (same rewrite as Netlify)

`tools/serve.py` restarts instantly on refresh; there is no watch/build step.

Checks for the shared logic (dates, money, dictionary parity):

```powershell
node tests\checks.js
```

---

## One-time Supabase setup

The project is `ssyfekvrjmvqmkhleps` → `https://ssyfekvrjmvqmkhleps.supabase.co`.

1. **Create the schema** — *SQL Editor → New query*, paste all of
   [`sql/schema.sql`](sql/schema.sql), **Run**. It creates the tables, the
   no-double-booking constraint, the RPCs and every RLS policy, and seeds the
   three courts. Safe to run again.
2. **Optional sample data** — run [`sql/demo-data.sql`](sql/demo-data.sql) to
   fill today's board with a few bookings.
3. **Turn email confirmation off** — *Authentication → Sign In / Providers →
   Email*: **Confirm email → OFF**, so a new customer can book immediately.
   (Leave *Allow new users to sign up* ON: customers register themselves.)
4. **Create the staff account** — follow [`sql/staff-account.sql`](sql/staff-account.sql):
   add the user in *Authentication → Users* (`reception01@staff.naffatennis.academy`),
   then run the `update` that sets `role = 'staff'`.
5. **Fill in the config** — *Project Settings → API keys*, copy the **Project URL**
   and the **publishable** (or legacy `anon`) key into
   [`js/config.js`](js/config.js):

   ```js
   window.NAFFA_CONFIG = {
     supabaseUrl: 'https://ssyfekvrjmvqmkhleps.supabase.co',
     supabaseAnonKey: 'sb_publishable_…',
     staffDomain: 'staff.naffatennis.academy',
     academy: { name: '…', phone: '…', cliqAlias: '…', address: 'Amman, Jordan' }
   };
   ```

   The publishable key is designed to ship to browsers; the policies decide what
   it may do. **Never** put the `service_role` / secret key in this file.

---

## Deploy

The repository root *is* the site (`netlify.toml` sets `publish = "."`).
It is already linked to the Netlify site `naffatennisacademy`:

```powershell
npx netlify deploy --prod --dir . --no-build
```

New Netlify sites on this team inherit **Netlify SSO / password protection**,
which serves a *Login Redirect* instead of the site. Turn it off under
*Project configuration → Access & security → Visitor access*, or
`PATCH /api/v1/sites/<id>` with `{"sso_login": false}`.

`/#/staff` links work because `netlify.toml` rewrites `/staff` and `/staff/*`
to `staff.html`.

---

## What the customer sees

| Step | Screen |
| --- | --- |
| 1 | Home: three courts with today's free-hour counts |
| 2 | **Book a court** — today and the next **2 days only** (also enforced by the database); each court expands to its free hours. Booked and already-started hours are not offered |
| 3 | Tap a start hour, then an end hour; the sticky bar shows court, time, hours, the day/night rate split and the total |
| 4 | **Continue** → login gate (four fields to register: name, email, phone, password) |
| 5 | **Payment** — cash at the academy or CliQ transfer (no online card processing) |
| 6 | **Confirmed** — reference (`NTA-1042`), court, date, time, total and UNPAID status |

`My bookings` lists upcoming and past reservations and any message from staff
(for example a cancellation), with unread ones highlighted.

## What staff see

1. **Staff sign in** — username + password, no Register button. Accounts are
   issued by the academy; `reception01` signs in as
   `reception01@staff.naffatennis.academy`.
2. **Dashboard** — today at a glance: hours booked per court, unpaid count,
   money collected.
3. **Check bookings** — one grid with every hour of all three courts for any
   date. Paid, unpaid and manual bookings are colour-coded, and each booking
   shows the customer's phone number (tap to call). Unpaid bookings get
   **Mark paid** and **Delete**; paid ones get **Mark unpaid**. Deleting frees
   the hours and writes a message to the customer's account.
4. **Add booking manually** — date + customer name + court + from/to hour, for
   walk-ins and phone calls. It appears on the board instantly, tagged *Manual*.
   Staff are not limited to the customer booking window.
5. **Settings** — the academy name, contact phone, CliQ name, address, opening
   hours, the hour the court lights come on, and the day / night price of every
   court. Everything here appears on the customer site immediately.

Live updates: the staff board subscribes to Postgres changes and refreshes when
a customer books or cancels.

---

## How the data works

```
courts              3 rows: name, name_ar, day price and night price per hour
academy_settings    name, phone, CliQ, address, hours, lights-on hour, currency
profiles            one per auth user: full_name, phone, role ('customer' | 'staff')
bookings            court + date + [start_hour, end_hour) + customer + payment
notifications       messages for customers (cancellations)
court_availability  public, read-only view: which hour blocks are taken
```

**Double booking cannot happen.** `bookings_no_overlap` is a GiST exclusion
constraint on `(court_id, booking_date, int4range(start_hour, end_hour))`, so the
database itself rejects an overlapping row even when two customers press Confirm
at the same instant. The app turns that into *"That time was just booked by
someone else."*

**Writes go through RPCs, not the table.** There is no INSERT/UPDATE/DELETE
policy on `bookings`; the only ways in are:

| RPC | Who | What it enforces |
| --- | --- | --- |
| `create_booking` | signed-in customer | hours inside opening times, not in the past, real court, own account, price from the court |
| `staff_board` | staff | returns names and payment state for a date |
| `staff_create_booking` | staff | manual booking, paid at the desk, tagged `manual` |
| `staff_set_payment` | staff | paid ⇄ unpaid |
| `staff_delete_booking` | staff | **unpaid only**; writes the customer's cancellation message, then deletes the row |

**Who can read what.** `court_availability` exposes only occupied hour blocks, so
visitors can see free hours before signing in. Customers see their own bookings
and messages; staff see everything. `is_staff()` reads `profiles.role`, and
`role`/`username` cannot be changed from the browser (column privileges).

**Time.** Hours are integers (8…21) and dates are `date`, interpreted as Jordan
wall-clock time (`Asia/Amman`), so a booking never shifts with daylight saving or
a device in another time zone.

**Prices.** Every court has a **day price** and a **night price** per hour. The
`night_from_hour` setting (when the court lights come on) splits them: with
lights at 18:00, a 17:00–20:00 booking is one day hour plus two night hours.
`court_total()` does this sum inside the database, so the stored total can never
disagree with what the customer was shown.

**Booking window.** `create_booking` refuses any date after today + 2
(`booking_window_days()`), so the rule holds even if someone calls the API
directly. Staff bookings are not limited.

**Payment.** Cash and CliQ are settled at the academy, so every booking is
created `unpaid`. Staff mark it paid at the desk, and can put it back to unpaid
if a payment is reversed. There is no card processor and no card data anywhere
in the system.

---

## Phone verification (OTP)

Registering sends a **6-digit code by SMS** and asks for it before the account
is considered confirmed. The flow uses Supabase Auth (phone provider); the
verified flag is mirrored to `profiles.phone_verified` by a trigger, and staff
see the number on every booking.

**Current state: ON, with test numbers only.** `require_phone_verification` is
`true`, so `create_booking` refuses unverified accounts. No SMS gateway is
connected yet, so only the numbers in the project's `sms_test_otp` can receive a
code — both use code **`123456`**:

| Number | Use |
| --- | --- |
| `+962 792 093 186` | the owner's own account |
| `+962 790 000 000` | a spare demo account |

To let a client or a friend try the site before a gateway exists, add their
number in *Authentication → Phone → Test phone numbers* (or tell me and I'll add
it), or switch the requirement off in *Staff → Settings*.

**Connecting a real sender.** Supabase can either use Twilio directly
(*Authentication → Providers → Phone*) or route through the **Send SMS Hook**
(`auth-hooks/send-sms-hook`) to any provider — a small Netlify function with the
hook secret. Twilio to Jordan costs **$0.4429 per SMS** plus ~$1.15/month for a
number; WhatsApp authentication messages are cheaper but need a Meta business
account, a WhatsApp sender and an approved authentication template.

When the sender works: send one real test code, then delete the two test numbers
from `sms_test_otp` so no account can be opened with a guessed code.

Unverified customers see a *Verify* button on **My bookings**, and the payment
screen sends them back to it. Numbers typed as `0792093186` are converted to
`+962792093186` before the code is requested.

---

## Files

```
index.html          customer app shell
staff.html          staff portal shell
css/app.css         shared styles (logical properties → RTL for free)
js/config.js        Supabase URL + publishable key, academy details
js/backend.js       Supabase client, RPC calls, friendly errors
js/util.js          Amman dates, money, escaping, DOM helpers (CommonJS-exported)
js/i18n.js          English + Arabic dictionaries, direction, `t()`
js/customer.js      booking flow, auth, my bookings
js/staff.js         sign in, dashboard, day board, manual booking
sql/schema.sql      tables, RLS, RPCs, exclusion constraint (run once)
sql/staff-account.sql  how to issue an employee account
sql/demo-data.sql   optional sample bookings
netlify.toml        publish root, /staff rewrites, headers
tools/serve.py      local server with the same rewrites
tests/checks.js     node checks for dates, money and dictionary parity
```

## Troubleshooting

| Symptom | Cause |
| --- | --- |
| "The booking service is not configured yet" | `js/config.js` still has an empty `supabaseAnonKey` |
| Staff sign-in says *Staff accounts only* | the account exists but `profiles.role` is still `customer` — run the update in `sql/staff-account.sql` |
| Deleting a booking fails with *Paid bookings cannot be deleted* | mark it unpaid first, or leave it as a record |
| New customer cannot sign in right after registering | email confirmation is ON — turn it off (step 3) |
| Arabic layout flips but some icons point the wrong way | the arrow in *back* links flips via `[dir="rtl"]`; add new directional icons there |
