import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const revocableStatuses = ['payment_confirmed', 'provisioning', 'provisioning_failed', 'activated'];

Deno.serve(async (request: Request) => {
  if (request.method === 'OPTIONS') return json({ ok: true }, 200);
  if (request.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);

  const projectUrl = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!projectUrl || !anonKey || !serviceKey) return json({ error: 'Account service is not configured.' }, 503);

  const authorization = request.headers.get('Authorization');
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
  if (profileError) {
    console.error('Could not verify managed-account administrator.', profileError.message);
    return json({ error: 'Administrator access could not be verified.' }, 503);
  }
  if (!['admin', 'superadmin'].includes(callerProfile?.role ?? '') || callerProfile?.must_change_password) {
    return json({ error: 'Only an active administrator can manage customer Wi-Fi access.' }, 403);
  }

  let body: Record<string, unknown>;
  try {
    const parsed: unknown = await request.json();
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return json({ error: 'Invalid request body.' }, 400);
    body = parsed as Record<string, unknown>;
  } catch {
    return json({ error: 'Invalid request body.' }, 400);
  }

  const action = typeof body.action === 'string' ? body.action : 'revoke';
  if (!['list', 'revoke', 'restore', 'delete'].includes(action)) {
    return json({ error: 'Unsupported managed account action.' }, 400);
  }

  if (action === 'list') {
    const { data: profiles, error: profilesError } = await service.from('profiles')
      .select('user_id,username,created_at')
      .eq('role', 'customer')
      .eq('account_type', 'managed')
      .order('created_at', { ascending: false });
    if (profilesError) {
      console.error('Could not load managed customer accounts.', profilesError.message);
      return json({ error: 'Managed customer accounts could not be loaded.' }, 503);
    }
    if (!profiles?.length) return json({ accounts: [] }, 200);

    const { data: accessRows, error: accessError } = await service.from('managed_hotspot_access')
      .select('user_id,status,delete_requested')
      .in('user_id', profiles.map((profile) => profile.user_id));
    if (accessError) {
      console.error('Could not load managed Wi-Fi account states.', accessError.message);
      return json({ error: 'Managed Wi-Fi account states could not be loaded.' }, 503);
    }

    const accessByUserId = new Map((accessRows ?? []).map((access) => [access.user_id, access]));
    return json({
      accounts: profiles.map((profile) => {
        const access = accessByUserId.get(profile.user_id);
        return {
          user_id: profile.user_id,
          username: profile.username,
          created_at: profile.created_at,
          access_status: access?.status ?? 'missing',
          delete_requested: access?.delete_requested ?? false,
        };
      }),
    }, 200);
  }

  const userId = typeof body.userId === 'string' ? body.userId : '';
  if (!/^[0-9a-f-]{36}$/i.test(userId)) return json({ error: 'Invalid managed account.' }, 400);

  const { data: customer, error: customerError } = await service.from('profiles')
    .select('user_id')
    .eq('user_id', userId)
    .eq('role', 'customer')
    .eq('account_type', 'managed')
    .maybeSingle();
  if (customerError) {
    console.error('Could not verify managed customer account.', customerError.message);
    return json({ error: 'Managed customer account could not be verified.' }, 503);
  }
  if (!customer) return json({ error: 'Managed customer account was not found.' }, 404);

  const { data: access, error: accessError } = await service.from('managed_hotspot_access')
    .select('id,status,delete_requested')
    .eq('user_id', userId)
    .maybeSingle();
  if (accessError) {
    console.error('Could not load managed Wi-Fi access state.', accessError.message);
    return json({ error: 'Managed Wi-Fi access could not be loaded.' }, 503);
  }
  if (!access) return json({ error: 'This account has no managed Wi-Fi grant to change.' }, 404);

  if (action === 'revoke') {
    if (access.delete_requested) return json({ error: 'This account is already queued for deletion.' }, 409);
    if (access.status === 'revocation_pending') return json({ ok: true, status: access.status }, 200);
    if (!revocableStatuses.includes(access.status)) {
      return json({ error: 'This account does not currently have Wi-Fi access to revoke.' }, 409);
    }

    const { data, error } = await service.from('managed_hotspot_access')
      .update({ status: 'revocation_pending', session_active: false, updated_at: new Date().toISOString() })
      .eq('id', access.id)
      .in('status', revocableStatuses)
      .select('status')
      .maybeSingle();
    if (error) {
      console.error('Could not queue managed Wi-Fi revocation.', error.message);
      return json({ error: 'Could not queue Wi-Fi access revocation.' }, 503);
    }
    if (!data) return json({ error: 'Wi-Fi access changed before it could be revoked. Refresh and try again.' }, 409);
    return json({ ok: true, status: data.status }, 200);
  }

  if (action === 'restore') {
    if (access.delete_requested) return json({ error: 'Deletion is already queued and cannot be restored.' }, 409);
    if (!['revocation_pending', 'revoked'].includes(access.status)) {
      return json({ error: 'This account’s Wi-Fi access is not revoked.' }, 409);
    }

    const { data, error } = await service.from('managed_hotspot_access')
      .update({
        status: 'payment_confirmed',
        router_user_ready_at: null,
        claimed_at: null,
        attempt_count: 0,
        last_error: null,
        active_mac: null,
        active_ip: null,
        session_active: false,
        session_checked_at: null,
        updated_at: new Date().toISOString(),
      })
      .eq('id', access.id)
      .in('status', ['revocation_pending', 'revoked'])
      .select('status')
      .maybeSingle();
    if (error) {
      console.error('Could not queue managed Wi-Fi restoration.', error.message);
      return json({ error: 'Could not queue Wi-Fi restoration.' }, 503);
    }
    if (!data) return json({ error: 'Wi-Fi access changed before it could be restored. Refresh and try again.' }, 409);
    return json({ ok: true, status: data.status }, 200);
  }

  if (access.status === 'revoked') {
    const { error } = await service.auth.admin.deleteUser(userId);
    if (error) {
      console.error('Could not delete revoked managed customer account.', error.message);
      return json({ error: 'Wi-Fi is revoked, but the account could not be deleted.' }, 503);
    }
    return json({ ok: true, deleted: true }, 200);
  }
  if (access.delete_requested) return json({ ok: true, deletionPending: true }, 200);

  const { data, error } = await service.from('managed_hotspot_access')
    .update({
      status: 'revocation_pending',
      delete_requested: true,
      session_active: false,
      updated_at: new Date().toISOString(),
    })
    .eq('id', access.id)
    .neq('status', 'revoked')
    .select('status,delete_requested')
    .maybeSingle();
  if (error) {
    console.error('Could not queue managed account deletion.', error.message);
    return json({ error: 'Could not queue account deletion.' }, 503);
  }
  if (!data) return json({ error: 'Account state changed before deletion could be queued. Refresh and try again.' }, 409);
  return json({ ok: true, deletionPending: true }, 200);
});

function json(body: Record<string, unknown>, status: number) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}
