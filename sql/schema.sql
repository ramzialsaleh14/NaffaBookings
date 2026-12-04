-- ===========================================================================
-- Naffa Tennis Academy — database schema
--
-- Run once in Supabase:  SQL Editor → New query → paste this whole file → Run.
-- Safe to run more than once: every object is created only if missing, and
-- every policy/function is replaced.
--
-- What lives here
--   academy_settings     opening hours + currency (one row)
--   courts               the three courts and their hourly price
--   profiles             one row per account: name, phone, role
--   bookings             reservations; one row per booking
--   notifications        messages shown to customers (e.g. cancellation)
--   court_availability   public read-only view: which hours are taken
--
-- Double booking is blocked by the database itself: the exclusion constraint
-- `bookings_no_overlap` makes two overlapping rows for the same court and day
-- physically impossible, even if two customers press Confirm at the same time.
-- `create_booking` also caps a customer at daily_booking_limit() hours per day.
-- ===========================================================================

create schema if not exists extensions;
create extension if not exists btree_gist with schema extensions;
set search_path = public, extensions;

-- ---------------------------------------------------------------------------
-- Reference data
-- ---------------------------------------------------------------------------

create table if not exists public.academy_settings (
  id              int primary key default 1 check (id = 1),
  academy_name    text not null default 'Naffa Tennis Academy',
  currency        text not null default 'JOD',
  phone           text not null default '+962 79 000 0000',
  cliq_alias      text not null default 'naffatennis',
  address         text not null default 'Al-Hussein Sports City, Amman, Jordan',
  latitude        double precision not null default 31.98104038178138,
  longitude       double precision not null default 35.906361953987705,
  open_hour       int  not null default 8  check (open_hour between 0 and 23),
  close_hour      int  not null default 22 check (close_hour between 1 and 24),
  night_from_hour int  not null default 18 check (night_from_hour between 0 and 24),
  require_verification boolean not null default false,
  notify_on_booking boolean not null default false,
  notify_email      text    not null default '',
  alert_endpoint    text    not null default 'https://naffatennisacademy.netlify.app/.netlify/functions/booking-alert',
  updated_at      timestamptz not null default now(),
  constraint academy_settings_hours check (close_hour > open_hour)
);

-- For projects created before these columns existed.
alter table public.academy_settings add column if not exists academy_name    text not null default 'Naffa Tennis Academy';
alter table public.academy_settings add column if not exists phone           text not null default '+962 79 000 0000';
alter table public.academy_settings add column if not exists cliq_alias      text not null default 'naffatennis';
alter table public.academy_settings add column if not exists address         text not null default 'Al-Hussein Sports City, Amman, Jordan';
alter table public.academy_settings add column if not exists latitude        double precision not null default 31.98104038178138;
alter table public.academy_settings add column if not exists longitude       double precision not null default 35.906361953987705;
alter table public.academy_settings add column if not exists night_from_hour int not null default 18;
alter table public.academy_settings add column if not exists notify_on_booking boolean not null default false;
alter table public.academy_settings add column if not exists notify_email      text    not null default '';
alter table public.academy_settings add column if not exists alert_endpoint    text    not null default 'https://naffatennisacademy.netlify.app/.netlify/functions/booking-alert';

-- Earlier the switch was only about phone (SMS) verification.
do $$
begin
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'academy_settings' and column_name = 'require_phone_verification')
     and not exists (select 1 from information_schema.columns
                     where table_schema = 'public' and table_name = 'academy_settings' and column_name = 'require_verification') then
    alter table public.academy_settings rename column require_phone_verification to require_verification;
  end if;
end
$$;

alter table public.academy_settings add column if not exists require_verification boolean not null default false;

insert into public.academy_settings (id) values (1) on conflict (id) do nothing;

create table if not exists public.courts (
  id                   uuid primary key default gen_random_uuid(),
  name                 text not null unique,
  name_ar              text,
  sort_order           int  not null default 0,
  price_per_hour       numeric(10,2) not null default 15 check (price_per_hour >= 0),
  night_price_per_hour numeric(10,2) not null default 20 check (night_price_per_hour >= 0),
  is_active            boolean not null default true
);

alter table public.courts add column if not exists name_ar text;
alter table public.courts add column if not exists night_price_per_hour numeric(10,2) not null default 20;

insert into public.courts (name, name_ar, sort_order, price_per_hour, night_price_per_hour) values
  ('Court 1', 'الملعب 1', 1, 15, 20),
  ('Court 2', 'الملعب 2', 2, 15, 20),
  ('Court 3', 'الملعب 3', 3, 15, 20)
on conflict (name) do update
  set name_ar = coalesce(public.courts.name_ar, excluded.name_ar);

-- ---------------------------------------------------------------------------
-- Accounts
-- ---------------------------------------------------------------------------

create table if not exists public.profiles (
  id         uuid primary key references auth.users (id) on delete cascade,
  full_name  text not null default '',
  phone      text not null default '',
  verified   boolean not null default false,
  role       text not null default 'customer' check (role in ('customer', 'staff')),
  username   text unique,
  created_at timestamptz not null default now()
);

-- Older projects called this column phone_verified (when confirmation was SMS).
do $$
begin
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'profiles' and column_name = 'phone_verified')
     and not exists (select 1 from information_schema.columns
                     where table_schema = 'public' and table_name = 'profiles' and column_name = 'verified') then
    alter table public.profiles rename column phone_verified to verified;
  end if;
end
$$;

alter table public.profiles add column if not exists verified boolean not null default false;

-- Every new auth account gets a profile. Staff are promoted afterwards with
-- sql/staff-account.sql (never from the browser).
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, full_name, phone, verified)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'full_name', ''),
    coalesce(new.raw_user_meta_data ->> 'phone', ''),
    (new.email_confirmed_at is not null or new.phone_confirmed_at is not null)
  )
  on conflict (id) do nothing;
  return new;
end
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Confirmation happens in Supabase Auth (email code). When Auth records it,
-- mirror the phone and the verified flag onto the profile so the app and the
-- booking rules can read them without touching the auth schema.
create or replace function public.handle_user_updated()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.profiles p
     set phone = coalesce(nullif(new.phone, ''), p.phone),
         verified = (new.email_confirmed_at is not null or new.phone_confirmed_at is not null)
   where p.id = new.id;
  return new;
