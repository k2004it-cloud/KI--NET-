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
  if (!projectUrl || !anonKey || !serviceKey || !authorization) return json({ error: 'Sign in as an administrator first.' }, 401);

  const caller = createClient(projectUrl, anonKey, { auth: { persistSession: false }, global: { headers: { Authorization: authorization } } });
  const { data: authData, error: authError } = await caller.auth.getUser();
  if (authError || !authData.user) return json({ error: 'Administrator session is invalid.' }, 401);
  const service = createClient(projectUrl, serviceKey, { auth: { persistSession: false } });
  const { data: profile } = await service.from('profiles').select('role,must_change_password').eq('user_id', authData.user.id).maybeSingle();
  if (!['admin', 'superadmin'].includes(profile?.role ?? '') || profile?.must_change_password) return json({ error: 'Only an active administrator can revoke Wi-Fi access.' }, 403);

  let userId = '';
  try { userId = (await request.json())?.userId ?? ''; } catch { return json({ error: 'Invalid request body.' }, 400); }
  if (!/^[0-9a-f-]{36}$/i.test(userId)) return json({ error: 'Invalid managed account.' }, 400);
  const { data, error } = await service.from('managed_hotspot_access')
    .update({ status: 'revocation_pending', session_active: false, updated_at: new Date().toISOString() })
    .eq('user_id', userId).in('status', ['payment_confirmed', 'provisioning', 'provisioning_failed', 'activated'])
    .select('id').maybeSingle();
  if (error) return json({ error: 'Could not queue Wi-Fi access revocation.' }, 503);
  if (!data) return json({ error: 'This account has no active managed Wi-Fi grant.' }, 404);
  return json({ ok: true }, 200);
});

function json(body: Record<string, unknown>, status: number) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
}
