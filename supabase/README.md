# Supabase setup

## Connect the existing project

1. Copy the project URL and publishable key into `.env` using `.env.example` as the template. Set `VITE_SUPABASE_ENVIRONMENT=production` only when this file points to the live project. Never put a service-role key in a `VITE_` variable.
2. Authenticate and link the Supabase CLI to the existing project, then apply migrations and deploy the functions:

   ```powershell
   npx supabase login
   npx supabase link --project-ref YOUR_PROJECT_REF
   npx supabase db push
   npx supabase functions deploy redeem-voucher
   npx supabase functions deploy create-managed-customer
   npx supabase functions deploy manage-admin-accounts
   npx supabase functions deploy change-admin-password
   ```

   The voucher redemption function also needs its private rate-limit salt:

   ```powershell
   npx supabase secrets set VOUCHER_RATE_LIMIT_SALT=YOUR_LONG_RANDOM_SECRET
   ```

## Create the first superadmin

There is no superadmin account until one is bootstrapped. In Supabase **Authentication → Users**, add a confirmed user with an internal email such as `rootname@staff.k-net.invalid`, set a temporary password, and keep it private. The auth trigger creates the profile. In the SQL editor, promote that profile and require a password change at first sign-in:

```sql
update public.profiles
set username = 'rootname',
    role = 'superadmin',
    account_type = 'standard',
    must_change_password = true
where email = 'rootname@staff.k-net.invalid';
```

Confirm the SQL update affected exactly one row. Restart the app, visit `/superadmin`, sign in as `rootname`, and set a new password when prompted. The superadmin console creates admin usernames and temporary passwords, and can reset an admin password if email recovery is unavailable. Admins sign in at `/admin`; superadmins use `/superadmin`. Temporary passwords must be changed at first sign-in.

## Existing billing setup

The migrations create the billing schema, Wi-Fi plans, row-level security rules, and the admin maintenance audit log. The admin-roles migration removes browser-side profile updates to prevent role changes from the client. Account creation and password resets are checked by server-side Edge Functions; apply the migrations and deploy those functions before using the new admin paths.

The admin console's **Customers** menu creates managed customer accounts. Customers sign in with usernames and passwords on the customer page. Usernames map to an internal, non-deliverable Auth email, so customers do not need an email address.

Payment initiation and router access are separate server-side integrations. This Supabase schema does not itself charge M-Pesa or activate a hotspot session. Restart Vite after editing `.env` so the app reads the updated settings.