end
$$;

drop trigger if exists on_auth_user_updated on auth.users;
create trigger on_auth_user_updated
  after update of phone, email_confirmed_at, phone_confirmed_at on auth.users
  for each row execute function public.handle_user_updated();

-- ---------------------------------------------------------------------------
-- Bookings
-- ---------------------------------------------------------------------------

create sequence if not exists public.booking_reference_seq start 1001;

create table if not exists public.bookings (
  id             uuid primary key default gen_random_uuid(),
  reference      text not null unique
                   default ('NTA-' || lpad(nextval('public.booking_reference_seq')::text, 4, '0')),
  court_id       uuid not null references public.courts (id),
  booking_date   date not null,
  start_hour     int  not null check (start_hour between 0 and 23),
  end_hour       int  not null check (end_hour between 1 and 24),
  user_id        uuid references auth.users (id) on delete set null,
  customer_name  text not null check (length(btrim(customer_name)) > 1),
  customer_phone text not null default '',
  payment_method text not null default 'cash' check (payment_method in ('cash', 'cliq')),
  payment_status text not null default 'unpaid' check (payment_status in ('paid', 'unpaid')),
  source         text not null default 'online' check (source in ('online', 'manual')),
  total          numeric(10,2) not null default 0,
  is_training    boolean not null default false,
  staff_id       uuid references auth.users (id) on delete set null,
  created_at     timestamptz not null default now(),
  created_by     uuid references auth.users (id) on delete set null,
  paid_at        timestamptz,
  constraint bookings_hours check (end_hour > start_hour)
);

-- Older projects have no training sessions; add the columns if missing.
alter table public.bookings add column if not exists is_training boolean not null default false;
alter table public.bookings add column if not exists staff_id uuid references auth.users (id) on delete set null;

-- The no-double-booking rule. Two rows for the same court on the same date
-- whose [start, end) ranges overlap simply cannot both exist.
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'bookings_no_overlap'
      and conrelid = 'public.bookings'::regclass
  ) then
    alter table public.bookings
      add constraint bookings_no_overlap
      exclude using gist (
        court_id with =,
        booking_date with =,
        int4range(start_hour, end_hour) with &&
      );
  end if;
end
$$;

create index if not exists bookings_date_idx on public.bookings (booking_date);
create index if not exists bookings_user_idx on public.bookings (user_id);
create index if not exists bookings_created_idx on public.bookings (created_at desc);

-- ---------------------------------------------------------------------------
-- Customer notifications (cancellations, etc.)
-- ---------------------------------------------------------------------------

create table if not exists public.notifications (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users (id) on delete cascade,
  kind        text not null,
  payload     jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now(),
  read_at     timestamptz
);

create index if not exists notifications_user_idx on public.notifications (user_id, created_at desc);

-- ---------------------------------------------------------------------------
-- Memberships
--
-- Reception subscribes a registered customer for a period of time. A member
-- may have separate, non-overlapping periods (renewals); the exclusion
-- constraint below keeps two periods for the same account from overlapping.
-- ---------------------------------------------------------------------------

create table if not exists public.memberships (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users (id) on delete cascade,
  starts_on  date not null,
  ends_on    date not null,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null,
  constraint memberships_dates check (ends_on >= starts_on)
);

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'memberships_no_overlap'
      and conrelid = 'public.memberships'::regclass
  ) then
    alter table public.memberships
      add constraint memberships_no_overlap
      exclude using gist (
        user_id with =,
        daterange(starts_on, ends_on, '[]') with &&
      );
  end if;
end
$$;

create index if not exists memberships_user_idx on public.memberships (user_id);
create index if not exists memberships_ends_idx on public.memberships (ends_on);

-- A membership counts as "ending soon" this many days before its last day.
create or replace function public.membership_soon_days()
returns int
language sql
immutable
as $$ select 7 $$;

-- ---------------------------------------------------------------------------
-- Private settings
--
-- Deliberately not readable through the API: no grants to anon/authenticated
-- and RLS is on with no policies. The new-booking trigger reads the shared
-- secret here and sends it as `x-alert-secret`; when the same value is set as
-- BOOKING_ALERT_SECRET in Netlify, forged posts to the function are rejected.
-- An empty value means "do not check".
-- ---------------------------------------------------------------------------

create table if not exists public.app_secrets (
  id int primary key default 1 check (id = 1),
  booking_alert_secret text not null default ''
);

insert into public.app_secrets (id) values (1) on conflict (id) do nothing;

alter table public.app_secrets enable row level security;
revoke all on public.app_secrets from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

create or replace function public.is_staff()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.role = 'staff'
  );
$$;

comment on function public.is_staff() is 'True when the signed-in account is an employee account';

-- ---------------------------------------------------------------------------
-- Public availability view
--
-- Visitors may look at courts and free hours before signing in, but they must
-- never see who booked what. The view exposes only the occupied hour blocks.
-- It is owned by postgres, so it reads the table without RLS; only these four
-- columns are reachable through it.
-- ---------------------------------------------------------------------------

create or replace view public.court_availability as
  select court_id, booking_date, start_hour, end_hour
  from public.bookings;

comment on view public.court_availability is 'Occupied hour blocks — no customer data';

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------

alter table public.academy_settings enable row level security;
alter table public.courts           enable row level security;
alter table public.profiles         enable row level security;
alter table public.bookings         enable row level security;
alter table public.notifications    enable row level security;
alter table public.memberships      enable row level security;

-- Settings: everyone may read, staff may edit.
drop policy if exists "settings: read"  on public.academy_settings;
drop policy if exists "settings: staff write" on public.academy_settings;

create policy "settings: read" on public.academy_settings
  for select to anon, authenticated using (true);

create policy "settings: staff write" on public.academy_settings
  for update to authenticated using (public.is_staff()) with check (public.is_staff());

-- Courts: everyone may read, staff may edit.
drop policy if exists "courts: read" on public.courts;
drop policy if exists "courts: staff write" on public.courts;

