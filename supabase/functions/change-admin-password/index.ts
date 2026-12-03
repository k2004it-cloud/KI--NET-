import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

Deno.serve(async (request: Request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (request.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);

  const projectUrl = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const authorization = request.headers.get('Authorization');
  if (!projectUrl || !anonKey || !serviceKey) return json({ error: 'Password service is not configured.' }, 503);
  if (!authorization) return json({ error: 'Sign in before changing your password.' }, 401);

  const caller = createClient(projectUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: authorization } },
  });
  const { data: callerData, error: callerError } = await caller.auth.getUser();
  if (callerError || !callerData.user) return json({ error: 'Your session is invalid.' }, 401);

  let password: string;
  try {
    const body = await request.json();
    password = typeof body?.password === 'string' ? body.password : '';
  } catch {
    return json({ error: 'Invalid request body.' }, 400);
  }
  if (password.length < 12 || password.length > 72) {
    return json({ error: 'Password must contain 12-72 characters.' }, 400);
  }

  const service = createClient(projectUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: profile, error: profileError } = await service
    .from('profiles').select('role,must_change_password').eq('user_id', callerData.user.id).maybeSingle();
  if (profileError || !['staff', 'admin', 'superadmin'].includes(profile?.role ?? '')) {
    return json({ error: 'Only an administrator can change an administrator password here.' }, 403);
  }

  const { error: passwordError } = await service.auth.admin.updateUserById(callerData.user.id, { password });
  if (passwordError) return json({ error: 'Password could not be changed.' }, 400);
  const { error: updateError } = await service.from('profiles')
    .update({ must_change_password: false }).eq('user_id', callerData.user.id);
  if (updateError) return json({ error: 'Password changed, but account activation did not finish. Please contact your superadmin.' }, 500);

  const { error: auditError } = await service.from('admin_audit_log').insert({
    actor_user_id: callerData.user.id,
    action: 'admin_password_changed',
    target_user_id: callerData.user.id,
    details: { role: profile.role },
  });
  if (auditError) console.error('Administrator password change audit entry failed.', auditError.message);
  return json({ ok: true }, 200);
});

function json(body: Record<string, unknown>, status: number) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}
