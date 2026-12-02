-- ===========================================================================
-- Optional: sample bookings so the screens look alive on a fresh project.
--
-- Run after sql/schema.sql, from the SQL editor. Safe to run once — the
-- references are unique, so re-running does nothing.
-- ===========================================================================

insert into public.bookings (
  reference, court_id, booking_date, start_hour, end_hour,
  customer_name, customer_phone, payment_method, payment_status, source, total
)
select v.reference, c.id, v.booking_date, v.start_hour, v.end_hour,
       v.customer_name, v.customer_phone, v.payment_method, v.payment_status,
       'manual', c.price_per_hour * (v.end_hour - v.start_hour)
from (values
  ('NTA-0901', 'Court 1', (now() at time zone 'Asia/Amman')::date, 8,  10, 'Sami K.',   '+962 79 111 1111', 'cash', 'paid'),
  ('NTA-0902', 'Court 2', (now() at time zone 'Asia/Amman')::date, 9,  11, 'Rana A.',   '+962 79 222 2222', 'cliq', 'paid'),
  ('NTA-0903', 'Court 3', (now() at time zone 'Asia/Amman')::date, 17, 19, 'Rami S.',   '+962 79 333 3333', 'cash', 'unpaid'),
  ('NTA-0904', 'Court 2', (now() at time zone 'Asia/Amman')::date, 16, 18, 'Dana F.',   '+962 79 444 4444', 'cliq', 'paid'),
  ('NTA-0905', 'Court 1', (now() at time zone 'Asia/Amman')::date + 1, 19, 21, 'Layth B.', '+962 79 555 5555', 'cash', 'paid')
) as v(reference, court_name, booking_date, start_hour, end_hour, customer_name,
       customer_phone, payment_method, payment_status)
join public.courts c on c.name = v.court_name
on conflict (reference) do nothing;
