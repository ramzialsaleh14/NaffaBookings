# Naffa Tennis Academy

Court booking website and staff portal for **Naffa Tennis Academy**, Amman.
Static site (no build step) on **Netlify**, data in **Supabase** (Postgres +
Auth + Row Level Security). English and Arabic, with a full RTL layout.

**Live:** <https://naffatennisacademy.netlify.app> · **Staff:** <https://naffatennisacademy.netlify.app/staff>
**Code:** <https://github.com/ramzialsaleh14/NaffaBookings> (branch `main`)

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

Checks for the shared logic (dates, money, memberships, dictionary parity):

```powershell
node tests\checks.js
```

---

## One-time Supabase setup

The project is `ssyfekvrjmvqmkhleps` → `https://ssyfekvrjmvqmkhleps.supabase.co`.

1. **Create the schema** — *SQL Editor → New query*, paste all of
   [`sql/schema.sql`](sql/schema.sql), **Run**. It creates the tables, the
   no-double-booking and no-overlap constraints, the RPCs and every RLS policy,
   seeds the three courts, and enables the new-booking alert trigger. Safe to
   run again (including on a project that already has the earlier version).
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
| 2 | **Book a court** — today and the next **2 days only** (also enforced by the database). Two modes: *Any court* (default) asks for the hours first, then offers the courts free for the whole range; *Pick a court* lists each court's free hours. Booked and already-started hours are never offered. A signed-in customer may hold **2 hours per day** across all courts, and the page shows how many are left |
| 3 | Tap a start hour, then an end hour; the sticky bar shows court, time, hours, the day/night rate split and the total |
| 4 | **Continue** → login gate (four fields to register: name, email, phone, password) |
| 5 | **Payment** — cash at the academy or CliQ transfer (no online card processing) |
| 6 | **Confirmed** — reference (`NTA-1042`), court, date, time, total and UNPAID status |

`My bookings` lists upcoming and past reservations and any message from staff
(for example a cancellation), with unread ones highlighted.

### Choosing hours first, court second

The booking page opens on **Any court**, which flips the usual order — the
customer picks *when* and the site works out *where*:

| Step | Behaviour |
|---|---|
| Start hour | Only hours with at least one free court are listed |
| Finish hour | Only ends that some single court can cover for the whole range, so a 14:00–17:00 run never quietly becomes a gap |
| Court | Every court free across that whole range, each showing its own total; one is selected automatically, and tapping another switches to it |
| Switch to *Pick a court* | Keeps the same hours selected, so the choice of mode is never destructive |

The matching rule lives in `U.courtsFreeForRange()` ([js/util.js](js/util.js)) so
it is unit-tested, and every candidate court is re-checked against the live board
right before the summary bar renders. Availability is a client-side decision for
*display* only: `create_booking` still re-validates the window, the price and the
exclusion constraint, so a stale screen cannot double-book.

### Cancelling a booking

A customer can release their own **unpaid** booking from *My bookings* until one
hour before it starts; the hour goes back on sale immediately. The rule is
enforced in `customer_cancel_booking` as well as on screen, because the browser
clock and a stale page cannot be trusted:

| Situation | Result |
|---|---|
| Unpaid, starts in ≥ 1 hour | Cancel button; the row is deleted |
| Unpaid, starts in < 1 hour | No button, note reads *"call reception"* |
| Paid | No button — refunds are a reception decision |
| Someone else's booking | `not_your_booking` |

### When reception cancels a booking

From the board, **Delete** opens a dialog asking for a note. One action then:
frees the hours, stores the note on the customer's notification (shown in
*My bookings → Messages*) and emails it to them.

- `staff_cancel_booking(booking, note)` returns the customer's name, phone and
  **email**, plus the booking details, so the browser has everything the email
  needs. The note is trimmed and capped at 500 characters; empty means the
  standard notice.
- `.netlify/functions/cancel-email` sends it. The browser posts the RPC output
  with the staff member's Supabase token, and the function re-checks
  `public.is_staff()` server-side before touching SMTP — a customer who calls
  the endpoint directly gets `403`.
- Delivery is best effort **after** the cancellation is committed, so a mail
  failure never shows as a failed cancellation: reception sees *"Booking
  cancelled, but the email … failed — please call them"* instead.

Function environment variables (Netlify → Project configuration → Environment
variables; never in the repo): `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SMTP_HOST`,
`SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM`, `MAIL_FROM_NAME`, `SITE_URL`,
and optionally `BOOKING_ALERT_SECRET` for the new-booking mail. Both functions
share the SMTP settings. The SMTP client is hand-written
([`netlify/functions/lib/smtp.js`](netlify/functions/lib/smtp.js))
to keep the functions dependency-free — no `node_modules` to bundle.