create policy "courts: read" on public.courts
  for select to anon, authenticated using (true);

create policy "courts: staff write" on public.courts
  for update to authenticated using (public.is_staff()) with check (public.is_staff());

-- Profiles: your own row only. Staff names come from the booking rows, so no
-- employee needs to read anyone else's account.
drop policy if exists "profiles: read own or staff" on public.profiles;
drop policy if exists "profiles: read own" on public.profiles;
drop policy if exists "profiles: update own" on public.profiles;

create policy "profiles: read own" on public.profiles
  for select to authenticated
  using (id = auth.uid());

create policy "profiles: update own" on public.profiles
  for update to authenticated
  using (id = auth.uid())
  with check (id = auth.uid());

-- `role` and `username` are not writable from the browser; only these columns
-- are. Promotion to staff happens through sql/staff-account.sql.
revoke update on public.profiles from authenticated;
grant  update (full_name, phone) on public.profiles to authenticated;

-- Bookings: customers see their own, staff see everything. Nobody writes
-- directly — every change goes through the RPCs below, which validate hours,
-- prices and payment rules on the server.
drop policy if exists "bookings: read own or staff" on public.bookings;

create policy "bookings: read own or staff" on public.bookings
  for select to authenticated
  using (user_id = auth.uid() or public.is_staff());

-- Notifications: your own only. Marking one as read is allowed.
drop policy if exists "notifications: read own" on public.notifications;
drop policy if exists "notifications: update own" on public.notifications;

create policy "notifications: read own" on public.notifications
  for select to authenticated using (user_id = auth.uid());

create policy "notifications: update own" on public.notifications
  for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

revoke update on public.notifications from authenticated;
grant  update (read_at) on public.notifications to authenticated;

-- Memberships: staff only, and only through the RPCs below. Customers do not
-- need to see their own row (reception explains the period at the desk).
drop policy if exists "memberships: staff read" on public.memberships;

create policy "memberships: staff read" on public.memberships
  for select to authenticated using (public.is_staff());

-- A customer may hold at most this many booked hours on one day. Staff are
-- exempt; the customer booking rules are enforced in create_booking().
create or replace function public.daily_booking_limit()
returns int
language sql
immutable
as $$ select 2 $$;

-- ---------------------------------------------------------------------------
-- RPC: the public day board (courts + occupied hours, no names)
-- ---------------------------------------------------------------------------

create or replace function public.day_board(p_date date)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  result jsonb;
begin
  select jsonb_build_object(
    'date', p_date,
    'settings', (
      select jsonb_build_object(
        'academy_name', academy_name,
        'currency', currency,
        'phone', phone,
        'cliq_alias', cliq_alias,
        'address', address,
        'latitude', latitude,
        'longitude', longitude,
        'open_hour', open_hour,
        'close_hour', close_hour,
        'night_from_hour', night_from_hour,
        'require_verification', require_verification,
        'daily_limit_hours', public.daily_booking_limit()
      )
      from public.academy_settings where id = 1
    ),
    'courts', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', c.id,
          'name', c.name,
          'name_ar', c.name_ar,
          'price_per_hour', c.price_per_hour,
          'night_price_per_hour', c.night_price_per_hour,
          'sort_order', c.sort_order
        ) order by c.sort_order, c.name
      )
      from public.courts c where c.is_active
    ), '[]'::jsonb),
    'booked', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'court_id', b.court_id,
          'start_hour', b.start_hour,
          'end_hour', b.end_hour
        ) order by b.start_hour
      )
      from public.bookings b where b.booking_date = p_date
    ), '[]'::jsonb),
    'my_booked', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'start_hour', b.start_hour,
          'end_hour', b.end_hour
        ) order by b.start_hour
      )
      from public.bookings b
      where b.booking_date = p_date and b.user_id = auth.uid()
    ), '[]'::jsonb)
  ) into result;

  return result;
end
$$;

-- ---------------------------------------------------------------------------
-- Price of a slot: hours before the court lights come on use the day price,
-- hours from `night_from_hour` onward use the night price.
-- ---------------------------------------------------------------------------

create or replace function public.court_total(p_court uuid, p_start int, p_end int)
returns numeric
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(sum(
           case when h < s.night_from_hour
                then c.price_per_hour
                else c.night_price_per_hour
           end
         ), 0)::numeric(10,2)
  from public.courts c
  cross join public.academy_settings s
  cross join generate_series(p_start, p_end - 1) as h
  where c.id = p_court
    and s.id = 1;
$$;

-- How far ahead customers may book (staff can enter any date).
create or replace function public.booking_window_days()
returns int
language sql
immutable
as $$ select 2 $$;

-- ---------------------------------------------------------------------------
-- RPC: create a booking as a signed-in customer
-- ---------------------------------------------------------------------------

create or replace function public.create_booking(
  p_court_id uuid,
  p_date     date,
  p_start    int,
  p_end      int,
  p_method   text,
  p_name     text,
  p_phone    text
)
returns public.bookings
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_settings public.academy_settings;
  v_court    public.courts;
  v_total    numeric(10,2);
  v_phone    text;
  v_day_hours int;
  v_row      public.bookings;
