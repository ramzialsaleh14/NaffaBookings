-- ===========================================================================
-- Naffa Tennis Academy — giving an employee a staff account
--
-- There is no "Register" button on the staff side: accounts are issued by the
-- academy. Two steps, both in the Supabase dashboard.
--
-- Step 1 — create the account
--   Authentication → Users → Add user
--     Email:             reception01@staff.naffatennis.academy
--     Password:          (the password you hand to the employee)
--     Auto Confirm User: ON
--
--   The part before the @ is the username they will type on the staff sign-in
--   screen, so `reception01@staff.naffatennis.academy` signs in as `reception01`.
--   Any username works; keep the domain exactly as written above.
--
-- Step 2 — promote it
--   Paste one block below into the SQL editor and Run. Change the email and
--   username to the ones you used in step 1.
-- ===========================================================================

-- Promote (or re-name) the staff account:
update public.profiles p
   set role     = 'staff',
       username = 'reception01'
  from auth.users u
 where u.id = p.id
   and u.email = 'reception01@staff.naffatennis.academy';

-- Check it worked — the row should show role = staff:
--   select p.username, p.role, u.email
--     from public.profiles p
--     join auth.users u on u.id = p.id
--    where p.role = 'staff';

-- Remove staff access again (the account can still sign in as a customer):
--   update public.profiles set role = 'customer', username = null
--    where username = 'reception01';
