select jsonb_pretty(jsonb_build_object(
  'courts', (select count(*) from public.courts),
  'courts_with_arabic_names', (select count(*) from public.courts where name_ar is not null),
  'bookings', (select count(*) from public.bookings),
  'overlap_constraint', (select count(*) from pg_constraint where conname = 'bookings_no_overlap'),
  'policies', (select count(*) from pg_policies where schemaname = 'public'),
  'public_functions', (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public'),
  'new_user_trigger', (select count(*) from pg_trigger where tgname = 'on_auth_user_created'),
  'availability_view_rows', (select count(*) from public.court_availability),
  'realtime_tables', (select count(*) from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public')
)) as report;
