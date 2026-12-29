# MikroTik PPPoE Server Setup Guide for K NET

Use this guide to configure the MikroTik PPPoE service before creating PPPoE profiles or customer secrets in the K NET admin console.

This guide does not configure a PPPoE server automatically. Only an authorized network administrator should apply these settings.

## 1. Prepare the router

Before continuing:

- Back up the router: **Files > Backup**.
- Confirm the router clock and time zone are correct.
- Use **System > NTP Client** for time synchronization.
- Set the router time zone to `Africa/Nairobi`.
- Confirm the private K NET router-sync script is imported and running.
- Keep WinBox, API, SSH and management ports closed to the public internet.

Do not place the router token or Supabase publishable key in this guide or in Git.

## 2. Identify the customer-facing network

In **WinBox**, open **Interfaces** and identify:

- The WAN/internet-facing interface.
- The customer-facing Ethernet interfaces.
- Any existing bridge used by local customer traffic.

If customers connect through Ethernet ports, VLANs or wireless bridges, the PPPoE service interface must be able to receive PPPoE frames from those ports.

Do not place the WAN interface into the customer PPPoE bridge.

## 3. Create or verify a bridge

Open **Bridge**.

If a bridge already contains the intended customer-facing ports:

1. Open **Bridge > Ports**.
2. Confirm each customer-facing Ethernet/VLAN interface is attached to that bridge.
3. Confirm the WAN interface is not attached to that bridge.

If no bridge exists:

1. Open **Bridge** and create a bridge named `knet-customer`.
2. Open **Bridge > Ports**.
3. Add the customer-facing Ethernet or VLAN interfaces to `knet-customer`.
4. Do not add the WAN interface.

The exact bridge name may differ in an existing network. Use the existing bridge if it already serves the customers.

## 4. Configure PPPoE IP addressing

Open **IP > Pool** and create a dedicated PPPoE pool, for example:

```text
Name: knet-pppoe-pool
Addresses: 10.10.20.2-10.10.20.254
```

Use an address range that does not overlap:

- LAN ranges.
- HotSpot ranges.
- VPN ranges.
- Existing static address ranges.

Open **PPP > Profiles** and confirm the profile used as the PPPoE default is suitable for authentication and `local-address` behavior.

In a typical setup:

1. Open **PPP > Profiles**.
2. Edit or create a connection profile.
3. Set a local PPPoE gateway address from the router side.
4. Set the remote-address pool to `knet-pppoe-pool`.
5. Apply speed limits only through the K NET-generated PPP profiles.

K NET will create or update `/ppp profile` records and `/ppp secret` records through the private router-sync script.
The current sync template sets `local-address=10.10.20.1`, `remote-address=knet-pppoe-pool`, and DNS servers `1.1.1.1,8.8.8.8` on K NET-managed speed profiles. Create that pool before the sync runs; if you use a different gateway or pool, update the corresponding PPPoE values in your private script copy before importing it.

## 5. Enable the PPPoE server

Open **PPP > PPPoE Servers**.

Create or verify a PPPoE server with:

- **Service Name:** `knet` or an existing unique service name.
- **Interface:** the customer-facing bridge or interface.
- **Default Profile:** a trusted existing default or one configured for PPPoE.
- **One Session Per Host:** enable if the network should prevent duplicate sessions.
- **Authentication:** PAP and/or CHAP. CHAP is preferred where supported.

Example terminal configuration:

```routeros
/interface pppoe-server server add \
  service-name=knet \
  interface=knet-customer \
  default-profile=default \
  one-session-per-host=yes
```

In existing deployments, preserve the configured service name and profile. Do not duplicate a PPPoE server on an interface that already has one unless the network design requires it.

## 6. Configure DNS and routing

Confirmed PPPoE customers need working:

- DNS.
- NAT or routing from the PPPoE pool.
- Firewall access.
- Queueing or bandwidth management, when required.

Example checks:

```routeros
/ip pool print
/ppp profile print
/interface pppoe-server server print
/ppp active print
/ip route print
```

The exact DNS, NAT and firewall rules depend on the existing router configuration. Do not copy a different network's rules without checking address ranges and current firewall chains.

