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

  if (action === 'claim') {
    const { data, error } = await service.from('hotspot_access')
      .select('transaction_id,username,password,duration_hours,device_limit,rate_limit')
      .eq('status', 'pending')
      .order('created_at', { ascending: true })
      .limit(1)
      .maybeSingle();
    if (error) {
      console.error('Could not read pending HotSpot activations.', error.message);
      return reply('SYNC_ERROR', 503);
    }
    if (!data) return reply('NONE');

    return reply([
      data.transaction_id,
      data.username,
      data.password,
      `${data.duration_hours}h`,
      data.device_limit,
      data.rate_limit,
    ].join('|'));
  }

  if (action === 'complete') {
    const activationId = url.searchParams.get('activation_id') ?? '';
    if (!/^[0-9a-f-]{36}$/i.test(activationId)) return reply('INVALID_ACTIVATION', 400);

    const { data, error } = await service.from('hotspot_access')
      .update({ status: 'active', activated_at: new Date().toISOString() })
      .eq('transaction_id', activationId)
      .eq('status', 'pending')
      .select('transaction_id')
      .maybeSingle();
    if (error) {
      console.error('Could not acknowledge HotSpot activation.', error.message);
      return reply('SYNC_ERROR', 503);
    }
    if (data) return reply('OK');

    const { data: existing, error: lookupError } = await service.from('hotspot_access')
      .select('status')
      .eq('transaction_id', activationId)
      .maybeSingle();
    if (lookupError) {
      console.error('Could not verify HotSpot activation acknowledgement.', lookupError.message);
      return reply('SYNC_ERROR', 503);
    }
    return existing?.status === 'active' ? reply('OK') : reply('NOT_FOUND', 404);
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

function reply(body: string, status = 200) {
  return new Response(body, { status, headers });
}