begin
  if auth.uid() is null then
    raise exception 'not_signed_in' using errcode = '42501';
  end if;

  select * into v_settings from public.academy_settings where id = 1;
  select * into v_court    from public.courts where id = p_court_id and is_active;

  if v_court.id is null then
    raise exception 'court_not_found' using errcode = '22023';
  end if;

  if p_start is null or p_end is null
     or p_start < v_settings.open_hour or p_end > v_settings.close_hour
     or p_end <= p_start then
    raise exception 'invalid_hours' using errcode = '22023';
  end if;

  if p_date is null or p_date < (now() at time zone 'Asia/Amman')::date then
    raise exception 'invalid_date' using errcode = '22023';
  end if;

  if p_date > (now() at time zone 'Asia/Amman')::date + public.booking_window_days() then
    raise exception 'too_far_ahead' using errcode = '22023';
  end if;

  -- A slot today that has already started cannot be booked.
  if p_date = (now() at time zone 'Asia/Amman')::date
     and p_start <= extract(hour from (now() at time zone 'Asia/Amman'))::int then
    raise exception 'slot_in_past' using errcode = '22023';
  end if;

  /* A customer may hold at most daily_booking_limit() hours per day, across
     all courts. Locking the profile row makes two simultaneous requests from
     the same account take turns, so they cannot both pass this check. */
  perform 1 from public.profiles p where p.id = auth.uid() for update;

  select coalesce(sum(b.end_hour - b.start_hour), 0)
    into v_day_hours
    from public.bookings b
   where b.user_id = auth.uid() and b.booking_date = p_date;

  if v_day_hours + (p_end - p_start) > public.daily_booking_limit() then
    raise exception 'daily_limit' using errcode = '22023';
  end if;

  if p_method not in ('cash', 'cliq') then
    raise exception 'invalid_payment_method' using errcode = '22023';
  end if;

  if length(btrim(coalesce(p_name, ''))) < 2 then
    raise exception 'invalid_name' using errcode = '22023';
  end if;

  if coalesce(v_settings.require_verification, false) then
    if not exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.verified
    ) then
      raise exception 'not_verified' using errcode = '22023';
    end if;
  end if;

  v_total := public.court_total(p_court_id, p_start, p_end);

  /* The phone from the form wins; otherwise fall back to the account's. */
  select coalesce(nullif(btrim(p_phone), ''), nullif(p.phone, ''), '')
    into v_phone
    from public.profiles p
   where p.id = auth.uid();
  v_phone := coalesce(v_phone, '');

  insert into public.bookings (
    court_id, booking_date, start_hour, end_hour,
    user_id, customer_name, customer_phone,
    payment_method, payment_status, source, total
  )
  values (
    p_court_id, p_date, p_start, p_end,
    auth.uid(), btrim(p_name), v_phone,
    p_method, 'unpaid', 'online', v_total
  )
  returning * into v_row;

  return v_row;
exception
  when exclusion_violation then
    raise exception 'slot_taken' using errcode = '23P01';
end
$$;

-- ---------------------------------------------------------------------------
-- RPC: staff board for one date (names, payment state, references)
-- ---------------------------------------------------------------------------

create or replace function public.staff_board(p_date date)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  result jsonb;
begin
  if not public.is_staff() then
    raise exception 'not_staff' using errcode = '42501';
  end if;

  select jsonb_build_object(
    'date', p_date,
    'settings', (
      select jsonb_build_object(
        'academy_name', academy_name,
        'currency', currency,
        'phone', phone,
        'cliq_alias', cliq_alias,
        'address', address,
        'latitude', latitude,
        'longitude', longitude,
        'open_hour', open_hour,
        'close_hour', close_hour,
        'night_from_hour', night_from_hour,
        'require_verification', require_verification,
        'notify_on_booking', notify_on_booking,
        'notify_email', notify_email
      )
      from public.academy_settings where id = 1
    ),
    'courts', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', c.id,
          'name', c.name,
          'name_ar', c.name_ar,
          'price_per_hour', c.price_per_hour,
          'night_price_per_hour', c.night_price_per_hour,
          'sort_order', c.sort_order
        ) order by c.sort_order, c.name
      )
      from public.courts c where c.is_active
    ), '[]'::jsonb),
    'staff', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', p.id,
          'name', coalesce(nullif(btrim(p.full_name), ''), p.username, '')
        ) order by p.full_name, p.username
      )
      from public.profiles p where p.role = 'staff'
    ), '[]'::jsonb),
    'bookings', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', b.id,
          'reference', b.reference,
          'court_id', b.court_id,
          'start_hour', b.start_hour,
          'end_hour', b.end_hour,
          'customer_name', b.customer_name,
          'customer_phone', b.customer_phone,
          'payment_method', b.payment_method,
          'payment_status', b.payment_status,
          'source', b.source,
          'total', b.total,
          'is_training', b.is_training,
          'staff_id', b.staff_id,
          'staff_name', coalesce(nullif(btrim(p.full_name), ''), p.username, ''),
          'created_at', b.created_at
        ) order by b.start_hour
      )
      from public.bookings b
      left join public.profiles p on p.id = b.staff_id
      where b.booking_date = p_date
    ), '[]'::jsonb)
  ) into result;

  return result;
end
$$;

-- ---------------------------------------------------------------------------
-- RPC: staff add a booking at the desk
-- ---------------------------------------------------------------------------

-- Replaced by a version that also records training sessions and the staff
-- member they are assigned to; drop the old six-argument signature.
drop function if exists public.staff_create_booking(date, text, uuid, int, int, text);

create or replace function public.staff_create_booking(
  p_date      date,
  p_name      text,
  p_court     uuid,
  p_start     int,
  p_end       int,
  p_phone     text default '',
  p_training  boolean default false,
  p_staff     uuid default null
)
returns public.bookings
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_settings public.academy_settings;
  v_court    public.courts;
  v_row      public.bookings;
  v_train    boolean := coalesce(p_training, false);
  v_staff    uuid := p_staff;
begin
  if not public.is_staff() then
    raise exception 'not_staff' using errcode = '42501';
  end if;

  select * into v_settings from public.academy_settings where id = 1;
  select * into v_court    from public.courts where id = p_court and is_active;

  if v_court.id is null then
    raise exception 'court_not_found' using errcode = '22023';
  end if;

  if p_start is null or p_end is null
     or p_start < v_settings.open_hour or p_end > v_settings.close_hour
     or p_end <= p_start then
    raise exception 'invalid_hours' using errcode = '22023';
  end if;

  if length(btrim(coalesce(p_name, ''))) < 2 then
    raise exception 'invalid_name' using errcode = '22023';
  end if;

  if v_train then
    if v_staff is null or not exists (
      select 1 from public.profiles p where p.id = v_staff and p.role = 'staff'
    ) then
      raise exception 'invalid_staff' using errcode = '22023';
    end if;
  else
    v_staff := null;
  end if;

  insert into public.bookings (
    court_id, booking_date, start_hour, end_hour,
    user_id, customer_name, customer_phone,
    payment_method, payment_status, source, total,
    is_training, staff_id, created_by, paid_at
  )
  values (
    p_court, p_date, p_start, p_end,
    null, btrim(p_name), coalesce(btrim(p_phone), ''),
    'cash', 'paid', 'manual', public.court_total(p_court, p_start, p_end),
    v_train, v_staff, auth.uid(), now()
  )
  returning * into v_row;

  return v_row;
