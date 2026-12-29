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
   npx supabase functions deploy manage-pppoe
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
2. Verify that the Supabase CLI is linked to the existing project before applying migrations. The TV/device migration (`20261227000200_tv_device_hotspot_payments.sql`) follows the PPPoE management migration (`20261227000100_pppoe_management.sql`). Apply the migrations before deploying either function because the functions use their columns and claim RPC:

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
   - To support **Pay for TV / Device**, open **IP → Hotspot → Server Profiles**, select the profile used by the customer HotSpot server, and keep `http-chap` enabled while adding `mac` to **Login By**. Keep **MAC Auth Password** blank. Do not remove any login methods already in use. The sync creates a HotSpot user whose username is the entered MAC, has an empty password, and is restricted by RouterOS to that MAC; its profile allows one active device. Import the updated sync template after applying the TV/device migration. A MAC address can be copied or spoofed, so this is a convenience binding, not strong device identity. Test the TV's connection on an authorized router before offering it in production; this repository cannot confirm the live router's settings.
7. Set `VITE_HOTSPOT_LOGIN_ORIGIN` in the Vercel Production environment to the router's HotSpot login origin and redeploy. Once payment is confirmed and the router has provisioned the account, the app auto-submits the CHAP sign-in for the device that opened the captive portal. With `http://login.knet.test`, the handoff is unencrypted and a browser warning may appear; use an HTTPS hostname with a browser-trusted certificate to avoid that warning. Keep the payment page open on the device being connected while approving the M-Pesa prompt on a phone. The router initiates outbound HTTPS polling, so no inbound port forwarding is needed. The router token is checked independently of the public Supabase key.

### End-to-end verification

Use an authorized sandbox setup or a controlled low-value production test with the business owner's approval. Keep the payment reference and check each stage:

1. The transaction is `completed` only after the verified M-Pesa callback/reconciliation. Its `hotspot_access` row should move through `payment_confirmed` and `provisioning`.
2. RouterOS logs show the account/profile provisioning and `ready` acknowledgement. The customer's device completes the CHAP sign-in.
3. Confirm the exact purchased username and device MAC appear in **IP → Hotspot → Active**. Only then should the database row become `activated`, and `/connected?receipt=<reference>` display “You’re connected.” The router refreshes active-session verification every 30 seconds; stale checks are not displayed as a live connection.
4. For a temporarily offline router, duplicate callback, missing portal MAC, cancelled payment, disconnect/reconnect, expired package, or repeat purchase, verify payment is not charged again and no state is reported as connected without a recent active router session. Provisioning failures remain retryable and the confirmed payment stays recorded.

RouterOS `limit-uptime` limits accumulated connected time, not wall-clock time since purchase. If the business sells packages that expire after a fixed calendar interval even while disconnected, that policy needs a separate expiry scheduler and should be defined before enabling those packages. No live MikroTik session or browsing test can be confirmed from this repository alone.

## PPPoE profiles and customer accounts

For a complete MikroTik PPPoE server, bridge, IP pool, authentication, testing and troubleshooting procedure, see [MikroTik PPPoE setup guide](../MIKROTIK_PPPOE_SETUP_GUIDE.md).

The admin console can create custom-speed MikroTik PPP profiles with either **Monthly** or **Unlimited** validity. Set a KSh 1–250,000 monthly price for Monthly profiles and save a unique M-Pesa phone number for payment-required accounts; manual Monthly accounts may omit it. Unlimited profiles do not have a renewal price. Monthly accounts default to disabled with no expiry until the initial M-Pesa payment is confirmed; verified payment starts the 30-day term. During account creation, an admin may instead choose **Manual access** for a Monthly profile, which requires no M-Pesa payment and can be set to 30 days or no expiry. Expired manual accounts can be manually granted another 30 days or no expiry, also without M-Pesa. Unlimited profiles retain their no-expiry behavior. For any existing Monthly profiles without a price or payment-required accounts without a phone, set those values in the PPPoE admin view before offering payments. Passwords are stored only in the service-role-protected `pppoe_accounts` table so the router can provision them; the admin list never returns saved passwords. Credentials are shown to the admin only when first issued or reset. Provide them to the customer privately only after the account status returns to **Ready**.

1. Apply the PPPoE management migration, `20261229000100_pppoe_manual_access.sql`, and `20261230000100_pppoe_safe_removal_and_profile_edits.sql` before deploying the updated `manage-pppoe`, `mpesa-stk-push`, and `hotspot-router-sync` functions. Manual access is an admin-only grant; removal uses a router-confirmed tombstone so payment and audit history are retained.

   ```powershell
   npx supabase@latest db push
   npx supabase@latest functions deploy manage-pppoe
   npx supabase@latest functions deploy mpesa-stk-push --no-verify-jwt
   npx supabase@latest functions deploy hotspot-router-sync --no-verify-jwt
   ```
