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
  if (profileError || !['admin', 'superadmin'].includes(callerProfile?.role ?? '') || callerProfile.must_change_password) {
    return json({ error: 'Only an active administrator can create managed customer accounts.' }, 403);
  }

  let username: string;
  let password: string;
  let customerName: string;
  let phoneNumber: string;
  let customerReference: string;
  try {
    const body = await request.json();
    username = typeof body?.username === 'string' ? body.username.trim().toLowerCase() : '';
    password = typeof body?.password === 'string' ? body.password : '';
    customerName = typeof body?.customerName === 'string' ? body.customerName.trim() : '';
    phoneNumber = typeof body?.phoneNumber === 'string' ? body.phoneNumber.trim() : '';
    customerReference = typeof body?.customerReference === 'string' ? body.customerReference.trim() : '';
  } catch {
    return json({ error: 'Invalid request body.' }, 400);
  }

  if (!/^[a-z0-9][a-z0-9._-]{2,29}$/.test(username)) {
    return json({ error: 'Username must be 3-30 characters and use letters, numbers, dots, underscores, or hyphens.' }, 400);
  }
  if (password.length < 8 || password.length > 72) {
    return json({ error: 'Password must contain 8-72 characters.' }, 400);
  }
  if (phoneNumber && !/^(\+254|0)[17][0-9]{8}$/.test(phoneNumber.replace(/\s/g, ''))) {
    return json({ error: 'Enter a valid Kenyan contact number.' }, 400);
  }

  if (customerReference) {
    const { data: existingReference } = await service.from('profiles')
      .select('user_id')
      .eq('customer_reference', customerReference)
      .limit(1)
      .maybeSingle();
    if (existingReference) return json({ error: 'This customer reference is already in use.' }, 409);
  }

  const email = `${username}@customers.k-net.invalid`;
  const { data: created, error: createError } = await service.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { username, account_type: 'managed' },
  });
  if (createError || !created.user) {
    const message = createError?.message.toLowerCase().includes('already')
      ? 'That username is already taken.'
      : 'Could not create this customer account.';
    return json({ error: message }, 400);
  }

  const { data: account, error: updateError } = await service
    .from('profiles')
    .update({
      username,
      account_type: 'managed',
      role: 'customer',
      customer_name: customerName || null,
      phone_number: phoneNumber || null,
      customer_reference: customerReference || null,
      account_status: 'active',
      assigned_package: '10 Mbps Managed Wi-Fi',
      must_change_password: true,
    })
    .eq('user_id', created.user.id)
    .select('user_id,username,account_type,role,created_at')
    .single();

  if (updateError || !account) {
    await service.auth.admin.deleteUser(created.user.id);
    console.error('Could not finish managed account setup.', updateError?.message);
    return json({ error: 'Could not finish setting up the customer account.' }, 500);
  }

  const { error: accessError } = await service.from('managed_hotspot_access').insert({
    user_id: created.user.id,
    username: `mc${created.user.id.replaceAll('-', '')}`,
    password: randomPassword(),
    rate_limit: '10M/10M',
    device_limit: 1,
  });
  if (accessError) {
    await service.auth.admin.deleteUser(created.user.id);
    console.error('Could not queue managed HotSpot access.', accessError.message);
    return json({ error: 'Could not set up this customer’s Wi-Fi access.' }, 500);
  }

  await service.from('admin_audit_log').insert({
    actor_user_id: callerData.user.id,
    action: 'managed_customer_created',
    target_user_id: created.user.id,
    details: {
      username,
      customer_name: customerName || null,
      customer_reference: customerReference || null,
    },
  });

  return json(account, 201);
});

function randomPassword() {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function json(body: Record<string, unknown>, status: number) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}