## 7. Confirm K NET router synchronization

The private K NET sync script:
- Creates `/ppp profile` records.
- Creates `/ppp secret` records.
- Updates existing K NET-managed secrets.
- Enables or disables accounts.
- Disconnects active sessions when an account is changed or disabled.
- Reports successful sync status back to Supabase.
- Runs PPPoE synchronization even if the HotSpot worker encounters an error.
- Logs PPPoE claim and acknowledgement request failures in the router log.

It does not create or replace:

- PPPoE server settings.
- Bridge ports.
- IP pools.
- NAT rules.
- Firewall rules.
- DNS settings.

Back up the router first. Import only a private copy of `supabase/mikrotik/paid-hotspot-sync-template.rsc` after replacing both script placeholders locally.

Never commit or share the private script.

After importing the private script:

```routeros
/system script run knet-paid-hotspot-sync
```

Check:

```routeros
/log print where message~"K NET PPPoE"
/ppp profile print
/ppp secret print
```

### Optional: install the PPPoE account removal worker

The admin **Remove account** action disables the account first, then waits for MikroTik to disconnect active sessions, remove the K NET-managed secret, and confirm the removal. Billing transactions are retained. Before using this action:

1. In WinBox, open **System → Scripts** and add a script named `knet-pppoe-account-removal`.
2. Copy the contents of `supabase/mikrotik/pppoe-account-removal-worker.rsc` into its **Source**. Replace `YOUR_PROJECT_REF` with the Supabase project reference and `REPLACE_WITH_THE_EXISTING_HOTSPOT_ROUTER_TOKEN` with the router token already configured in Supabase.
3. Give the script `read`, `write`, `test`, and `ftp` policies. Add a scheduler named `knet-pppoe-account-removal`, with a 30-second interval, that runs this script. Back up the router before changing scripts or schedulers.
4. Run `/system script run knet-pppoe-account-removal` once and check `/log print where message~"K NET PPPoE removal"`. An idle worker may report no job; that is expected.

The worker removes a secret only when its comment identifies it as K NET-managed. If another, unmanaged secret uses the same username, it refuses to remove that secret and reports a removal error for admin review.

## 8. Create a PPPoE profile in K NET

In the admin console:

1. Open **Network management > PPPoE access**.
2. Enter a unique profile name.
3. Enter upload and download speeds.
4. Choose Monthly or Unlimited.
5. Enter a monthly price for Monthly profiles.
6. Select **Create profile**.
7. Wait until the profile status changes to **Ready**.

**Ready** means the profile was synchronized to MikroTik. It does not verify a connected customer.

If the status remains pending or provisioning:

- Check the private sync scheduler.
- Run the sync script manually.
- Check `/log` for `K NET PPPoE` messages.
- Confirm the router can reach the Supabase HTTPS endpoint.

## 9. Create a PPPoE customer account

In **Network management > PPPoE access**:

1. Enter the customer name.
2. Enter a unique PPPoE username.
3. Enter a valid Kenyan M-Pesa phone number for payment-required accounts. Manual accounts may leave it blank.
4. Enter a strong initial password.
5. Select a profile with **Ready** status.
6. Select **Create PPPoE account**.
7. For Monthly profiles, choose payment-required access or Manual access. For payment-required access, wait for **Awaiting payment**, request the initial M-Pesa payment, then wait for confirmation and **Ready**. Manual access sends no M-Pesa prompt; wait for router sync to show **Ready**.

For a Monthly profile, choose either M-Pesa-required access or **Manual access**. Paid accounts stay disabled until the customer approves the initial M-Pesa prompt; verified payment starts a 30-day term and queues the account to enable on the router. Manual access requires no payment and can be set to 30 days or no expiry. After a time-limited manual term expires, an admin can grant another 30 days or no expiry without M-Pesa. Unlimited profiles retain their no-expiry behavior.

Only share credentials after a required payment is confirmed or manual access is granted, and the account returns to **Ready**. The credentials are:

- Username: the K NET-issued PPPoE username.
- Password: the private password entered or reset in K NET.
- Service: the configured PPPoE service name, for example `knet`.