Staff can still delete unpaid bookings without the one-hour limit, and the free
hour shows up on both sides as soon as the row is gone.

## What staff see

1. **Staff sign in** — username + password, no Register button, and a link back
   to the customer site. Accounts are issued by the academy; `reception01` signs
   in as `reception01@staff.naffatennis.academy`.
2. **Dashboard** — today at a glance: hours booked per court, unpaid count,
   money collected and active members. Below it, three live lists: **Coming up**
   (bookings and training sessions from now on), **New bookings** (every booking
   as it arrives, newest first, with *just now* / *2 h ago* stamps) and
   **Memberships ending soon**. A booking made while the page is open also pops
   up as a toast, and any list refreshes by itself.
3. **Check bookings** — one grid with every hour of all three courts for any
   date. Paid, unpaid, manual and training bookings are colour-coded, and each
   booking shows the customer's phone number (tap to call). Unpaid bookings get
   **Mark paid** and **Delete**; paid ones get **Mark unpaid**. **Delete** asks
   for a note, then frees the hours, messages the customer and emails them.
4. **Add booking manually** — date + customer name + court + from/to hour, for
   walk-ins and phone calls. Tick **Training session** to reserve the hour for a
   coached session and choose the staff member it is assigned to; the board and
   the dashboard show *Training · Coach name*. It appears instantly, tagged
   *Manual*. Staff are not limited to the customer booking window.
5. **Memberships** — pick a registered customer (their name and phone come from
   their account), choose a from/to date and add the period. The list below
   shows every membership with its dates and a badge: *Active*, *N days left*,
   *Starts …* or *Ended …*. A membership can be removed again from the same
   row; the database refuses two periods that overlap for the same customer.
6. **Settings** — the academy name, contact phone, CliQ name, address, opening
   hours, the hour the court lights come on, the day / night price of every
   court, and **New booking notifications**: a checkbox plus the email address
   that receives a message for every booking. Everything here appears on the
   customer site immediately.

Live updates: the staff board subscribes to Postgres changes and refreshes when
a customer books or cancels.

### Emailing reception on every new booking

`Settings → New booking notifications` stores `notify_on_booking` and
`notify_email` in `academy_settings`. When the switch is on, the trigger
`on_booking_created` (in [`sql/schema.sql`](sql/schema.sql)) posts the booking
to `.netlify/functions/booking-alert` with **pg_net**, so the message goes out
even when nobody has the staff portal open:

| Field in the email | Comes from |
| --- | --- |
| Customer, phone | the booking row |
| Court, date, time | the booking row plus the court name |
| Payment method / state, source | the booking row |
| Training session and coach | `is_training` + the assigned staff member |

- The destination is read from the database by the function, never from the
  request, so only the address reception saved can receive the mail.
- `pg_net` does the HTTP call asynchronously; if it is unavailable the trigger
  logs a warning and the booking still succeeds. Re-running `sql/schema.sql`
  enables the extension when your project allows it.
- Optional hardening: put a random string in `app_secrets.booking_alert_secret`
  (SQL editor) and set the same value as `BOOKING_ALERT_SECRET` in Netlify. The
  trigger sends it as `x-alert-secret` and the function then rejects any post
  without it. Both empty means the endpoint accepts anonymous posts.
- The endpoint itself is `academy_settings.alert_endpoint`, so a different
  deployment only needs an `update` (the default is the live Netlify site).

---

## How the data works

```
courts              3 rows: name, name_ar, day price and night price per hour
academy_settings    name, phone, CliQ, address, hours, lights-on hour, currency,
                    notification email + switch, alert endpoint
profiles            one per auth user: full_name, phone, role ('customer' | 'staff')
bookings            court + date + [start_hour, end_hour) + customer + payment
                    + is_training / staff_id (coached sessions)
notifications       messages for customers (cancellations)
memberships         one period per row: customer + starts_on + ends_on
court_availability  public, read-only view: which hour blocks are taken
```

**Double booking cannot happen.** `bookings_no_overlap` is a GiST exclusion
constraint on `(court_id, booking_date, int4range(start_hour, end_hour))`, so the
database itself rejects an overlapping row even when two customers press Confirm
at the same instant. The app turns that into *"That time was just booked by
someone else."*

