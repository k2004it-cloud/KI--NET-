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
  if (!['list', 'revoke', 'restore', 'delete', 'update', 'reset-password', 'suspend', 'reactivate'].includes(action)) {
    return json({ error: 'Unsupported managed account action.' }, 400);
  }

  if (action === 'list') {
    const { data: profiles, error: profilesError } = await service.from('profiles')
      .select('user_id,username,customer_name,phone_number,customer_reference,account_status,assigned_package,created_at')
      .eq('role', 'customer')
      .eq('account_type', 'managed')
      .order('created_at', { ascending: false });
    if (profilesError) {
      console.error('Could not load managed customer accounts.', profilesError.message);
      return json({ error: 'Managed customer accounts could not be loaded.' }, 503);
    }
    if (!profiles?.length) return json({ accounts: [] }, 200);

    const { data: accessRows, error: accessError } = await service.from('managed_hotspot_access')
      .select('user_id,status,delete_requested,session_checked_at')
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
          customer_name: profile.customer_name,
          phone_number: profile.phone_number,
          customer_reference: profile.customer_reference,
          account_status: profile.account_status ?? 'active',
          assigned_package: profile.assigned_package ?? '10 Mbps Managed Wi-Fi',
          last_activity: access?.session_checked_at ?? null,
          session_checked_at: access?.session_checked_at ?? null,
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

  if (action === 'update') {
    const update: Record<string, unknown> = {};
    if (typeof body.customerName === 'string') update.customer_name = body.customerName.trim() || null;
    if (typeof body.phoneNumber === 'string') update.phone_number = body.phoneNumber.trim() || null;
    if (typeof body.customerReference === 'string') update.customer_reference = body.customerReference.trim() || null;
    if (typeof body.assignedPackage === 'string') update.assigned_package = body.assignedPackage.trim() || '10 Mbps Managed Wi-Fi';
    const { error: updateError } = await service.from('profiles').update(update).eq('user_id', userId);
    if (updateError) return json({ error: 'Customer information could not be updated.' }, 409);
    await service.from('admin_audit_log').insert({
      actor_user_id: callerData.user.id,
      action: 'managed_customer_updated',
      target_user_id: userId,
      details: update,
    });
    return json({ ok: true }, 200);
  }

  if (action === 'reset-password') {
    const password = typeof body.password === 'string' ? body.password : '';
    if (password.length < 12 || password.length > 72) return json({ error: 'Temporary password must contain 12-72 characters.' }, 400);
    const { error: resetError } = await service.auth.admin.updateUserById(userId, {
      password,
      user_metadata: { account_type: 'managed', password_reset_by_admin: true },
    });
    if (resetError) return json({ error: 'The customer password could not be reset.' }, 503);
    await service.from('profiles').update({ must_change_password: true }).eq('user_id', userId);
    await service.from('admin_audit_log').insert({
      actor_user_id: callerData.user.id,
      action: 'managed_customer_password_reset',
      target_user_id: userId,
      details: { temporary_password_issued: true },
    });
    return json({ ok: true }, 200);
  }

  if (action === 'suspend') {
    await service.from('profiles').update({ account_status: 'suspended' }).eq('user_id', userId);
    if (!['revocation_pending', 'revoked'].includes(access.status)) {
      await service.from('managed_hotspot_access')
        .update({ status: 'revocation_pending', session_active: false, updated_at: new Date().toISOString() })
        .eq('id', access.id)
        .in('status', revocableStatuses);
    }
    await service.from('admin_audit_log').insert({
      actor_user_id: callerData.user.id,
      action: 'managed_customer_suspended',
      target_user_id: userId,
      details: { wifi_revocation_queued: true },
    });
    return json({ ok: true, status: 'suspended' }, 200);
  }

  if (action === 'reactivate') {
    await service.from('profiles').update({ account_status: 'active' }).eq('user_id', userId);
    await service.from('managed_hotspot_access').update({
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
    }).eq('id', access.id);
    await service.from('admin_audit_log').insert({
      actor_user_id: callerData.user.id,
      action: 'managed_customer_reactivated',
      target_user_id: userId,
      details: { wifi_restoration_queued: true },
    });
    return json({ ok: true, status: 'payment_confirmed' }, 200);
  }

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
    await service.from('admin_audit_log').insert({
      actor_user_id: callerData.user.id,
      action: 'managed_customer_wifi_revoked',
      target_user_id: userId,
      details: { status: data.status },
    });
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
    await service.from('admin_audit_log').insert({
      actor_user_id: callerData.user.id,
      action: 'managed_customer_wifi_restored',
      target_user_id: userId,
      details: { status: data.status },
    });
    return json({ ok: true, status: data.status }, 200);
  }

  if (access.status === 'revoked') {
    const { error } = await service.auth.admin.deleteUser(userId);
    if (error) {
      console.error('Could not delete revoked managed customer account.', error.message);
      return json({ error: 'Wi-Fi is revoked, but the account could not be deleted.' }, 503);
    }
    await service.from('admin_audit_log').insert({
      actor_user_id: callerData.user.id,
      action: 'managed_customer_deleted',
      target_user_id: userId,
      details: { deleted: true },
    });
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
  await service.from('admin_audit_log').insert({
    actor_user_id: callerData.user.id,
    action: 'managed_customer_deleted',
    target_user_id: userId,
    details: { deletionPending: true, wifi_status: data.status },
  });
  return json({ ok: true, deletionPending: true }, 200);
});

function json(body: Record<string, unknown>, status: number) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}