exception
  when exclusion_violation then
    raise exception 'slot_taken' using errcode = '23P01';
end
$$;

-- ---------------------------------------------------------------------------
-- RPC: staff mark a booking paid / unpaid
-- ---------------------------------------------------------------------------

create or replace function public.staff_set_payment(p_booking uuid, p_status text)
returns public.bookings
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_row public.bookings;
begin
  if not public.is_staff() then
    raise exception 'not_staff' using errcode = '42501';
  end if;
  if p_status not in ('paid', 'unpaid') then
    raise exception 'invalid_status' using errcode = '22023';
  end if;

  update public.bookings
     set payment_status = p_status,
         paid_at = case when p_status = 'paid' then now() else null end
   where id = p_booking
  returning * into v_row;

  if v_row.id is null then
    raise exception 'booking_not_found' using errcode = 'P0002';
  end if;

  return v_row;
end
$$;

-- ---------------------------------------------------------------------------
-- RPC: staff delete an unpaid booking and notify the customer
-- ---------------------------------------------------------------------------

-- Replaced by staff_cancel_booking(booking, note); dropping the old one-argument
-- signature keeps `select staff_delete_booking(id)` from becoming ambiguous.
drop function if exists public.staff_delete_booking(uuid);

create or replace function public.staff_cancel_booking(p_booking uuid, p_note text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_row public.bookings;
  v_court_name text;
  v_email text;
  v_note text;
begin
  if not public.is_staff() then
    raise exception 'not_staff' using errcode = '42501';
  end if;

  select * into v_row from public.bookings where id = p_booking;
  if v_row.id is null then
    raise exception 'booking_not_found' using errcode = 'P0002';
  end if;
  if v_row.payment_status = 'paid' then
    raise exception 'booking_paid' using errcode = '42501';
  end if;

  v_note := nullif(btrim(coalesce(p_note, '')), '');
  if v_note is not null and length(v_note) > 500 then
    v_note := left(v_note, 500);
  end if;

  select name into v_court_name from public.courts where id = v_row.court_id;
  select email into v_email from auth.users where id = v_row.user_id;

  if v_row.user_id is not null then
    insert into public.notifications (user_id, kind, payload)
    values (
      v_row.user_id,
      'booking_cancelled',
      jsonb_build_object(
        'reference', v_row.reference,
        'court_name', coalesce(v_court_name, ''),
        'booking_date', v_row.booking_date,
        'start_hour', v_row.start_hour,
        'end_hour', v_row.end_hour,
        'note', coalesce(v_note, '')
      )
    );
  end if;

  delete from public.bookings where id = p_booking;

  return jsonb_build_object(
    'ok', true,
    'reference', v_row.reference,
    'court_name', coalesce(v_court_name, ''),
    'booking_date', v_row.booking_date,
    'start_hour', v_row.start_hour,
    'end_hour', v_row.end_hour,
    'total', v_row.total,
    'payment_method', v_row.payment_method,
    'customer_name', coalesce(v_row.customer_name, ''),
    'customer_phone', coalesce(v_row.customer_phone, ''),
    'customer_email', coalesce(v_email, ''),
    'note', coalesce(v_note, '')
  );
end
$$;

-- ---------------------------------------------------------------------------
-- RPC: the staff dashboard — new bookings, what is coming up, memberships
-- that are about to end. All dates are Jordan wall-clock dates.
-- ---------------------------------------------------------------------------

create or replace function public.staff_dashboard()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_today date := (now() at time zone 'Asia/Amman')::date;
  v_hour  int  := extract(hour from (now() at time zone 'Asia/Amman'))::int;
  result  jsonb;
begin
  if not public.is_staff() then
    raise exception 'not_staff' using errcode = '42501';
  end if;

  select jsonb_build_object(
    'date', v_today,
    'hour', v_hour,
    'settings', (
      select jsonb_build_object(
        'academy_name', academy_name,
        'currency', currency,
        'phone', phone,
        'cliq_alias', cliq_alias,
        'address', address,
        'open_hour', open_hour,
        'close_hour', close_hour,
        'night_from_hour', night_from_hour,
        'require_verification', require_verification,
        'notify_on_booking', notify_on_booking,
        'notify_email', notify_email
      )
      from public.academy_settings where id = 1
    ),
    'courts', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', c.id,
          'name', c.name,
          'name_ar', c.name_ar,
          'price_per_hour', c.price_per_hour,
          'night_price_per_hour', c.night_price_per_hour,
          'sort_order', c.sort_order
        ) order by c.sort_order, c.name
      )
      from public.courts c where c.is_active
    ), '[]'::jsonb),
    'staff', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', p.id,
          'name', coalesce(nullif(btrim(p.full_name), ''), p.username, '')
        ) order by p.full_name, p.username
      )
      from public.profiles p where p.role = 'staff'
    ), '[]'::jsonb),
    'today', coalesce((
      select jsonb_agg(item order by start_hour)
      from (
        select jsonb_build_object(
                 'id', b.id,
                 'reference', b.reference,
                 'court_id', b.court_id,
                 'court_name', c.name,
                 'start_hour', b.start_hour,
                 'end_hour', b.end_hour,
                 'customer_name', b.customer_name,
                 'customer_phone', b.customer_phone,
                 'payment_status', b.payment_status,
                 'payment_method', b.payment_method,
                 'source', b.source,
                 'total', b.total,
                 'is_training', b.is_training,
                 'staff_name', coalesce(nullif(btrim(p.full_name), ''), p.username, ''),
                 'created_at', b.created_at
               ) as item,
               b.start_hour
          from public.bookings b
          join public.courts c on c.id = b.court_id
          left join public.profiles p on p.id = b.staff_id
         where b.booking_date = v_today
      ) s
    ), '[]'::jsonb),
    'recent', coalesce((
      select jsonb_agg(item order by created_at desc)
      from (
        select jsonb_build_object(
                 'id', b.id,
                 'reference', b.reference,
                 'booking_date', b.booking_date,
                 'court_id', b.court_id,
                 'court_name', c.name,
                 'start_hour', b.start_hour,
                 'end_hour', b.end_hour,
                 'customer_name', b.customer_name,
                 'payment_status', b.payment_status,
                 'payment_method', b.payment_method,
                 'source', b.source,
                 'is_training', b.is_training,
                 'staff_name', coalesce(nullif(btrim(p.full_name), ''), p.username, ''),
                 'created_at', b.created_at
               ) as item,
               b.created_at
          from public.bookings b
          join public.courts c on c.id = b.court_id
          left join public.profiles p on p.id = b.staff_id
         order by b.created_at desc
         limit 20
      ) s
    ), '[]'::jsonb),
    'upcoming', coalesce((
      select jsonb_agg(item order by booking_date, start_hour)
      from (
        select jsonb_build_object(
                 'id', b.id,
                 'reference', b.reference,
                 'booking_date', b.booking_date,
                 'court_id', b.court_id,
                 'court_name', c.name,
                 'start_hour', b.start_hour,
                 'end_hour', b.end_hour,
                 'customer_name', b.customer_name,
                 'customer_phone', b.customer_phone,
                 'payment_status', b.payment_status,
                 'source', b.source,
                 'is_training', b.is_training,
                 'staff_name', coalesce(nullif(btrim(p.full_name), ''), p.username, '')
               ) as item,
               b.booking_date,
               b.start_hour
          from public.bookings b
          join public.courts c on c.id = b.court_id
          left join public.profiles p on p.id = b.staff_id
         where (b.booking_date > v_today
                or (b.booking_date = v_today and b.end_hour > v_hour))
           and b.booking_date <= v_today + public.booking_window_days()
         order by b.booking_date, b.start_hour
         limit 12
      ) s
    ), '[]'::jsonb),
    'expiring', coalesce((
      select jsonb_agg(item order by ends_on)
      from (
        select jsonb_build_object(
                 'id', m.id,
                 'user_id', m.user_id,
                 'full_name', coalesce(nullif(btrim(p.full_name), ''), u.email, ''),
                 'phone', p.phone,
                 'starts_on', m.starts_on,
                 'ends_on', m.ends_on,
                 'days_left', m.ends_on - v_today
               ) as item,
               m.ends_on
          from public.memberships m
          join public.profiles p on p.id = m.user_id
          left join auth.users u on u.id = m.user_id
         where m.ends_on >= v_today
           and m.ends_on <= v_today + public.membership_soon_days()
      ) s
    ), '[]'::jsonb),
    'counts', jsonb_build_object(
      'members_active', (
        select count(*) from public.memberships m
        where v_today between m.starts_on and m.ends_on
      ),
      'members_total', (select count(*) from public.memberships),
      'bookings_today', (
        select count(*) from public.bookings b where b.booking_date = v_today
      ),
      'soon_days', public.membership_soon_days()
    )
  ) into result;

  return result;
