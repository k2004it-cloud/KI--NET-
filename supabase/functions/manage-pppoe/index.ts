import { createClient, type SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

type RequestBody = Record<string, unknown> & { action?: string };

Deno.serve(async (request: Request) => {
  if (request.method === 'OPTIONS') return json({ ok: true }, 200);
  if (request.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);

  const projectUrl = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const authorization = request.headers.get('Authorization');
  if (!projectUrl || !anonKey || !serviceKey) return json({ error: 'PPPoE service is not configured.' }, 503);
  if (!authorization) return json({ error: 'Sign in as an administrator first.' }, 401);

  const caller = createClient(projectUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: authorization } },
  });
  const { data: callerData, error: callerError } = await caller.auth.getUser();
  if (callerError || !callerData.user) return json({ error: 'Administrator session is invalid.' }, 401);

  const service = createClient(projectUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: callerProfile, error: profileError } = await service
    .from('profiles').select('role,must_change_password').eq('user_id', callerData.user.id).maybeSingle();
  if (profileError || !['admin', 'superadmin'].includes(callerProfile?.role ?? '') || callerProfile.must_change_password) {
    return json({ error: 'Only an active administrator can manage PPPoE access.' }, 403);
  }

  let body: RequestBody;
  try {
    const requestBody: unknown = await request.json();
    if (!requestBody || typeof requestBody !== 'object' || Array.isArray(requestBody)) {
      return json({ error: 'Invalid request body.' }, 400);
    }
    body = requestBody as RequestBody;
  } catch {
    return json({ error: 'Invalid request body.' }, 400);
  }

  if (body.action === 'list') {
    const [{ data: profiles, error: profilesError }, { data: accounts, error: accountsError }] = await Promise.all([
      service.from('pppoe_profiles').select('id,name,router_profile_name,upload_mbps,download_mbps,package_type,monthly_price_ksh,sync_status,last_error,created_at').order('created_at', { ascending: false }),
      service.from('pppoe_accounts').select('id,customer_name,username,phone_number,profile_id,expires_at,manual_access,enabled,sync_status,last_error,deletion_requested_at,created_at').is('deleted_at', null).order('created_at', { ascending: false }),
    ]);
    if (profilesError || accountsError) {
      console.error('Could not load PPPoE management records.', profilesError?.message, accountsError?.message);
      return json({ error: 'PPPoE records could not be loaded.' }, 500);
    }

    const profilesById = new Map((profiles ?? []).map((profile) => [profile.id, profile]));
    return json({
      profiles: (profiles ?? []).map(toProfile),
      accounts: (accounts ?? []).map((account) => ({
        id: account.id,
        customerName: account.customer_name,
        username: account.username,
        profileId: account.profile_id,
        profileName: profilesById.get(account.profile_id)?.name ?? 'Unknown profile',
        packageType: profilesById.get(account.profile_id)?.package_type ?? 'unlimited',
        phoneNumber: account.phone_number,
        expiresAt: account.expires_at,
        manualAccess: account.manual_access,
        enabled: account.enabled,
        syncStatus: account.sync_status,
        lastError: account.last_error,
        deletionRequestedAt: account.deletion_requested_at,
        createdAt: account.created_at,
      })),
    }, 200);
  }

  if (body.action === 'create-profile') {
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const uploadMbps = positiveInteger(body.uploadMbps);
    const downloadMbps = positiveInteger(body.downloadMbps);
    const packageType = body.packageType === 'monthly' || body.packageType === 'unlimited' ? body.packageType : '';
    const monthlyPriceKsh = packageType === 'monthly' ? positiveInteger(body.monthlyPriceKsh) : null;
    if (!name || name.length > 40 || /[\u0000-\u001f|]/.test(name)) {
      return json({ error: 'Profile name must be 1-40 characters and cannot contain control characters or |.' }, 400);
    }
    if (!uploadMbps || uploadMbps > 1000 || !downloadMbps || downloadMbps > 1000) {
      return json({ error: 'Upload and download speeds must be whole numbers from 1 to 1000 Mbps.' }, 400);
    }
    if (!packageType) return json({ error: 'Choose Monthly or Unlimited package validity.' }, 400);
    if (packageType === 'monthly' && (!monthlyPriceKsh || monthlyPriceKsh > 250_000)) {
      return json({ error: 'Enter a Monthly price from KSh 1 to KSh 250,000.' }, 400);
    }

    const routerProfileName = `knet-ppp-${crypto.randomUUID().replaceAll('-', '').slice(0, 12)}`;
    const { data, error } = await service.from('pppoe_profiles').insert({
      name,
      router_profile_name: routerProfileName,
      upload_mbps: uploadMbps,
      download_mbps: downloadMbps,
      package_type: packageType,
      monthly_price_ksh: monthlyPriceKsh,
    }).select('id,name,router_profile_name,upload_mbps,download_mbps,package_type,monthly_price_ksh,sync_status,last_error,created_at').single();
    if (error || !data) {
      console.error('Could not create PPPoE profile.', error?.message);
      return json(
        { error: error?.code === '23505' ? 'A profile with that name already exists.' : 'PPPoE profile could not be created.' },
        error?.code === '23505' ? 409 : 503,
      );
    }
    await audit(service, callerData.user.id, 'pppoe_profile_created', { profileId: data.id, name });
    return json({ profile: toProfile(data) }, 201);
  }

  if (body.action === 'update-profile') {
    const profileId = typeof body.profileId === 'string' ? body.profileId : '';
    const uploadMbps = positiveInteger(body.uploadMbps);
    const downloadMbps = positiveInteger(body.downloadMbps);
    const monthlyPriceKsh = body.monthlyPriceKsh === null ? null : positiveInteger(body.monthlyPriceKsh);
    if (!/^[0-9a-f-]{36}$/i.test(profileId)) return json({ error: 'Invalid PPPoE profile.' }, 400);
    if (!uploadMbps || uploadMbps > 1000 || !downloadMbps || downloadMbps > 1000) {
      return json({ error: 'Upload and download speeds must be whole numbers from 1 to 1000 Mbps.' }, 400);
    }
    const { data: current, error: currentError } = await service.from('pppoe_profiles')
      .select('id,upload_mbps,download_mbps,package_type,sync_status')
      .eq('id', profileId)
      .maybeSingle();
    if (currentError) return json({ error: 'Could not verify the PPPoE profile.' }, 503);
    if (!current) return json({ error: 'PPPoE profile was not found.' }, 404);
    if (!['synced', 'provisioning_failed'].includes(current.sync_status)) {
      return json({ error: 'Wait for the current router profile update to finish before changing it.' }, 409);
    }
    if (current.package_type === 'monthly' && (!monthlyPriceKsh || monthlyPriceKsh > 250_000)) {
      return json({ error: 'Enter a Monthly price from KSh 1 to KSh 250,000.' }, 400);
    }

    const speedsChanged = current.upload_mbps !== uploadMbps || current.download_mbps !== downloadMbps;
    const updates: Record<string, unknown> = {
      upload_mbps: uploadMbps,
      download_mbps: downloadMbps,
    };
    if (current.package_type === 'monthly') updates.monthly_price_ksh = monthlyPriceKsh;
    if (speedsChanged) {
      updates.sync_status = 'pending';
      updates.claimed_at = null;
      updates.last_error = null;
    }
    const { data, error } = await service.from('pppoe_profiles')
      .update(updates)
      .eq('id', profileId)
      .eq('sync_status', current.sync_status)
      .select('id,name,router_profile_name,upload_mbps,download_mbps,package_type,monthly_price_ksh,sync_status,last_error,created_at')
      .maybeSingle();
    if (error || !data) {
      if (error) console.error('Could not update PPPoE profile.', error.message);
      return json({ error: error ? 'PPPoE profile could not be updated.' : 'The router began an update before this profile was saved. Refresh and try again.' }, error ? 503 : 409);
    }
    await audit(service, callerData.user.id, 'pppoe_profile_updated', {
      profileId,
      uploadMbps,
      downloadMbps,
      monthlyPriceKsh,
      speedsChanged,
    });
    return json({ profile: toProfile(data) }, 200);
  }

  if (body.action === 'create-account') {
    const customerName = typeof body.customerName === 'string' ? body.customerName.trim() : '';
    const username = typeof body.username === 'string' ? body.username.trim().toLowerCase() : '';
    const rawPhoneNumber = typeof body.phoneNumber === 'string' ? body.phoneNumber : '';
    const phoneNumber = normalizePhone(rawPhoneNumber);
    const password = typeof body.password === 'string' ? body.password : '';
    const profileId = typeof body.profileId === 'string' ? body.profileId : '';
    const manualAccess = body.manualAccess === true;
    const manualTerm = body.manualTerm === '30_days' || body.manualTerm === 'no_expiry' ? body.manualTerm : null;
    if (!customerName || customerName.length > 80 || /[\u0000-\u001f|]/.test(customerName)) {
      return json({ error: 'Enter a customer name of up to 80 characters.' }, 400);
    }
    if (!/^[a-z0-9][a-z0-9._-]{2,31}$/.test(username)) {
      return json({ error: 'Username must be 3-32 characters and use letters, numbers, dots, underscores, or hyphens.' }, 400);
    }
    if (!phoneNumber && (!manualAccess || rawPhoneNumber.trim())) {
      return json({ error: 'Enter a valid Kenyan phone number for M-Pesa payments.' }, 400);
    }
    if (!/^[A-Za-z0-9!#$%&*+,.?@^_-]{8,64}$/.test(password)) {
      return json({ error: 'Password must be 8-64 characters and use only letters, numbers, and !#$%&*+,.?@^_-.' }, 400);
    }
    if (!/^[0-9a-f-]{36}$/i.test(profileId)) return json({ error: 'Choose a PPPoE profile.' }, 400);

    const { data: profile, error: profileLookupError } = await service
      .from('pppoe_profiles').select('id,name,package_type,sync_status').eq('id', profileId).maybeSingle();
    if (profileLookupError) return json({ error: 'Could not verify the selected PPPoE profile.' }, 503);
    if (!profile) return json({ error: 'The selected PPPoE profile was not found.' }, 404);
    if (profile.sync_status !== 'synced') return json({ error: 'Wait for this profile to sync to the MikroTik before assigning it.' }, 409);
    if (manualAccess && profile.package_type !== 'monthly') {
      return json({ error: 'Manual access without M-Pesa is only available for Monthly profiles.' }, 400);
    }
    if (manualAccess && !manualTerm) {
      return json({ error: 'Choose a manual access term.' }, 400);
    }

    const { data, error } = await service.from('pppoe_accounts').insert({
      customer_name: customerName,
      username,
      phone_number: phoneNumber ? `+${phoneNumber}` : null,
      password,
      profile_id: profileId,
      manual_access: manualAccess,
      enabled: profile.package_type !== 'monthly' || manualAccess,
      expires_at: manualAccess && manualTerm === '30_days'
        ? new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString()
        : null,
    }).select('id,customer_name,username,phone_number,profile_id,expires_at,manual_access,enabled,sync_status,last_error,deletion_requested_at,created_at').single();
    if (error || !data) {
      console.error('Could not create PPPoE account.', error?.message);
      return json(
        { error: error?.code === '23505'
          ? error.message?.includes('pppoe_accounts_phone_number_uidx') ? 'That phone number is already assigned to another PPPoE account.' : 'That PPPoE username is already in use.'
          : 'PPPoE account could not be created.' },
        error?.code === '23505' ? 409 : 503,
      );
    }
    await audit(service, callerData.user.id, 'pppoe_account_created', {
      accountId: data.id,
      username,
      profileId,
      manualAccess,
      manualTerm: manualAccess ? manualTerm : null,
    });
    return json({ account: toAccount(data, profile.name, profile.package_type) }, 201);
  }

  if (body.action === 'update-account') {
    const accountId = typeof body.accountId === 'string' ? body.accountId : '';
    const username = typeof body.username === 'string' ? body.username.trim().toLowerCase() : '';
    const rawPhoneNumber = typeof body.phoneNumber === 'string' ? body.phoneNumber : '';
    const phoneNumber = normalizePhone(rawPhoneNumber);
    const profileId = typeof body.profileId === 'string' ? body.profileId : '';
    const password = typeof body.password === 'string' ? body.password : '';
    if (!/^[0-9a-f-]{36}$/i.test(accountId)) return json({ error: 'Invalid PPPoE account.' }, 400);
    if (!/^[a-z0-9][a-z0-9._-]{2,31}$/.test(username)) {
      return json({ error: 'Username must be 3-32 characters and use letters, numbers, dots, underscores, or hyphens.' }, 400);
    }
    if (!phoneNumber && rawPhoneNumber.trim()) return json({ error: 'Enter a valid Kenyan phone number for M-Pesa payments.' }, 400);
    if (!/^[0-9a-f-]{36}$/i.test(profileId)) return json({ error: 'Choose a PPPoE profile.' }, 400);
    if (password && !/^[A-Za-z0-9!#$%&*+,.?@^_-]{8,64}$/.test(password)) {
      return json({ error: 'Password must be 8-64 characters and use only letters, numbers, and !#$%&*+,.?@^_-.' }, 400);
    }

    const [{ data: profile, error: profileError }, { data: account, error: accountError }] = await Promise.all([
      service.from('pppoe_profiles').select('id,name,package_type,sync_status').eq('id', profileId).maybeSingle(),
      service.from('pppoe_accounts').select('id,username,profile_id,phone_number,expires_at,manual_access,enabled,sync_status,deletion_requested_at,deleted_at').eq('id', accountId).maybeSingle(),
    ]);
    if (profileError || accountError) return json({ error: 'Could not verify the PPPoE account and profile.' }, 503);
    if (!profile) return json({ error: 'The selected PPPoE profile was not found.' }, 404);
    if (profile.sync_status !== 'synced') return json({ error: 'Wait for the selected profile to sync before assigning it.' }, 409);
    if (!account) return json({ error: 'PPPoE account was not found.' }, 404);
    if (account.deletion_requested_at || account.deleted_at) return json({ error: 'This PPPoE account is being removed and cannot be edited.' }, 409);
    if (!phoneNumber && !account.manual_access) {
      return json({ error: 'Enter a valid Kenyan phone number for M-Pesa payments.' }, 400);
    }
    const normalizedPhoneNumber = phoneNumber ? `+${phoneNumber}` : null;
    if (!['synced', 'provisioning_failed'].includes(account.sync_status)) {
      return json({ error: 'Wait for the current router update to finish before changing this account.' }, 409);
    }
    if (account.profile_id !== profileId || account.phone_number !== normalizedPhoneNumber) {
      const { data: pendingPayment, error: pendingPaymentError } = await service.from('transactions')
        .select('id')
        .eq('pppoe_account_id', accountId)
        .eq('purchase_type', 'pppoe_renewal')
        .eq('status', 'processing')
        .maybeSingle();
      if (pendingPaymentError) return json({ error: 'Could not verify pending PPPoE payments.' }, 503);
      if (pendingPayment) return json({ error: 'Wait for the pending PPPoE renewal payment to finish before changing this account profile or phone.' }, 409);
    }

    let currentPackageType: string | null = null;
    if (account.profile_id !== profileId) {
      const { data: currentProfile, error: currentProfileError } = await service.from('pppoe_profiles')
        .select('package_type').eq('id', account.profile_id).maybeSingle();
      if (currentProfileError || !currentProfile) return json({ error: 'Could not verify the current PPPoE profile.' }, 503);
      currentPackageType = currentProfile.package_type;
    }

    const update: Record<string, unknown> = {
      username,
      phone_number: normalizedPhoneNumber,
      profile_id: profileId,
      sync_status: 'pending',
      claimed_at: null,
      last_error: null,
    };
    if (profile.package_type === 'monthly') {
      const expiry = account.expires_at ? Date.parse(account.expires_at) : Number.NaN;
      if (account.profile_id !== profileId && currentPackageType !== 'monthly') {
        update.expires_at = null;
        update.enabled = false;
        update.manual_access = false;
      } else if (account.manual_access) {
        if (account.expires_at && (!Number.isFinite(expiry) || expiry <= Date.now())) update.enabled = false;
      } else if (!Number.isFinite(expiry) || expiry <= Date.now()) {
        update.enabled = false;
      }
    } else if (account.profile_id !== profileId) {
      update.expires_at = null;
      update.manual_access = false;
    }
    if (password) update.password = password;
    const { data, error } = await service.from('pppoe_accounts').update(update).eq('id', accountId)
      .eq('sync_status', account.sync_status)
      .select('id,customer_name,username,phone_number,profile_id,expires_at,manual_access,enabled,sync_status,last_error,deletion_requested_at,created_at').maybeSingle();
    if (error || !data) {
      console.error('Could not update PPPoE account.', error?.message);
      if (!error && !data) return json({ error: 'The router update started before your change was saved. Refresh the list and try again.' }, 409);
      return json({
        error: error?.code === '23505'
          ? error.message?.includes('pppoe_accounts_phone_number_uidx') ? 'That phone number is already assigned to another PPPoE account.' : 'That PPPoE username is already in use.'
          : 'PPPoE account could not be updated.',
      }, error?.code === '23505' ? 409 : 503);
    }
    await audit(service, callerData.user.id, 'pppoe_account_updated', { accountId, username: account.username, profileId, passwordReset: Boolean(password) });
    return json({ account: toAccount(data, profile.name, profile.package_type) }, 200);
  }

  if (body.action === 'set-account-enabled') {
    const accountId = typeof body.accountId === 'string' ? body.accountId : '';
    const enabled = body.enabled;
    if (!/^[0-9a-f-]{36}$/i.test(accountId) || typeof enabled !== 'boolean') {
      return json({ error: 'Invalid PPPoE account status request.' }, 400);
    }
    const { data: account, error: accountError } = await service.from('pppoe_accounts')
      .select('id,username,profile_id,expires_at,manual_access,enabled,sync_status,deletion_requested_at,deleted_at').eq('id', accountId).maybeSingle();
    if (accountError) return json({ error: 'Could not verify the PPPoE account.' }, 503);
    if (!account) return json({ error: 'PPPoE account was not found.' }, 404);
    if (account.deletion_requested_at || account.deleted_at) return json({ error: 'This PPPoE account is being removed and cannot be changed.' }, 409);
    if (!['synced', 'provisioning_failed'].includes(account.sync_status)) {
      return json({ error: 'Wait for the current router update to finish before changing this account.' }, 409);
    }
    const { data: profile, error: profileError } = await service.from('pppoe_profiles')
      .select('name,package_type').eq('id', account.profile_id).maybeSingle();
    if (profileError || !profile) return json({ error: 'Could not load the account’s PPPoE profile.' }, 503);
    if (enabled && profile.package_type === 'monthly') {
      if (account.manual_access && account.expires_at && Date.parse(account.expires_at) <= Date.now()) {
        return json({ error: 'This manual access term has expired. Grant another manual term before enabling the account.' }, 409);
      }
      if (!account.manual_access && (!account.expires_at || Date.parse(account.expires_at) <= Date.now())) {
        return json({ error: 'A Monthly account can be enabled only after a confirmed M-Pesa payment.' }, 409);
      }
    }
    if (account.enabled === enabled) return json({ error: `This PPPoE account is already ${enabled ? 'active' : 'suspended'}.` }, 409);
    const { data, error } = await service.from('pppoe_accounts').update({
      enabled,
      sync_status: 'pending',
      claimed_at: null,
      last_error: null,
    }).eq('id', accountId).eq('sync_status', account.sync_status)
      .select('id,customer_name,username,phone_number,profile_id,expires_at,manual_access,enabled,sync_status,last_error,deletion_requested_at,created_at').maybeSingle();
    if (error || !data) {
      console.error('Could not change PPPoE account status.', error?.message);
      if (!error && !data) return json({ error: 'The router update started before the status change was saved. Refresh the list and try again.' }, 409);
      return json({ error: 'PPPoE account status could not be changed.' }, 503);
    }
    await audit(service, callerData.user.id, enabled ? 'pppoe_account_enabled' : 'pppoe_account_suspended', { accountId, username: account.username });
    return json({ account: toAccount(data, profile.name, profile.package_type) }, 200);
  }

  if (body.action === 'remove-account') {
    const accountId = typeof body.accountId === 'string' ? body.accountId : '';
    if (!/^[0-9a-f-]{36}$/i.test(accountId)) return json({ error: 'Invalid PPPoE account.' }, 400);
    const { data: requestData, error: requestError } = await service.rpc('request_pppoe_account_deletion', {
      p_account_id: accountId,
    });
    if (requestError) {
      console.error('Could not queue PPPoE account removal.', requestError.message);
      return json({ error: 'PPPoE account removal could not be queued.' }, 503);
    }
    const removal = Array.isArray(requestData) ? requestData[0] : requestData;
    if (!removal) return json({ error: 'PPPoE account removal could not be queued.' }, 503);
    if (removal.result === 'not_found') return json({ error: 'PPPoE account was not found.' }, 404);
    if (removal.result === 'already_removed') return json({ error: 'This PPPoE account has already been removed.' }, 409);
    if (removal.result === 'pending_payment') {
      return json({ error: 'Wait for the pending M-Pesa payment to finish before removing this account.' }, 409);
    }
    if (removal.result === 'in_progress') {
      return json({ error: 'Router removal or another account update is already in progress. Refresh the account list for its status.' }, 409);
    }
    if (removal.result !== 'queued') return json({ error: 'PPPoE account removal could not be queued.' }, 503);

    await audit(service, callerData.user.id, 'pppoe_account_deletion_requested', {
      accountId,
      username: removal.username,
      retry: removal.retried,
    });
    const { data, error } = await service.from('pppoe_accounts')
      .select('id,customer_name,username,phone_number,profile_id,expires_at,manual_access,enabled,sync_status,last_error,deletion_requested_at,created_at')
      .eq('id', accountId).maybeSingle();
    if (error || !data) return json({ error: 'Account removal was queued. Refresh the account list to see its status.' }, 503);
    const { data: profile, error: profileError } = await service.from('pppoe_profiles')
      .select('name,package_type').eq('id', data.profile_id).maybeSingle();
    if (profileError || !profile) return json({ error: 'Account removal was queued, but its profile could not be loaded. Refresh the account list.' }, 503);
    return json({
      account: {
        ...toAccount(data, profile.name, profile.package_type),
        deletionRequestedAt: removal.deletion_requested_at,
      },
    }, 200);
  }

  if (body.action === 'extend-manual-account') {
    const accountId = typeof body.accountId === 'string' ? body.accountId : '';
    const manualTerm = body.manualTerm === '30_days' || body.manualTerm === 'no_expiry' ? body.manualTerm : null;
    if (!/^[0-9a-f-]{36}$/i.test(accountId)) return json({ error: 'Invalid PPPoE account.' }, 400);
    if (!manualTerm) return json({ error: 'Choose a manual access term.' }, 400);

    const { data: account, error: accountError } = await service.from('pppoe_accounts')
      .select('id,username,profile_id,expires_at,manual_access,sync_status,deletion_requested_at,deleted_at')
      .eq('id', accountId).maybeSingle();
    if (accountError) return json({ error: 'Could not verify the PPPoE account.' }, 503);
    if (!account) return json({ error: 'PPPoE account was not found.' }, 404);
    if (account.deletion_requested_at || account.deleted_at) return json({ error: 'This PPPoE account is being removed and cannot be extended.' }, 409);
    if (!account.manual_access || !account.expires_at || Date.parse(account.expires_at) > Date.now()) {
      return json({ error: 'Only expired, time-limited manual accounts can be extended.' }, 409);
    }
    if (!['synced', 'provisioning_failed'].includes(account.sync_status)) {
      return json({ error: 'Wait for the current router update to finish before extending manual access.' }, 409);
    }

    const { data: profile, error: profileError } = await service.from('pppoe_profiles')
      .select('name,package_type,sync_status').eq('id', account.profile_id).maybeSingle();
    if (profileError || !profile) return json({ error: 'Could not load the account’s PPPoE profile.' }, 503);
    if (profile.package_type !== 'monthly') return json({ error: 'Manual access extensions are only available for Monthly profiles.' }, 409);
    if (profile.sync_status !== 'synced') return json({ error: 'Wait for the PPPoE profile to sync before granting more manual access.' }, 409);

    const { data: pendingPayment, error: pendingPaymentError } = await service.from('transactions')
      .select('id')
      .eq('pppoe_account_id', accountId)
      .eq('purchase_type', 'pppoe_renewal')
      .eq('status', 'processing')
      .maybeSingle();
    if (pendingPaymentError) return json({ error: 'Could not verify pending PPPoE payments.' }, 503);
    if (pendingPayment) return json({ error: 'Wait for the pending M-Pesa payment to finish before extending this account.' }, 409);

    const expiresAt = manualTerm === '30_days'
      ? new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString()
      : null;
    const { data, error } = await service.from('pppoe_accounts').update({
      expires_at: expiresAt,
      manual_access: true,
      enabled: true,
      sync_status: 'pending',
      claimed_at: null,
      last_error: null,
    }).eq('id', accountId)
      .eq('manual_access', true)
      .eq('expires_at', account.expires_at)
      .eq('sync_status', account.sync_status)
      .select('id,customer_name,username,phone_number,profile_id,expires_at,manual_access,enabled,sync_status,last_error,deletion_requested_at,created_at')
      .maybeSingle();
    if (error || !data) {
      console.error('Could not extend manual PPPoE access.', error?.message);
      if (!error && !data) return json({ error: 'The router update started before the manual access grant was saved. Refresh the list and try again.' }, 409);
      return json({ error: 'Manual PPPoE access could not be extended.' }, 503);
    }
    await audit(service, callerData.user.id, 'pppoe_account_updated', {
      accountId,
      username: account.username,
      manualAccessExtension: true,
      manualTerm,
      expiresAt,
    });
    return json({ account: toAccount(data, profile.name, profile.package_type) }, 200);
  }

  return json({ error: 'Unsupported PPPoE action.' }, 400);
});

