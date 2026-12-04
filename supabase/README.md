# Supabase setup

## Connect the existing project

1. Copy the project URL and publishable key into `.env` using `.env.example` as the template. Set `VITE_SUPABASE_ENVIRONMENT=production` only when this file points to the live project. Set `VITE_HOTSPOT_LOGIN_ORIGIN` to the MikroTik HotSpot DNS origin (for this router, `http://login.knet.test`). Never put a service-role key in a `VITE_` variable.
2. Authenticate and link the Supabase CLI to the existing project, then apply migrations and deploy the functions:

   ```powershell
   npx supabase login
   npx supabase link --project-ref YOUR_PROJECT_REF
   npx supabase db push
   npx supabase functions deploy redeem-voucher
   npx supabase functions deploy create-managed-customer
   npx supabase functions deploy manage-admin-accounts
   npx supabase functions deploy change-admin-password
   npx supabase functions deploy mpesa-stk-push --no-verify-jwt
   npx supabase functions deploy hotspot-router-sync --no-verify-jwt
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

## Daraja Sandbox and MikroTik HotSpot access

The paid HotSpot flow is designed for sandbox testing:

1. In **Supabase → Edge Functions → Secrets**, set `MPESA_CONSUMER_KEY`, `MPESA_CONSUMER_SECRET`, `MPESA_SHORTCODE`, `MPESA_PASSKEY`, and `MPESA_ENVIRONMENT=sandbox`. Keep these as Supabase secrets; never put them in Vercel `VITE_` variables. The STK callback uses the Supabase function URL.
2. In PowerShell at the repository root, apply the access migration and deploy both payment and router functions:

   ```powershell
   npx supabase@latest db push
   npx supabase@latest functions deploy mpesa-stk-push --no-verify-jwt
   npx supabase@latest functions deploy hotspot-router-sync --no-verify-jwt
   ```

   Confirm the CLI is linked to project `ntzjqrqsliywvyzmqzpd` before accepting the database migration prompt.
3. Create a long random router token locally in PowerShell and set it only as a Supabase function secret:

   ```powershell
   $routerToken = [guid]::NewGuid().ToString('N') + [guid]::NewGuid().ToString('N')
   npx supabase@latest secrets set "HOTSPOT_ROUTER_TOKEN=$routerToken"
   ```

   Keep the value private. Edit a **private copy** of `supabase/mikrotik/paid-hotspot-sync-template.rsc`, replacing both placeholders: `REPLACE_WITH_HOTSPOT_ROUTER_TOKEN` with `$routerToken`, and `REPLACE_WITH_SUPABASE_PUBLISHABLE_KEY` with the project's publishable key from **Supabase → Project Settings → API Keys**. A publishable/legacy anon key is not a service-role secret; do not use any `service_role` or `sb_secret_` key in RouterOS.
4. Before importing the script, synchronize the MikroTik clock. On this RouterOS v6 router, use **System → SNTP Client**: enable the client and set Primary NTP Server to `162.159.200.1` and Secondary NTP Server to `162.159.200.123`; set **System → Clock → Time Zone Name** to `Africa/Nairobi`. Confirm the clock shows the current date and time. The template keeps HTTPS certificate verification enabled, so also make sure RouterOS trusts the Supabase certificate chain. Do not turn verification off to work around a clock or certificate error.
5. In WinBox, import the private `.rsc` copy using **Files → Upload**, then **New Terminal** and run `/import file-name=paid-hotspot-sync-template.rsc`. Check **System → Scheduler** for `knet-paid-hotspot-sync` and **Log** for `K NET HotSpot sync` messages. Keep the router behind its normal WAN connection; do not expose WinBox/API ports to the internet.
6. Configure the captive portal to open the package page before payment:
   - Copy the exact Production domain from Vercel and replace `YOUR-VERCEL-DOMAIN` in `supabase/mikrotik/hotspot-portal/login.html` (without `https://`).
   - In WinBox, back up the current HotSpot HTML directory, then upload this `login.html` into the directory selected by **IP → Hotspot → Server Profiles → HTML Directory**. Keep the existing `md5.js` and other default files.
   - In **IP → Hotspot → Walled Garden**, allow the exact Vercel domain and `ntzjqrqsliywvyzmqzpd.supabase.co` so unpaid devices can load the package page and start/check a payment.
   - Confirm the HotSpot server profile has `http-chap` enabled. The customer page uses the router's CHAP challenge for the automatic sign-in; it does not send the generated password in the URL.
7. Set `VITE_HOTSPOT_LOGIN_ORIGIN=http://login.knet.test` in the Vercel Production environment and redeploy. Connect a test device to the open Wi-Fi and visit an HTTP site such as `http://neverssl.com` if its captive-portal notification does not open automatically. The router's `login.html` sends the device to the package page with its login endpoint and CHAP challenge. After the M-Pesa sandbox callback confirms payment, the router polls every 30 seconds, creates the HotSpot user with the package limits, and acknowledges activation. The customer page then submits the CHAP login to the router; after the router accepts it, the browser lands on `/connected` and internet access is enabled. Test only with Daraja sandbox credentials and sandbox-authorized numbers until a responsible business account holder approves a separate live-payment setup.

The router initiates outbound HTTPS polling, so no inbound port forwarding is needed. The router token is checked by the Edge Function independently of the public Supabase API key. Restart Vite after editing `.env` so the app reads the updated settings.