end
$$;

-- ---------------------------------------------------------------------------
-- RPC: memberships — every period, plus the registered customers to pick from
-- ---------------------------------------------------------------------------

create or replace function public.staff_memberships()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  result jsonb;
begin
  if not public.is_staff() then
    raise exception 'not_staff' using errcode = '42501';
  end if;

  select jsonb_build_object(
    'members', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', m.id,
          'user_id', m.user_id,
          'full_name', coalesce(nullif(btrim(p.full_name), ''), u.email, ''),
          'phone', p.phone,
          'email', coalesce(u.email, ''),
          'starts_on', m.starts_on,
          'ends_on', m.ends_on,
          'created_at', m.created_at
        ) order by m.ends_on desc, p.full_name
      )
      from public.memberships m
      join public.profiles p on p.id = m.user_id
      left join auth.users u on u.id = m.user_id
    ), '[]'::jsonb),
    'customers', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', p.id,
          'full_name', coalesce(nullif(btrim(p.full_name), ''), u.email, ''),
          'phone', p.phone,
          'email', coalesce(u.email, '')
        ) order by p.full_name, u.email
      )
      from public.profiles p
      left join auth.users u on u.id = p.id
      where p.role = 'customer'
    ), '[]'::jsonb),
    'soon_days', public.membership_soon_days()
  ) into result;

  return result;
end
$$;

-- ---------------------------------------------------------------------------
-- RPC: subscribe a registered customer for a period
-- ---------------------------------------------------------------------------

create or replace function public.staff_create_membership(
  p_user  uuid,
  p_start date,
  p_end   date
)
returns public.memberships
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_row public.memberships;
begin
  if not public.is_staff() then
    raise exception 'not_staff' using errcode = '42501';
  end if;

  if p_user is null or not exists (
    select 1 from public.profiles p where p.id = p_user
  ) then
    raise exception 'invalid_user' using errcode = '22023';
  end if;

  if p_start is null or p_end is null or p_end < p_start then
    raise exception 'invalid_membership' using errcode = '22023';
  end if;

  insert into public.memberships (user_id, starts_on, ends_on, created_by)
  values (p_user, p_start, p_end, auth.uid())
  returning * into v_row;

  return v_row;
exception
  when exclusion_violation then
    raise exception 'membership_overlap' using errcode = '23P01';
end
$$;

-- ---------------------------------------------------------------------------
-- RPC: remove a membership period (mistakes, refunds)
-- ---------------------------------------------------------------------------