Share the credentials privately. Do not publish them in the admin record, screenshots or chat.

## 10. Test a customer connection

Use a controlled test customer router or PC after any required payment is confirmed or manual access is granted, and the account shows **Ready**.

Configure the customer device PPPoE client with:

- Service name: the MikroTik PPPoE service name.
- Username: issued K NET username.
- Password: issued password.
- Interface: the customer-facing port connected to the PPPoE network.

On MikroTik, verify:

```routeros
/ppp secret print
/ppp active print
/ip address print
/ip route print
```

The connection is successful only when:

- The secret exists.
- The account is not disabled.
- `/ppp active` shows the correct username.
- The customer receives an assigned IP.
- The customer can reach approved DNS/internet routes.

The K NET PPPoE admin view may show **Ready** without a live customer session. Live connection evidence comes from `/ppp active`.

## 11. Troubleshooting

### No PPPoE discovery packets

- Confirm the PPPoE server interface is the customer bridge.
- Confirm customer ports are bridge ports.
- Confirm VLAN configuration is consistent.
- Check for a switch/ONT that is blocking PPPoE or 802.1Q traffic.
- Check `/interface pppoe-server server print`.

### Authentication fails

- Check `/ppp secret print detail`.
- Confirm the username and password were synchronized.
- Confirm the secret is not disabled.
- Confirm the selected `/ppp profile` exists.
- Try a test secret if the existing account remains unknown.

### Customer gets no IP address

- Verify the PPPoE pool has free addresses.
- Confirm there is no address-range overlap.
- Check `/ip pool print`.
- Check firewall and route rules.
- Confirm DHCP or HotSpot is not accidentally using the same address range.

### Speed limits do not apply

- Confirm `/ppp profile print` shows the K NET profile name.
- Confirm the assigned PPP secret uses that profile.
- Confirm no higher-level queue or shaping rule overrides it.
- Disconnect and reconnect the customer session after profile changes.

### The account will not synchronize

- Confirm the private sync script and scheduler are active.
- Run `/system script run knet-paid-hotspot-sync`.
- Review `/log print where message~"K NET PPPoE"`.
- If the log says `profile claim request failed`, check router internet access, HTTPS certificate validation, and that the private token matches the Supabase secret.
- If it says `profile provisioning failed`, check the PPP address pool and the router's PPP profile error details.
- If running the script produces no PPPoE log entries, confirm the current script was imported and the scheduler runs that script.
- Confirm the Supabase publishable key and router token match the private secrets.
- Confirm the router clock is synchronized.
- Confirm HTTPS certificate verification succeeds.

### A Monthly account is waiting for payment

- Confirm the customer approved the initial M-Pesa prompt on the registered phone.
- Wait for the payment status to show confirmed; do not send another prompt while one is pending.
- After confirmation, wait for the account to sync back to **Ready** before sharing credentials.

### A manual Monthly account has expired

- Confirm the account is configured for Manual access.
- Use the manual access grant control to restore access for 30 days or with no expiry.
- Wait for router sync to show **Ready** before sharing credentials.

## 12. Production safety checklist

Before enabling PPPoE billing for customers:

- [ ] Router configuration is backed up.
- [ ] Customer-facing ports are attached to the correct bridge.
- [ ] WAN is excluded from the customer bridge.
- [ ] PPPoE IP pool does not overlap existing networks.
- [ ] NAT, firewall, DNS and routing are tested.
- [ ] One PPPoE server and service name are confirmed.
- [ ] Private sync script and scheduler are active.
- [ ] HTTPS and router clock are verified.
- [ ] A test profile is marked Ready.
- [ ] A test account appears in `/ppp secret`.
- [ ] A Manual Monthly test account becomes Ready without an M-Pesa transaction.
- [ ] A test device appears in `/ppp active`.
- [ ] Test traffic works in both directions.
- [ ] Speed limit is verified.
- [ ] Suspend and re-enable actions disconnect/re-enable the test account as expected.
- [ ] Credentials are shared privately.
- [ ] Private token and publishable key values are not in Git or chat.