**Memberships cannot overlap either.** `memberships_no_overlap` is a GiST
exclusion constraint on `(user_id, daterange(starts_on, ends_on, '[]'))`, so the
same customer cannot be given two memberships covering the same day. A renewal
is simply a second row that starts the day after the first ends; the first and
last day are both inside the period.

**Writes go through RPCs, not the table.** There is no INSERT/UPDATE/DELETE
policy on `bookings` or `memberships`; the only ways in are:

| RPC | Who | What it enforces |
| --- | --- | --- |
| `create_booking` | signed-in customer | hours inside opening times, not in the past, real court, own account, at most 2 hours per day, price from the court |
| `staff_board` | staff | names, payment state and training details for a date |
| `staff_create_booking` | staff | manual booking, paid at the desk, tagged `manual`; a training session must name a real staff member |
| `staff_set_payment` | staff | paid ⇄ unpaid |
| `staff_cancel_booking` | staff | **unpaid only**; writes the customer's cancellation message, then deletes the row |
| `staff_dashboard` | staff | today's totals, coming up, newest bookings, memberships ending soon |
| `staff_memberships` | staff | every membership period plus the registered customers to pick from |
| `staff_create_membership` | staff | real customer, `ends_on >= starts_on`, no overlapping period |
| `staff_delete_membership` | staff | removes a period (mistakes, refunds) |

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

**Daily limit.** `create_booking` also refuses a booking that would put the same
account above `daily_booking_limit()` hours on one day, counted across all
courts and including unpaid bookings. The profile row is locked while the total
is checked, so two simultaneous requests cannot slip past it. Customers see the
same cap while picking hours; staff manual bookings are exempt.

**Payment.** Cash and CliQ are settled at the academy, so every booking is
created `unpaid`. Staff mark it paid at the desk, and can put it back to unpaid
if a payment is reversed. There is no card processor and no card data anywhere
in the system.

---

## Account verification

Registering sends a confirmation email (Supabase Auth) and the customer confirms
the address before the account can book. The verified flag is mirrored from
`auth.users.email_confirmed_at` to `profiles.verified` by a trigger, so it is
enforced in the database, not just the screen.

**Current state: ON.** `require_verification` is `true` and
`mailer_autoconfirm` is `false`, so a new customer cannot sign in — let alone
book — until the code from the email is entered (or the link is opened).
`create_booking` refuses unverified accounts at the database level; staff toggle
the rule in *Staff → Settings*.

Live sender: Brevo SMTP relay as `Naffa Tennis Academy <naffaacademy@outlook.com>`
(freemail sender, see below), auth rate limit raised from 2 to 30 emails/hour.

The from address is configured in **two** places, and changing it means updating
both — neither is in the repository:

| Where | Key | Used by |
|---|---|---|
| Supabase → Authentication → Emails → SMTP | `smtp_admin_email` | confirmation / recovery emails |
| Netlify → environment variables | `MAIL_FROM` (+ `MAIL_FROM_NAME`) | the cancellation email function |

`SMTP_USER` stays the Brevo relay login (`…@smtp-brevo.com`); only the *sender*
address changes. After editing `MAIL_FROM`, redeploy — Netlify only applies new
environment values to a fresh deploy. Supabase picks its value up immediately.
Mail already delivered keeps the old sender; only new messages show the new one.
Swap the sender — no code change — with the same script once a domain exists.

Operations note: if a customer's email bounces or lands in spam, they are stuck
at the code screen. Staff can always book for them from *Add booking*, and the
address can be fixed in *Authentication → Users*.

**Why the default sender cannot be used.** With Supabase's built-in mailer the
project is limited to **2 messages per hour**, and — more importantly — Auth
refuses to deliver to any address that is not a member of the Supabase team
(*"Email address not authorized"*). A real customer therefore never receives the
email, and the template cannot be edited either (`entitlement_required`). Custom
SMTP fixes all three: delivery to anyone, a usable rate limit, and full control
of the email.

**Setting it up.** Create a free Brevo account (300 emails/day) → *SMTP & API →
SMTP*, verify the sender, then either use the dashboard (*Authentication →
Emails → SMTP Settings*) or run:

```
python tools/apply-email-settings.py \
  --host smtp-relay.brevo.com --user <brevo login> --password <smtp key> \
  --from-email bookings@yourdomain.com --from-name "Naffa Tennis Academy"
```

