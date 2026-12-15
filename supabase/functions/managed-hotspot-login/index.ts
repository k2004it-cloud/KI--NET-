import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

Deno.serve(async (request: Request) => {
  if (request.method === 'OPTIONS') return json({ ok: true }, 200);
  if (request.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);
  const projectUrl = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const authorization = request.headers.get('Authorization');
  if (!projectUrl || !anonKey || !serviceKey) return json({ error: 'Managed Wi-Fi access is not configured.' }, 503);
  if (!authorization) return json({ error: 'Sign in to your managed account first.' }, 401);

  const caller = createClient(projectUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: authorization } },
  });
  const { data: authData, error: authError } = await caller.auth.getUser();
  if (authError || !authData.user) return json({ error: 'Your customer session has expired. Sign in again.' }, 401);

  const service = createClient(projectUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: profile } = await service.from('profiles').select('role,account_type')
    .eq('user_id', authData.user.id).maybeSingle();
  if (profile?.role !== 'customer' || profile.account_type !== 'managed') return json({ error: 'Managed customer account required.' }, 403);

  const { data: access, error } = await service.from('managed_hotspot_access')
    .select('username,password,status,router_user_ready_at,rate_limit')
    .eq('user_id', authData.user.id).maybeSingle();
  if (error) {
    console.error('Could not load managed Wi-Fi access.', error.message);
    return json({ error: 'Could not check Wi-Fi access. Please try again.' }, 503);
  }
  if (!access || ['revocation_pending', 'revoked'].includes(access.status)) return json({ error: 'Wi-Fi access is disabled. Contact K NET support.' }, 403);
  if (!access.router_user_ready_at || !['provisioning', 'activated'].includes(access.status)) {
    return json({ pending: true }, 200);
  }
  return json({ username: access.username, password: access.password, rateLimit: access.rate_limit }, 200);
});

function json(body: Record<string, unknown>, status: number) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}
