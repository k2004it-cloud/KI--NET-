import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

type Action = 'list' | 'create' | 'create-superadmin' | 'reset-password';

Deno.serve(async (request: Request) => {
  if (request.method === 'OPTIONS') return json({ ok: true }, 200);
  if (request.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);

  const projectUrl = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const authorization = request.headers.get('Authorization');
  if (!projectUrl || !anonKey || !serviceKey) return json({ error: 'Admin account service is not configured.' }, 503);
  if (!authorization) return json({ error: 'Sign in as a superadmin first.' }, 401);

  const caller = createClient(projectUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: authorization } },
  });
  const { data: callerData, error: callerError } = await caller.auth.getUser();
  if (callerError || !callerData.user) return json({ error: 'Superadmin session is invalid.' }, 401);

  const service = createClient(projectUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: callerProfile, error: profileError } = await service
    .from('profiles').select('role,must_change_password').eq('user_id', callerData.user.id).maybeSingle();
  if (profileError || callerProfile?.role !== 'superadmin' || callerProfile.must_change_password) {
    return json({ error: 'Only an authenticated superadmin can maintain administrator accounts.' }, 403);
  }

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Invalid request body.' }, 400);
  }

  const action = body.action as Action;
  if (action === 'list') {
    const { data, error } = await service
      .from('profiles')
      .select('user_id,username,role,created_at,must_change_password')
      .in('role', ['admin', 'superadmin'])
      .order('created_at', { ascending: false })
      .limit(200);
    if (error) return json({ error: 'Administrator list could not be loaded.' }, 500);
    return json({ accounts: data ?? [] }, 200);
  }

  if (action === 'create' || action === 'create-superadmin') {
    const role = action === 'create-superadmin' ? 'superadmin' : 'admin';
    const username = typeof body.username === 'string' ? body.username.trim().toLowerCase() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    if (!/^[a-z0-9][a-z0-9._-]{2,29}$/.test(username)) {
      return json({ error: 'Username must be 3-30 characters and use letters, numbers, dots, underscores, or hyphens.' }, 400);
    }
    if (password.length < 12 || password.length > 72) {
      return json({ error: 'Temporary password must contain 12-72 characters.' }, 400);
    }

    const email = `${username}@staff.k-net.invalid`;
    const { data: created, error: createError } = await service.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { username, account_type: 'staff' },
    });
    if (createError || !created.user) {
      const message = createError?.message.toLowerCase().includes('already')
        ? 'That username is already taken.'
        : 'Administrator account could not be created.';
      return json({ error: message }, 400);
    }

    const { data: account, error: updateError } = await service
      .from('profiles')
      .update({ username, account_type: 'standard', role, must_change_password: true })
      .eq('user_id', created.user.id)
      .select('user_id,username,role,created_at,must_change_password')
      .single();
    if (updateError || !account) {
      await service.auth.admin.deleteUser(created.user.id);
      console.error('Could not finish administrator account setup.', updateError?.message);
      return json({ error: 'Administrator account setup did not finish.' }, 500);
    }

    const { error: auditError } = await service.from('admin_audit_log').insert({
      actor_user_id: callerData.user.id,
      action: role === 'superadmin' ? 'superadmin_created' : 'admin_created',
      target_user_id: created.user.id,
      details: { username, role },
    });
    if (auditError) console.error('Administrator creation audit entry failed.', auditError.message);
    return json({ account }, 201);
  }

  if (action === 'reset-password') {
    const targetUserId = typeof body.userId === 'string' ? body.userId : '';
    const password = typeof body.password === 'string' ? body.password : '';
    if (!/^[0-9a-f-]{36}$/i.test(targetUserId)) return json({ error: 'Administrator account was not found.' }, 404);
    if (password.length < 12 || password.length > 72) {
      return json({ error: 'Temporary password must contain 12-72 characters.' }, 400);
    }

    const { data: target, error: targetError } = await service
      .from('profiles').select('user_id,username,must_change_password').eq('user_id', targetUserId).in('role', ['admin', 'superadmin']).maybeSingle();
    if (targetError || !target) return json({ error: 'Administrator account was not found.' }, 404);

    const { error: profileUpdateError } = await service.from('profiles')
      .update({ must_change_password: true }).eq('user_id', targetUserId);
    if (profileUpdateError) return json({ error: 'Administrator password could not be prepared for reset.' }, 500);

    const { error: passwordError } = await service.auth.admin.updateUserById(targetUserId, { password });
    if (passwordError) {
      const { error: rollbackError } = await service.from('profiles')
        .update({ must_change_password: target.must_change_password }).eq('user_id', targetUserId);
      if (rollbackError) console.error('Password reset flag rollback failed.', rollbackError.message);
      return json({ error: 'Administrator password could not be reset.' }, 500);
    }

    const { error: auditError } = await service.from('admin_audit_log').insert({
      actor_user_id: callerData.user.id,
      action: 'admin_password_reset',
      target_user_id: targetUserId,
      details: { username: target.username },
    });
    if (auditError) console.error('Administrator password reset audit entry failed.', auditError.message);
    return json({ ok: true, username: target.username }, 200);
  }

  return json({ error: 'Unsupported administrator action.' }, 400);
});

function json(body: Record<string, unknown>, status: number) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}
