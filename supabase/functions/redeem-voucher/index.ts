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
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const rateLimitSalt = Deno.env.get('VOUCHER_RATE_LIMIT_SALT');
  if (!projectUrl || !serviceKey || !rateLimitSalt) {
    return json({ error: 'Voucher service is not configured.' }, 503);
  }

  let code: string;
  try {
    const body = await request.json();
    code = typeof body?.code === 'string' ? body.code.trim().toUpperCase() : '';
  } catch {
    return json({ error: 'Invalid request body.' }, 400);
  }

  if (!/^WIFI-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(code)) {
    return json({ error: 'Voucher is invalid or unavailable.' }, 400);
  }

  const forwardedIp = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
    ?? request.headers.get('x-real-ip')
    ?? 'unknown';
  const hashBytes = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(`${rateLimitSalt}:${forwardedIp}`),
  );
  const ipHash = Array.from(new Uint8Array(hashBytes), (byte) => byte.toString(16).padStart(2, '0')).join('');
  const service = createClient(projectUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

  const { data: allowed, error: limitError } = await service.rpc('consume_voucher_redemption_attempt', {
    p_ip_hash: ipHash,
  });
  if (limitError) {
    console.error('Voucher rate limit check failed.', limitError.message);
    return json({ error: 'Voucher service is temporarily unavailable.' }, 503);
  }
  if (!allowed) return json({ error: 'Too many voucher attempts. Try again later.' }, 429);

  const { data, error } = await service.rpc('redeem_voucher', { p_code: code });
  if (error || !data?.length) {
    return json({ error: 'Voucher is invalid, expired, or fully redeemed.' }, 400);
  }
  return json(data[0], 200);
});

function json(body: Record<string, unknown>, status: number) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}