function positiveInteger(value: unknown) {
  return Number.isInteger(value) && Number(value) > 0 ? Number(value) : null;
}

function normalizePhone(value: string) {
  let digits = value.replace(/\D/g, '');
  if (digits.startsWith('0')) digits = `254${digits.slice(1)}`;
  if (digits.startsWith('7') || digits.startsWith('1')) digits = `254${digits}`;
  return /^254[17]\d{8}$/.test(digits) ? digits : '';
}

function toProfile(profile: {
  id: string;
  name: string;
  router_profile_name: string;
  upload_mbps: number;
  download_mbps: number;
  package_type: 'monthly' | 'unlimited';
  monthly_price_ksh: number | null;
  sync_status: string;
  last_error: string | null;
  deletion_requested_at: string | null;
  created_at: string;
}) {
  return {
    id: profile.id,
    name: profile.name,
    routerProfileName: profile.router_profile_name,
    uploadMbps: profile.upload_mbps,
    downloadMbps: profile.download_mbps,
    packageType: profile.package_type,
    monthlyPriceKsh: profile.monthly_price_ksh,
    syncStatus: profile.sync_status,
    lastError: profile.last_error,
    createdAt: profile.created_at,
  };
}

function toAccount(account: {
  id: string;
  customer_name: string;
  username: string;
  phone_number: string | null;
  profile_id: string;
  expires_at: string | null;
  manual_access: boolean;
  enabled: boolean;
  sync_status: string;
  last_error: string | null;
  created_at: string;
}, profileName: string, packageType: 'monthly' | 'unlimited') {
  return {
    id: account.id,
    customerName: account.customer_name,
    username: account.username,
    profileId: account.profile_id,
    profileName,
    packageType,
    phoneNumber: account.phone_number,
    expiresAt: account.expires_at,
    manualAccess: account.manual_access,
    enabled: account.enabled,
    syncStatus: account.sync_status,
    lastError: account.last_error,
    deletionRequestedAt: account.deletion_requested_at,
    createdAt: account.created_at,
  };
}

async function audit(service: SupabaseClient, actorId: string, action: string, details: Record<string, unknown>) {
  const { error } = await service.from('admin_audit_log').insert({
    actor_user_id: actorId,
    action,
    details,
  });
  if (error) console.error('PPPoE audit entry failed.', error.message);
}

function json(body: Record<string, unknown>, status: number) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}