That one call sets the SMTP host/port/credentials, the From name and address,
the subject, raises the auth mailer rate limit from 2 to 30 emails/hour, and
installs [`emails/confirmation.html`](emails/confirmation.html) as the
confirmation template — a branded email showing the academy name, the address
and a `{{ .Token }}` code, with no Supabase branding anywhere. Add
`--confirm email` once mail is actually arriving to require confirmation before
booking; leave it out while the sender is still being tested. The script takes
the access token from `SUPABASE_ACCESS_TOKEN` and supports `--dry-run`.

Without an owned domain, Brevo can verify a single sender address (e.g. a Gmail
address), which works but shows "via brevo.com" in some clients and lands in
spam more often. Note that Brevo refuses any sender whose domain publishes a
DMARC policy that requires authentication — `proton.me` is `p=quarantine` and is
rejected, while `gmail.com` and `outlook.com` are `p=none` and accepted. A domain (≈$12/year, DNS on Netlify) gives proper SPF/DKIM/DMARC
and a sender like `bookings@naffatennisacademy.com`.

The default email contains a **confirmation link**, which works: clicking it
returns to the site, signs the customer in and flips `verified`. The screen also
accepts a **code** (6–8 digits) once the branded template with `{{ .Token }}` is
installed.

**Redirects.** The project's *Site URL* is the Netlify domain and the redirect
allow-list contains `https://naffatennisacademy.netlify.app/**` and
`http://localhost:8888/**`, so links return to the right place.

The phone number stays a contact field: staff see it on every booking, and it is
normalised to E.164 (`0792093186` → `+962792093186`). It is also checked offline
for plausible shape (Jordanian mobile/landline prefixes, or any other E.164
number), so obvious typos are rejected at sign-up, profile save and staff
booking — no SMS is sent. SMS/phone verification is switched off entirely (no
test numbers, phone provider disabled).

Unverified customers see a *Verify* button on **My bookings**, and the payment
screen sends them back to it.

---

## Branding

The logo is the source of the palette: navy `#0c1d37` and vivid green `#14ea0e`
(sampled from the artwork), with white for the wordmark.

| Asset | Use |
|---|---|
| `assets/logo-original.png` | the supplied 640×640 master |
| `assets/logo-mark.png` | crop of the n + ball, background flattened to the exact navy — used in both headers, the staff sign-in card and the confirmation email |
| `assets/favicon-32.png`, `assets/apple-touch-icon.png` | browser/phone icons |
| `assets/og-image.png` | link previews (`og:image`) |

The mark is served on a navy tile rather than with a transparent background: the
"n" is white, so it needs a dark plate to stay visible. `.brand-mark` is that
tile (56×40 on desktop, 46×34 on phones); keep the tile background equal to
`--green-900` or the seam shows.

All colours live in the `:root` block of [`css/app.css`](css/app.css); the
`--green-*` names now hold the navy scale and `--lime` the logo green, so
anything added later inherits the brand automatically. The hero illustration in
[`js/customer.js`](js/customer.js) and the email template use the same values
literally.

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
js/staff.js         sign in, dashboard, day board, memberships, manual booking
sql/schema.sql      tables, RLS, RPCs, exclusion constraints (run once)
sql/staff-account.sql  how to issue an employee account
sql/demo-data.sql   optional sample bookings
netlify.toml        publish root, /staff rewrites, headers, functions dir
netlify/functions/  cancel-email.js (staff-gated), booking-alert.js (new-booking
                    mail) + lib/smtp.js
assets/             logo master, mark crop, favicons, og image
emails/             branded confirmation email (Supabase Auth template)
tools/serve.py      local server with the same rewrites
tools/apply-email-settings.py  SMTP + email template setup via the Supabase API
tests/checks.js     node checks for dates, money, memberships and dictionary parity
```

## Troubleshooting

| Symptom | Cause |
| --- | --- |
| "The booking service is not configured yet" | `js/config.js` still has an empty `supabaseAnonKey` |
| Staff sign-in says *Staff accounts only* | the account exists but `profiles.role` is still `customer` — run the update in `sql/staff-account.sql` |
| Deleting a booking fails with *Paid bookings cannot be deleted* | mark it unpaid first, or leave it as a record |
| New customer cannot sign in right after registering | email confirmation is ON — turn it off (step 3) |
| No email arrives for a new booking | the switch is off in *Settings*, the SMTP variables are missing, `pg_net` is not enabled in the database, or `academy_settings.alert_endpoint` still points at another site |
| *This customer already has a membership covering part of that period* | remove or shorten the existing period first; two memberships for one customer may not overlap |
| Arabic layout flips but some icons point the wrong way | the arrow in *back* links flips via `[dir="rtl"]`; add new directional icons there |
