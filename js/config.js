/* Where the shared data lives.
 *
 * Project Settings → API in Supabase: copy the project URL and the
 * "publishable" (or legacy "anon / public") key here.
 *
 * The publishable key is designed to be shipped to browsers — it only lets a
 * visitor do what the Row Level Security policies allow. Never put the
 * "service_role" or "secret" key in this file: that one bypasses every policy.
 */
window.NAFFA_CONFIG = {
  supabaseUrl: 'https://ssyfekvrjmvqmkhlepsu.supabase.co',
  supabaseAnonKey: 'sb_publishable_J9lrg35ZVOWC3L1EPy6DPQ_gUFT6KSh',

  /* Staff sign in with a username; the account behind it is
     <username>@<staffDomain> (see sql/staff-account.sql). */
  staffDomain: 'staff.naffatennis.academy',

  /* Shown on the confirmation screen and in the footer. */
  academy: {
    name: 'Naffa Tennis Academy',
    phone: '+962 79 000 0000',
    cliqAlias: 'naffatennis',
    address: 'Amman, Jordan'
  }
};