create or replace function public.staff_delete_membership(p_membership uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
begin
  if not public.is_staff() then
    raise exception 'not_staff' using errcode = '42501';
  end if;

  delete from public.memberships where id = p_membership;
  if not found then
    raise exception 'membership_not_found' using errcode = 'P0002';
  end if;

  return jsonb_build_object('ok', true);
end
$$;

-- ---------------------------------------------------------------------------
-- RPC: a customer cancels their own unpaid booking, up to one hour before it
-- starts. Paid bookings stay put: the money changed hands, so reception deals
-- with refunds by hand.
-- ---------------------------------------------------------------------------

create or replace function public.customer_cancel_booking(p_booking uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_row public.bookings;
  v_start timestamp;
begin
  if auth.uid() is null then
    raise exception 'not_signed_in' using errcode = '42501';
  end if;

  select * into v_row from public.bookings where id = p_booking;
  if v_row.id is null then
    raise exception 'booking_not_found' using errcode = 'P0002';
  end if;
  if v_row.user_id is distinct from auth.uid() then
    raise exception 'not_your_booking' using errcode = '42501';
  end if;
  if v_row.payment_status <> 'unpaid' then
    raise exception 'booking_paid' using errcode = '42501';
  end if;

  v_start := v_row.booking_date + make_interval(hours => v_row.start_hour);
  if v_start < (now() at time zone 'Asia/Amman') + interval '1 hour' then
    raise exception 'too_late_to_cancel' using errcode = '22023';
  end if;

  delete from public.bookings where id = p_booking;

  return jsonb_build_object('ok', true, 'reference', v_row.reference);
end
$$;

-- ---------------------------------------------------------------------------
-- RPC: staff edit the academy details, hours and price of night hours
-- ---------------------------------------------------------------------------

-- Replaced below with a version that also stores the booking-notification
-- switch and address.
drop function if exists public.staff_update_settings(text, text, text, text, int, int, int, boolean, double precision, double precision);
drop function if exists public.staff_update_settings(text, text, text, text, int, int, int);

create or replace function public.staff_update_settings(
  p_academy_name    text,
  p_phone           text,
  p_cliq_alias      text,
  p_address         text,
  p_open_hour       int,
  p_close_hour      int,
  p_night_from_hour int,
  p_require_verification boolean default false,
  p_latitude        double precision default null,
  p_longitude       double precision default null,
  p_notify_on_booking boolean default false,
  p_notify_email    text default ''
)
returns public.academy_settings
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_row   public.academy_settings;
  v_email text := btrim(coalesce(p_notify_email, ''));
  v_notify boolean := coalesce(p_notify_on_booking, false);
begin
  if not public.is_staff() then
    raise exception 'not_staff' using errcode = '42501';
  end if;

  if p_open_hour is null or p_close_hour is null
     or p_open_hour < 0 or p_close_hour > 24 or p_close_hour <= p_open_hour then
    raise exception 'invalid_hours' using errcode = '22023';
  end if;

  if p_night_from_hour is null
     or p_night_from_hour < p_open_hour or p_night_from_hour > p_close_hour then
    raise exception 'invalid_hours' using errcode = '22023';
  end if;

  if length(btrim(coalesce(p_academy_name, ''))) < 2 then
    raise exception 'invalid_name' using errcode = '22023';
  end if;

  if v_email <> '' and v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    raise exception 'invalid_email' using errcode = '22023';
  end if;

  if v_notify and v_email = '' then
    raise exception 'invalid_email' using errcode = '22023';
  end if;

  update public.academy_settings
     set academy_name    = btrim(p_academy_name),
         phone           = coalesce(btrim(p_phone), ''),
         cliq_alias      = coalesce(btrim(p_cliq_alias), ''),
         address         = coalesce(btrim(p_address), ''),
         open_hour       = p_open_hour,
         close_hour      = p_close_hour,
         night_from_hour = p_night_from_hour,
         require_verification = coalesce(p_require_verification, false),
         notify_on_booking = v_notify,
         notify_email    = v_email,
         latitude        = coalesce(p_latitude, latitude),
         longitude       = coalesce(p_longitude, longitude),
         updated_at      = now()
   where id = 1
  returning * into v_row;

  return v_row;
end
$$;

-- ---------------------------------------------------------------------------
-- RPC: staff edit court names and the day / night price per hour
-- ---------------------------------------------------------------------------

create or replace function public.staff_update_courts(p_courts jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  item    jsonb;
  v_name  text;
  v_day   numeric(10,2);
  v_night numeric(10,2);
begin
  if not public.is_staff() then
    raise exception 'not_staff' using errcode = '42501';
  end if;

  if p_courts is null or jsonb_typeof(p_courts) <> 'array' then
    raise exception 'invalid_courts' using errcode = '22023';
  end if;

  for item in select * from jsonb_array_elements(p_courts) loop
    v_name  := btrim(coalesce(item ->> 'name', ''));
    v_day   := coalesce((item ->> 'price_per_hour')::numeric, 0);
    v_night := coalesce((item ->> 'night_price_per_hour')::numeric, 0);

    if length(v_name) < 2 then
      raise exception 'invalid_name' using errcode = '22023';
    end if;
    if v_day < 0 or v_night < 0 then
      raise exception 'invalid_price' using errcode = '22023';
    end if;

    update public.courts
       set name                 = v_name,
           name_ar              = nullif(btrim(coalesce(item ->> 'name_ar', '')), ''),
           price_per_hour       = v_day,
           night_price_per_hour = v_night
     where id = (item ->> 'id')::uuid;
  end loop;

  return coalesce((
    select jsonb_agg(
      jsonb_build_object(
        'id', c.id,
        'name', c.name,
        'name_ar', c.name_ar,
        'price_per_hour', c.price_per_hour,
        'night_price_per_hour', c.night_price_per_hour
      ) order by c.sort_order, c.name
    )
    from public.courts c where c.is_active
  ), '[]'::jsonb);
exception
  when unique_violation then
    raise exception 'duplicate_court_name' using errcode = '22023';
end
$$;

-- ---------------------------------------------------------------------------
-- RPC: customer marks notifications read
-- ---------------------------------------------------------------------------

create or replace function public.mark_notifications_read()
returns void
language sql
volatile
security definer
set search_path = public
as $$
  update public.notifications
     set read_at = now()
   where user_id = auth.uid()
     and read_at is null;
$$;

-- ---------------------------------------------------------------------------
-- Grants
--
-- RLS decides *which rows*; these grants decide *which verbs* the API roles may
-- even attempt. Writes stay with the SECURITY DEFINER functions above, so no
-- INSERT/UPDATE/DELETE is granted on bookings, profiles or notifications.
-- ---------------------------------------------------------------------------

grant usage on schema public to anon, authenticated;

-- Reference data anybody may read; only staff may edit (policy above).
grant select on public.courts, public.academy_settings to anon, authenticated;
grant update on public.courts, public.academy_settings to authenticated;
revoke insert, delete on public.courts, public.academy_settings from anon, authenticated;

-- Customers read their own rows; staff read everything (policy above).
revoke insert, update, delete on public.bookings from anon, authenticated;
grant select on public.bookings to authenticated;

revoke insert, update, delete on public.profiles from anon, authenticated;
grant select on public.profiles to authenticated;
grant update (full_name, phone) on public.profiles to authenticated;

revoke insert, update, delete on public.notifications from anon, authenticated;
grant select on public.notifications to authenticated;
grant update (read_at) on public.notifications to authenticated;

-- Memberships are staff-only and written through the RPCs.
revoke insert, update, delete on public.memberships from anon, authenticated;
grant select on public.memberships to authenticated;

grant select on public.court_availability to anon, authenticated;

grant execute on function public.day_board(date)                    to anon, authenticated;
grant execute on function public.create_booking(uuid, date, int, int, text, text, text) to authenticated;
grant execute on function public.staff_board(date)                  to authenticated;
grant execute on function public.staff_create_booking(date, text, uuid, int, int, text, boolean, uuid) to authenticated;
grant execute on function public.staff_set_payment(uuid, text)      to authenticated;
grant execute on function public.staff_cancel_booking(uuid, text)      to authenticated;
grant execute on function public.customer_cancel_booking(uuid)      to authenticated;
grant execute on function public.mark_notifications_read()          to authenticated;

grant execute on function public.staff_dashboard()                  to authenticated;
grant execute on function public.staff_memberships()                to authenticated;
grant execute on function public.staff_create_membership(uuid, date, date) to authenticated;
grant execute on function public.staff_delete_membership(uuid)      to authenticated;

grant execute on function public.staff_update_settings(text, text, text, text, int, int, int, boolean, double precision, double precision, boolean, text) to authenticated;
grant execute on function public.staff_update_courts(jsonb)         to authenticated;

-- Internal helpers: only the SECURITY DEFINER functions above call them.
revoke execute on function public.court_total(uuid, int, int) from public;
revoke execute on function public.booking_window_days() from public;
revoke execute on function public.daily_booking_limit() from public;
revoke execute on function public.membership_soon_days() from public;

revoke execute on function public.is_staff() from anon;
grant  execute on function public.is_staff() to authenticated;

-- ---------------------------------------------------------------------------
-- Realtime: staff boards update when a booking is made or removed.
-- ---------------------------------------------------------------------------

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'bookings'
  ) then
    alter publication supabase_realtime add table public.bookings;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'notifications'
  ) then
    alter publication supabase_realtime add table public.notifications;
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- New-booking email alert
--
-- When reception turns on "email me on every new booking" in Settings, every
-- inserted booking row posts its details to the Netlify function that sends
-- the email. pg_net does the HTTP call asynchronously, so a slow mail server
-- can never hold up (or fail) a booking. If pg_net is unavailable the call is
-- skipped and the booking still succeeds.
--
-- The function address is academy_settings.alert_endpoint, so a different
-- deployment only needs an `update` instead of a schema change. The function
-- reads the notification switch and address from the database itself.
-- ---------------------------------------------------------------------------

do $$
begin
  create extension if not exists pg_net;
exception
  when others then
    raise notice 'pg_net is not available: %', sqlerrm;
end
$$;

create or replace function public.notify_new_booking()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_settings public.academy_settings;
  v_court    text;
  v_staff    text;
  v_secret   text;
begin
  begin
    select * into v_settings from public.academy_settings where id = 1;

    if not coalesce(v_settings.notify_on_booking, false) then
      return new;
    end if;
    if btrim(coalesce(v_settings.notify_email, '')) = '' then
      return new;
    end if;

    select name into v_court from public.courts where id = new.court_id;
    select coalesce(nullif(btrim(full_name), ''), username, '')
      into v_staff
      from public.profiles where id = new.staff_id;
    select coalesce(booking_alert_secret, '') into v_secret
      from public.app_secrets where id = 1;

    perform net.http_post(
      url := coalesce(nullif(btrim(v_settings.alert_endpoint), ''),
                      'https://naffatennisacademy.netlify.app/.netlify/functions/booking-alert'),
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-alert-secret', coalesce(v_secret, '')
      ),
      body := jsonb_build_object(
        'booking', jsonb_build_object(
          'reference', new.reference,
          'court_name', coalesce(v_court, ''),
          'booking_date', new.booking_date,
          'start_hour', new.start_hour,
          'end_hour', new.end_hour,
          'customer_name', new.customer_name,
          'customer_phone', new.customer_phone,
          'payment_method', new.payment_method,
          'payment_status', new.payment_status,
          'source', new.source,
          'total', new.total,
          'is_training', new.is_training,
          'staff_name', coalesce(v_staff, '')
        )
      )
    );
  exception
    when others then
      -- Never let an alert stop a booking or a cancellation.
      raise warning 'new-booking alert skipped: %', sqlerrm;
  end;

  return new;
end
$$;

drop trigger if exists on_booking_created on public.bookings;
create trigger on_booking_created
  after insert on public.bookings
  for each row execute function public.notify_new_booking();

revoke execute on function public.notify_new_booking() from public;

-- ---------------------------------------------------------------------------
-- Re-running after an earlier version of this file
-- ---------------------------------------------------------------------------

alter table public.bookings drop constraint if exists bookings_payment_method_check;
alter table public.bookings
  add constraint bookings_payment_method_check
  check (payment_method in ('cash', 'cliq'));

-- ---------------------------------------------------------------------------
-- After running this file
--
--   1. Authentication → Providers → Email → turn "Confirm email" OFF so a new
--      customer can book immediately (see README).
--   2. Create the staff accounts with sql/staff-account.sql.
--   3. Copy the project URL and the publishable key into js/config.js.
-- ---------------------------------------------------------------------------
