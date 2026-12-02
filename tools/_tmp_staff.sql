update public.profiles p
   set role = 'staff',
       username = 'reception01'
  from auth.users u
 where u.id = p.id
   and u.email = 'reception01@staff.naffatennis.academy';

select jsonb_pretty(jsonb_build_object(
  'staff_profiles', (select count(*) from public.profiles where role = 'staff'),
  'username', (select username from public.profiles where role = 'staff' limit 1),
  'full_name', (select full_name from public.profiles where role = 'staff' limit 1)
)) as report;
