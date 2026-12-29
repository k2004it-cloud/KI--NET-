import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const headers = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'content-type, x-router-token',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Cache-Control': 'no-store',
  'Content-Type': 'text/plain; charset=utf-8',
};

Deno.serve(async (request: Request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers });
  if (request.method !== 'GET') return reply('METHOD_NOT_ALLOWED', 405);

  const expectedToken = Deno.env.get('HOTSPOT_ROUTER_TOKEN');
  const suppliedToken = request.headers.get('x-router-token') ?? '';
  if (!expectedToken || expectedToken.length < 48) return reply('ROUTER_SYNC_NOT_CONFIGURED', 503);
  if (!constantTimeEqual(expectedToken, suppliedToken)) return reply('UNAUTHORIZED', 401);

  const projectUrl = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!projectUrl || !serviceKey) return reply('ROUTER_SYNC_NOT_CONFIGURED', 503);

  const url = new URL(request.url);
  const action = url.searchParams.get('action');
  const service = createClient(projectUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  if (action === 'claim-revoke') {
    const { data, error } = await service.from('managed_hotspot_access')
      .select('id,username').eq('status', 'revocation_pending').order('updated_at').limit(1).maybeSingle();
    if (error) return reply('SYNC_ERROR', 503);
    return data ? reply(`${data.id}|${data.username}`) : reply('NONE');
  }

  if (action === 'revoke-ready') {
    const activationId = url.searchParams.get('activation_id') ?? '';
    if (!/^[0-9a-f-]{36}$/i.test(activationId)) return reply('INVALID_ACTIVATION', 400);
    const { data: access, error: accessError } = await service.from('managed_hotspot_access')
      .select('user_id,status,delete_requested')
      .eq('id', activationId)
      .maybeSingle();
    if (accessError) return reply('SYNC_ERROR', 503);
    if (!access) return reply('NOT_FOUND', 404);
    if (access.delete_requested && ['revocation_pending', 'revoked'].includes(access.status)) {
      const { error: deleteError } = await service.auth.admin.deleteUser(access.user_id);
      if (deleteError) {
        console.error('Could not finish managed customer deletion after router revocation.', deleteError.message);
        return reply('DELETE_PENDING', 503);
      }
      return reply('OK');
    }
    if (access.status === 'revoked') return reply('OK');
    if (access.status !== 'revocation_pending') return reply('NOT_FOUND', 404);

    const { data, error } = await service.from('managed_hotspot_access')
      .update({
        status: 'revoked',
        session_active: false,
        active_mac: null,
        active_ip: null,
        session_checked_at: null,
        updated_at: new Date().toISOString(),
      })
      .eq('id', activationId).eq('status', 'revocation_pending').eq('delete_requested', false)
      .select('id').maybeSingle();
    if (error) return reply('SYNC_ERROR', 503);
    if (data) return reply('OK');
    const { data: existing, error: existingError } = await service.from('managed_hotspot_access')
      .select('user_id,status,delete_requested')
      .eq('id', activationId)
      .maybeSingle();
    if (existingError) return reply('SYNC_ERROR', 503);
    if (existing?.delete_requested && ['revocation_pending', 'revoked'].includes(existing.status)) {
      const { error: deleteError } = await service.auth.admin.deleteUser(existing.user_id);
      if (deleteError) {
        console.error('Could not finish managed customer deletion after router revocation.', deleteError.message);
        return reply('DELETE_PENDING', 503);
      }
      return reply('OK');
    }
    return existing?.status === 'revoked' ? reply('OK') : reply('NOT_FOUND', 404);
  }

  if (action === 'claim') {
    const { data, error } = await service.rpc('claim_hotspot_access');
    if (error) {
      console.error('Could not claim a HotSpot activation.', error.message);
      return reply('SYNC_ERROR', 503);
    }
    let activation = Array.isArray(data) ? data[0] : data;
    let accessType = 'payment';
    if (!activation) {
      const { data: managed, error: managedError } = await service.rpc('claim_managed_hotspot_access');
      if (managedError) {
        console.error('Could not claim managed HotSpot access.', managedError.message);
        return reply('SYNC_ERROR', 503);
      }
      activation = Array.isArray(managed) ? managed[0] : managed;
      accessType = 'managed';
    }
    if (!activation) return reply('NONE');

    const bindMac = accessType === 'payment' && activation.bind_mac === true;
    const targetMac = typeof activation.client_mac === 'string' ? activation.client_mac.toUpperCase() : 'none';
    return reply([
      accessType === 'managed' ? activation.id : activation.transaction_id,
      bindMac ? targetMac : activation.username,
      bindMac ? '' : activation.password,
      accessType === 'managed' ? 'permanent' : `${activation.duration_hours}h`,
      bindMac ? 1 : activation.device_limit,
      activation.rate_limit,
      targetMac,
      bindMac ? 'true' : 'false',
      accessType,
    ].join('|'));
  }

  if (action === 'ready') {
    const activationId = url.searchParams.get('activation_id') ?? '';
    const accessType = url.searchParams.get('access_type') === 'managed' ? 'managed' : 'payment';
    if (!/^[0-9a-f-]{36}$/i.test(activationId)) return reply('INVALID_ACTIVATION', 400);

    if (accessType === 'managed') {
      const { data, error } = await service.from('managed_hotspot_access')
        .update({ router_user_ready_at: new Date().toISOString(), last_error: null, updated_at: new Date().toISOString() })
        .eq('id', activationId).eq('status', 'provisioning').select('id').maybeSingle();
      if (error) return reply('SYNC_ERROR', 503);
      if (data) return reply('OK');
      const { data: existing } = await service.from('managed_hotspot_access')
        .select('status,router_user_ready_at').eq('id', activationId).maybeSingle();
      return existing?.status === 'provisioning' && existing.router_user_ready_at ? reply('OK') : reply('NOT_FOUND', 404);
    }

    const { data, error } = await service.from('hotspot_access')
      .update({ router_user_ready_at: new Date().toISOString(), last_error: null })
      .eq('transaction_id', activationId)
      .eq('status', 'provisioning')
      .select('transaction_id')
      .maybeSingle();
    if (error) {
      console.error('Could not acknowledge HotSpot user provisioning.', error.message);
      return reply('SYNC_ERROR', 503);
    }
    if (data) return reply('OK');

    const { data: existing, error: lookupError } = await service.from('hotspot_access')
      .select('status,router_user_ready_at')
      .eq('transaction_id', activationId)
      .maybeSingle();
    if (lookupError) {
      console.error('Could not verify HotSpot user provisioning.', lookupError.message);
      return reply('SYNC_ERROR', 503);
    }
    return existing?.status === 'provisioning' && existing.router_user_ready_at ? reply('OK') : reply('NOT_FOUND', 404);
  }

  if (action === 'fail') {
    const activationId = url.searchParams.get('activation_id') ?? '';
    const accessType = url.searchParams.get('access_type') === 'managed' ? 'managed' : 'payment';
    const reason = url.searchParams.get('reason') ?? '';
    if (!/^[0-9a-f-]{36}$/i.test(activationId)) return reply('INVALID_ACTIVATION', 400);
    if (!['profile_error', 'user_error', 'routeros_error'].includes(reason)) return reply('INVALID_REASON', 400);

    if (accessType === 'managed') {
      const { data, error } = await service.from('managed_hotspot_access')
        .update({ status: 'provisioning_failed', last_error: reason, updated_at: new Date().toISOString() })
        .eq('id', activationId).eq('status', 'provisioning').select('id').maybeSingle();
      if (error) return reply('SYNC_ERROR', 503);
      if (data) return reply('OK');
      const { data: existing } = await service.from('managed_hotspot_access').select('status').eq('id', activationId).maybeSingle();
      return existing?.status === 'provisioning_failed' ? reply('OK') : reply('NOT_READY', 409);
    }

    const { data, error } = await service.from('hotspot_access')
      .update({ status: 'provisioning_failed', last_error: reason })
      .eq('transaction_id', activationId)
      .eq('status', 'provisioning')
      .select('transaction_id')
      .maybeSingle();
    if (error) {
      console.error('Could not record HotSpot provisioning failure.', error.message);
      return reply('SYNC_ERROR', 503);
    }
    if (data) return reply('OK');

    const { data: existing, error: lookupError } = await service.from('hotspot_access')
      .select('status')
      .eq('transaction_id', activationId)
      .maybeSingle();
    if (lookupError) {
      console.error('Could not verify HotSpot provisioning failure.', lookupError.message);
      return reply('SYNC_ERROR', 503);
    }
    return existing?.status === 'provisioning_failed' ? reply('OK') : reply('NOT_READY', 409);
  }

  if (action === 'complete') {
    const activationId = url.searchParams.get('activation_id') ?? '';
    const accessType = url.searchParams.get('access_type') === 'managed' ? 'managed' : 'payment';
    const activeMac = normalizeMac(url.searchParams.get('mac') ?? '');
    const activeIp = normalizeIpv4(url.searchParams.get('ip') ?? '');
    if (!/^[0-9a-f-]{36}$/i.test(activationId)) return reply('INVALID_ACTIVATION', 400);
    if (!activeMac) return reply('INVALID_SESSION', 400);

    if (accessType === 'managed') {
      const { data: access, error } = await service.from('managed_hotspot_access')
        .select('status,router_user_ready_at,active_mac').eq('id', activationId).maybeSingle();
      if (error) return reply('SYNC_ERROR', 503);
      if (!access || ['revocation_pending', 'revoked'].includes(access.status)) return reply('NOT_FOUND', 404);
      if (!access.router_user_ready_at) return reply('NOT_READY', 409);
      if (access.active_mac && access.active_mac !== activeMac) return reply('DEVICE_MISMATCH', 409);
      const { data, error: updateError } = await service.from('managed_hotspot_access').update({
        status: 'activated', active_mac: activeMac, active_ip: activeIp,
        session_active: true, session_checked_at: new Date().toISOString(), updated_at: new Date().toISOString(),
      }).eq('id', activationId).in('status', ['provisioning', 'activated']).select('id').maybeSingle();
      return updateError ? reply('SYNC_ERROR', 503) : data ? reply('OK') : reply('NOT_ACTIVATED', 409);
    }

    const { data: access, error: accessError } = await service.from('hotspot_access')
      .select('status,client_mac,router_user_ready_at,active_mac')
      .eq('transaction_id', activationId)
      .maybeSingle();
    if (accessError) {
      console.error('Could not verify HotSpot activation.', accessError.message);
      return reply('SYNC_ERROR', 503);
    }
    if (!access) return reply('NOT_FOUND', 404);
    if (access.status === 'activated') {
      if (access.active_mac !== activeMac) return reply('DEVICE_MISMATCH', 409);
      const { data: sessionUpdated, error: sessionError } = await service.from('hotspot_access')
        .update({
          session_active: true,
          session_checked_at: new Date().toISOString(),
          active_ip: activeIp,
        })
        .eq('transaction_id', activationId)
        .eq('status', 'activated')
        .select('transaction_id')
        .maybeSingle();
      if (sessionError) {
        console.error('Could not refresh HotSpot active session.', sessionError.message);
        return reply('SYNC_ERROR', 503);
      }
      return sessionUpdated ? reply('OK') : reply('NOT_ACTIVATED', 409);
    }
    if (access.status !== 'provisioning' || !access.router_user_ready_at) return reply('NOT_READY', 409);
    if (access.client_mac && access.client_mac !== activeMac) return reply('DEVICE_MISMATCH', 409);

    const { data, error } = await service.from('hotspot_access')
      .update({
        status: 'activated',
        activated_at: new Date().toISOString(),
        active_mac: activeMac,
        active_ip: activeIp,
        session_active: true,
        session_checked_at: new Date().toISOString(),
        last_error: null,
      })
      .eq('transaction_id', activationId)
      .eq('status', 'provisioning')
      .select('transaction_id')
      .maybeSingle();
    if (error) {
      console.error('Could not acknowledge HotSpot activation.', error.message);
      return reply('SYNC_ERROR', 503);
    }
    if (data) return reply('OK');

    const { data: existing, error: lookupError } = await service.from('hotspot_access')
      .select('status,active_mac')
      .eq('transaction_id', activationId)
      .maybeSingle();
    if (lookupError) {
      console.error('Could not verify HotSpot activation acknowledgement.', lookupError.message);
      return reply('SYNC_ERROR', 503);
    }
    return existing?.status === 'activated' && existing.active_mac === activeMac
      ? reply('OK')
      : reply('NOT_READY', 409);
  }

  if (action === 'claim-pppoe-profile') {
    const { data, error } = await service.rpc('claim_pppoe_profile_sync');
    if (error) {
      console.error('Could not claim a PPPoE profile update.', error.message);
      return reply('SYNC_ERROR', 503);
    }
    const profile = Array.isArray(data) ? data[0] : data;
    return profile
      ? reply([profile.id, profile.router_profile_name, profile.rate_limit].join('|'))
      : reply('NONE');
  }

  if (action === 'pppoe-profile-ready' || action === 'pppoe-profile-fail') {
    const profileId = url.searchParams.get('profile_id') ?? '';
    if (!/^[0-9a-f-]{36}$/i.test(profileId)) return reply('INVALID_PROFILE', 400);
    if (action === 'pppoe-profile-ready') {
      const { data, error } = await service.from('pppoe_profiles')
        .update({ sync_status: 'synced', claimed_at: null, last_error: null })
        .eq('id', profileId).eq('sync_status', 'provisioning').select('id').maybeSingle();
      if (error) return reply('SYNC_ERROR', 503);
      if (data) return reply('OK');
      const { data: existing, error: lookupError } = await service.from('pppoe_profiles')
        .select('sync_status').eq('id', profileId).maybeSingle();
      if (lookupError) return reply('SYNC_ERROR', 503);
      return existing?.sync_status === 'synced' ? reply('OK') : reply('NOT_READY', 409);
    }

    const reason = url.searchParams.get('reason') ?? '';
    if (!['profile_error', 'routeros_error'].includes(reason)) return reply('INVALID_REASON', 400);
    const { data, error } = await service.from('pppoe_profiles')
      .update({ sync_status: 'provisioning_failed', claimed_at: null, last_error: reason })
      .eq('id', profileId).eq('sync_status', 'provisioning').select('id').maybeSingle();
    if (error) return reply('SYNC_ERROR', 503);
    if (data) return reply('OK');
    const { data: existing, error: lookupError } = await service.from('pppoe_profiles')
      .select('sync_status').eq('id', profileId).maybeSingle();
    if (lookupError) return reply('SYNC_ERROR', 503);
    return existing?.sync_status === 'provisioning_failed' ? reply('OK') : reply('NOT_READY', 409);
  }

  if (action === 'claim-pppoe-account') {
    const { data, error } = await service.rpc('claim_pppoe_account_sync');
    if (error) {
      console.error('Could not claim a PPPoE account update.', error.message);
      return reply('SYNC_ERROR', 503);
    }
    const account = Array.isArray(data) ? data[0] : data;
    return account
      ? reply([account.id, account.username, account.password, account.router_profile_name, account.enabled ? 'true' : 'false'].join('|'))
      : reply('NONE');
  }

  if (action === 'claim-pppoe-account-deletion') {
    const { data, error } = await service.rpc('claim_pppoe_account_deletion_sync');
    if (error) {
      console.error('Could not claim a PPPoE account removal.', error.message);
      return reply('SYNC_ERROR', 503);
    }
    const account = Array.isArray(data) ? data[0] : data;
    return account ? reply([account.id, account.username].join('|')) : reply('NONE');
  }

  if (action === 'pppoe-account-deleted') {
    const accountId = url.searchParams.get('account_id') ?? '';
    if (!/^[0-9a-f-]{36}$/i.test(accountId)) return reply('INVALID_ACCOUNT', 400);
    const { data, error } = await service.from('pppoe_accounts')
      .update({
        deleted_at: new Date().toISOString(),
        deletion_requested_at: null,
        password: crypto.randomUUID().replaceAll('-', '') + crypto.randomUUID().replaceAll('-', ''),
        sync_status: 'synced',
        claimed_at: null,
        last_error: null,
      })
      .eq('id', accountId)
      .eq('sync_status', 'provisioning')
      .not('deletion_requested_at', 'is', null)
      .is('deleted_at', null)
      .select('id')
      .maybeSingle();
    if (error) return reply('SYNC_ERROR', 503);
    if (data) return reply('OK');
    const { data: existing, error: lookupError } = await service.from('pppoe_accounts')
      .select('deleted_at,sync_status').eq('id', accountId).maybeSingle();
    if (lookupError) return reply('SYNC_ERROR', 503);
    return existing?.deleted_at && existing.sync_status === 'synced' ? reply('OK') : reply('NOT_READY', 409);
  }

  if (action === 'pppoe-account-delete-fail') {
    const accountId = url.searchParams.get('account_id') ?? '';
    if (!/^[0-9a-f-]{36}$/i.test(accountId)) return reply('INVALID_ACCOUNT', 400);
    const reason = url.searchParams.get('reason') ?? '';
    if (reason !== 'routeros_error') return reply('INVALID_REASON', 400);
    const { data, error } = await service.from('pppoe_accounts')
      .update({ sync_status: 'provisioning_failed', claimed_at: null, last_error: reason })
      .eq('id', accountId)
      .eq('sync_status', 'provisioning')
      .not('deletion_requested_at', 'is', null)
      .is('deleted_at', null)
      .select('id')
      .maybeSingle();
    if (error) return reply('SYNC_ERROR', 503);
    if (data) return reply('OK');
    const { data: existing, error: lookupError } = await service.from('pppoe_accounts')
      .select('sync_status,deletion_requested_at,deleted_at').eq('id', accountId).maybeSingle();
    if (lookupError) return reply('SYNC_ERROR', 503);
    return existing?.sync_status === 'provisioning_failed'
      && existing.deletion_requested_at
      && !existing.deleted_at
      ? reply('OK')
      : reply('NOT_READY', 409);
  }

  if (action === 'pppoe-account-ready' || action === 'pppoe-account-fail') {
    const accountId = url.searchParams.get('account_id') ?? '';
    if (!/^[0-9a-f-]{36}$/i.test(accountId)) return reply('INVALID_ACCOUNT', 400);
    if (action === 'pppoe-account-ready') {
      const { data, error } = await service.from('pppoe_accounts')
        .update({ sync_status: 'synced', claimed_at: null, last_error: null })
        .eq('id', accountId).eq('sync_status', 'provisioning').select('id').maybeSingle();
      if (error) return reply('SYNC_ERROR', 503);
      if (data) return reply('OK');
      const { data: existing, error: lookupError } = await service.from('pppoe_accounts')
        .select('sync_status').eq('id', accountId).maybeSingle();
      if (lookupError) return reply('SYNC_ERROR', 503);
      return existing?.sync_status === 'synced' ? reply('OK') : reply('NOT_READY', 409);
    }

    const reason = url.searchParams.get('reason') ?? '';
    if (!['user_error', 'routeros_error'].includes(reason)) return reply('INVALID_REASON', 400);
    const { data, error } = await service.from('pppoe_accounts')
      .update({ sync_status: 'provisioning_failed', claimed_at: null, last_error: reason })
      .eq('id', accountId).eq('sync_status', 'provisioning').select('id').maybeSingle();
    if (error) return reply('SYNC_ERROR', 503);
    if (data) return reply('OK');
    const { data: existing, error: lookupError } = await service.from('pppoe_accounts')
      .select('sync_status').eq('id', accountId).maybeSingle();
    if (lookupError) return reply('SYNC_ERROR', 503);
    return existing?.sync_status === 'provisioning_failed' ? reply('OK') : reply('NOT_READY', 409);
  }

  return reply('INVALID_ACTION', 400);
});

function constantTimeEqual(expected: string, supplied: string) {
  const expectedBytes = new TextEncoder().encode(expected);
  const suppliedBytes = new TextEncoder().encode(supplied);
  if (expectedBytes.length !== suppliedBytes.length) return false;
  let difference = 0;
  for (let index = 0; index < expectedBytes.length; index += 1) {
    difference |= expectedBytes[index] ^ suppliedBytes[index];
  }
  return difference === 0;
}

function normalizeMac(value: string) {
  const normalized = value.trim().replace(/-/g, ':').toLowerCase();
  return /^[0-9a-f]{2}(:[0-9a-f]{2}){5}$/.test(normalized) ? normalized : null;
}

function normalizeIpv4(value: string) {
  const parts = value.trim().split('.');
  if (parts.length !== 4 || parts.some((part) => !/^\d{1,3}$/.test(part) || Number(part) > 255)) return null;
  return parts.map((part) => String(Number(part))).join('.');
}

function reply(body: string, status = 200) {
  return new Response(body, { status, headers });
}