2. Make a private copy of `supabase/mikrotik/paid-hotspot-sync-template.rsc`. Replace both token/key placeholders in that private copy with the existing `HOTSPOT_ROUTER_TOKEN` and Supabase publishable key, then back up the router script and scheduler before importing the updated template. Keep the edited copy private and never commit or share it. The revised sync provisions `/ppp profile` and `/ppp secret` records and keeps existing HotSpot sync behavior.
3. For account removal, separately add `supabase/mikrotik/pppoe-account-removal-worker.rsc` as a RouterOS script named `knet-pppoe-account-removal`. Replace its project URL and token placeholders with your project's URL and the existing `HOTSPOT_ROUTER_TOKEN`; give it `read`, `write`, `test`, and `ftp` policies and schedule it every 30 seconds. This worker disconnects active sessions and removes only the K NET-managed secret. The admin list hides an account only after the router confirms removal; its transactions remain available for billing history. Do not use the Remove account control until this worker and scheduler are active.
4. Configure the MikroTik PPPoE server and bridge the customer-facing Ethernet ports into the server's PPPoE service interface. The app creates PPP profiles and customer secrets; it does not change router interfaces, bridge ports, IP pools, or enable the PPPoE server.
5. In the admin console, open **Network management → PPPoE access**, create speed profiles with upload/download limits, and choose Monthly or Unlimited validity. Speeds and Monthly price can be edited on each profile; changed speeds are queued to MikroTik. Create a PPPoE account with a username, password, registered M-Pesa phone, and assigned profile. For Monthly profiles, choose either M-Pesa-required access or admin-granted Manual access (30 days or no expiry). Paid accounts stay disabled until payment is confirmed; manual accounts are queued enabled without a payment. Wait for router **Ready** status before sharing credentials. Unlimited accounts retain their no-expiry behavior.

Admins can use **Request initial M-Pesa payment** on a disabled Monthly PPPoE account or **Send M-Pesa prompt** to renew a payment-required Monthly account. Only an active administrator can initiate a prompt; the customer must approve it on their phone. Once verified, the initial payment activates the account for 30 days; later renewals add 30 days while preserving remaining time. Manual accounts never send M-Pesa prompts; once a time-limited manual term expires, an admin can grant another 30 days or no expiry. All access changes are queued for router sync. A pending payment cannot be duplicated or have its account phone/profile changed before it settles. Payment-required Monthly accounts cannot be manually enabled or renewed without confirmed M-Pesa payment.

The PPPoE **Ready** state confirms that a profile or account secret was synchronized to MikroTik; it does not mean the customer's router is connected. Expired Monthly accounts are disabled and their active PPP sessions disconnected when the router next polls. Customer PPPoE routers must be configured with the issued username/password and connected to a port bridged to the PPPoE server. Verify a new connection in **PPP → Active Connections** on MikroTik. The repository does not include access to the live router, so test the updated template on a controlled setup before relying on it in production.

For a payment test, approve an STK request for a payment-required Monthly PPPoE account's registered phone. Confirm one `pppoe_renewal` transaction reaches `completed` with `pppoe_renewal_status = 'renewed'`, the account receives a 30-day expiry, and router sync enables it only after confirmation. Try a cancelled payment and a second request while one is pending; neither should activate/renew the account or create a duplicate STK charge. Separately create Manual Monthly accounts with 30-day and no-expiry terms; confirm they are enabled after router sync without creating a transaction, and grant another manual term to an expired account. Unlimited accounts must not create PPPoE payment transactions.

Restart Vite after editing `.env` so the app reads the updated settings.

## Admin dashboard and customer updates

Apply all migrations before using the live dashboard additions:

```powershell
npx supabase@latest db push
```

The admin overview summarizes revenue from the recent transaction records loaded by the app, provides payment/package/customer lists, and reads verified active HotSpot session and provisioning counts through `get_admin_router_summary()`. The **Announcements** section publishes service notices to the customer portal. Announcements and package changes are sent through Supabase Realtime so open customer pages can update without a reload. Announcement reads are public only for published rows; create, edit, hide, and delete actions require staff access.

Administrators can revoke managed-customer Wi-Fi, restore a revoked account, or permanently delete an account. If Wi-Fi access is still active, deletion queues router revocation and removes the Auth account only after the router confirms access is disabled. If router sync is unavailable, the deletion stays visibly queued until the router can process it.
