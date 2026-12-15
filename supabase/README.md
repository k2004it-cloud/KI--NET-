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

## Daraja Payments and MikroTik HotSpot access

The payment confirmation and router activation are separate states. A successful Daraja callback creates a `payment_confirmed` access row. The router provisions the HotSpot user, reports `provisioning`, and the backend changes it to `activated` only after the router reports that the exact account appears in `/ip hotspot active` with its observed MAC address. A created HotSpot user alone is not a connected customer.

1. Keep the existing Daraja production credentials and callback URL unchanged. For the approved Buy Goods setup, retain `MPESA_SHORTCODE` as the Safaricom-approved Store/Head Office shortcode, set `MPESA_PARTY_B` to the customer-facing Till `3579576`, and set `MPESA_SHORTCODE_TYPE=till`. The function uses the shortcode for `BusinessShortCode` and the STK password, and sends the Till as `PartyB` with `CustomerBuyGoodsOnline`. Do not put credentials in Vercel `VITE_` variables.
2. Verify that the Supabase CLI is linked to the existing project before applying the new lifecycle migration. Apply the migration before deploying either function because the functions use its columns and claim RPC:

   ```powershell
   npx supabase@latest migration list
   npx supabase@latest db push
   npx supabase@latest functions deploy mpesa-stk-push --no-verify-jwt
   npx supabase@latest functions deploy hotspot-router-sync --no-verify-jwt
   ```

   Do not change the existing production Daraja secrets, callback URL, shortcode mapping, or receipt references during deployment.
3. Keep the existing `HOTSPOT_ROUTER_TOKEN` private and identical in Supabase and the router's private sync script. If it has not yet been configured, create a long random value locally and set it only as a Supabase function secret:

   ```powershell
   $routerToken = [guid]::NewGuid().ToString('N') + [guid]::NewGuid().ToString('N')
   npx supabase@latest secrets set "HOTSPOT_ROUTER_TOKEN=$routerToken"
   ```

   Edit a private copy of `supabase/mikrotik/paid-hotspot-sync-template.rsc`, replacing both placeholders. Use the existing router token. The other placeholder must be the project's publishable/legacy anon key; never use a `service_role` or `sb_secret_` key. Do not commit or share the edited script.
4. Before importing the revised script, synchronize the MikroTik clock. On this RouterOS v6 router, use **System → SNTP Client**: enable it and set Primary NTP Server to `162.159.200.1` and Secondary NTP Server to `162.159.200.123`; set **System → Clock → Time Zone Name** to `Africa/Nairobi`. Confirm RouterOS trusts the Supabase HTTPS certificate chain; do not disable certificate verification to work around a clock or certificate error.
5. RouterOS 6.49.10 does not support `:tolower`; this template sends each MAC address as RouterOS returns it, and the HTTPS endpoint normalizes the case. In WinBox, back up the existing script and scheduler, remove only the old `knet-paid-hotspot-sync` script/scheduler objects, then import the private corrected `.rsc` copy using **Files → Upload** and **New Terminal**: `/import file-name=paid-hotspot-sync-template.rsc`. Check **System → Scheduler** and confirm the scheduler has no `X` disabled flag. Run `/system script run knet-paid-hotspot-sync` once and check the **Log** for `K NET HotSpot sync` messages. The sync creates or updates the user/profile, calls `ready`, and only calls `complete` when it sees the account in `/ip hotspot active`; it includes the active MAC/IP in the acknowledgement. It also heartbeats active payment-created sessions, so the app stops claiming a connection when the router has not recently confirmed it. Repeated polling does not reset a provisioned user's uptime limit. Keep the router behind its normal WAN connection; do not expose WinBox/API ports to the internet.
6. Configure the captive portal to open the package page before payment:
   - The current Production domain is `ki-net-t99j.vercel.app`; the HotSpot portal redirects there from `supabase/mikrotik/hotspot-portal/login.html`. Use the production domain rather than a deployment-specific URL so HotSpot guests aren't sent to a protected deployment.
   - In WinBox, back up the current HotSpot HTML directory, then upload both `login.html` and `alogin.html` from `supabase/mikrotik/hotspot-portal/` into the directory selected by **IP → Hotspot → Server Profiles → HTML Directory**. `login.html` passes the router-captured MAC/IP along with the CHAP handoff; `alogin.html` returns to the requested destination in the same tab after sign-in, avoiding the default page's pop-up-blocked redirect. Keep the existing `md5.js` and other default files.
   - In **IP → Hotspot → Walled Garden**, allow the exact Vercel domain and `ntzjqrqsliywvyzmqzpd.supabase.co` so unpaid devices can load the package page and start/check a payment.
   - Confirm the HotSpot server profile has `http-chap` enabled. The customer page uses the router's CHAP challenge; it never places the generated password in a URL.
7. Set `VITE_HOTSPOT_LOGIN_ORIGIN` in the Vercel Production environment to the router's HotSpot login origin and redeploy. Once payment is confirmed and the router has provisioned the account, the app auto-submits the CHAP sign-in for the device that opened the captive portal. With `http://login.knet.test`, the handoff is unencrypted and a browser warning may appear; use an HTTPS hostname with a browser-trusted certificate to avoid that warning. Keep the payment page open on the device being connected while approving the M-Pesa prompt on a phone. The router initiates outbound HTTPS polling, so no inbound port forwarding is needed. The router token is checked independently of the public Supabase key.

### End-to-end verification

Use an authorized sandbox setup or a controlled low-value production test with the business owner's approval. Keep the payment reference and check each stage:

1. The transaction is `completed` only after the verified M-Pesa callback/reconciliation. Its `hotspot_access` row should move through `payment_confirmed` and `provisioning`.
2. RouterOS logs show the account/profile provisioning and `ready` acknowledgement. The customer's device completes the CHAP sign-in.
3. Confirm the exact purchased username and device MAC appear in **IP → Hotspot → Active**. Only then should the database row become `activated`, and `/connected?receipt=<reference>` display “You’re connected.” The router refreshes active-session verification every 30 seconds; stale checks are not displayed as a live connection.
4. For a temporarily offline router, duplicate callback, missing portal MAC, cancelled payment, disconnect/reconnect, expired package, or repeat purchase, verify payment is not charged again and no state is reported as connected without a recent active router session. Provisioning failures remain retryable and the confirmed payment stays recorded.

RouterOS `limit-uptime` limits accumulated connected time, not wall-clock time since purchase. If the business sells packages that expire after a fixed calendar interval even while disconnected, that policy needs a separate expiry scheduler and should be defined before enabling those packages. No live MikroTik session or browsing test can be confirmed from this repository alone.

Restart Vite after editing `.env` so the app reads the updated settings.

## Admin dashboard and customer updates

Apply all migrations before using the live dashboard additions:

```powershell
npx supabase@latest db push
```

The admin overview summarizes revenue from the recent transaction records loaded by the app, provides payment/package/customer lists, and reads verified active HotSpot session and provisioning counts through `get_admin_router_summary()`. The **Announcements** section publishes service notices to the customer portal. Announcements and package changes are sent through Supabase Realtime so open customer pages can update without a reload. Announcement reads are public only for published rows; create, edit, hide, and delete actions require staff access.
