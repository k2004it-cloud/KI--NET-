import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Content-Type': 'application/json',
};

type JsonRecord = Record<string, unknown>;

Deno.serve(async (request: Request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (request.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);

  const projectUrl = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!projectUrl || !serviceKey) return json({ error: 'Payment service is not configured.' }, 503);

  const service = createClient(projectUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const callbackToken = new URL(request.url).searchParams.get('callback_token');
  if (callbackToken) return handleCallback(request, service, callbackToken);

  let body: JsonRecord;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Invalid request body.' }, 400);
  }

  if (body.action === 'status') return handleStatus(service, body);
  if (body.action === 'reconnect-phone') return reconnectByPhone(request, service, serviceKey, body);
  return startStkPush(request, service, projectUrl, serviceKey, body);
});

async function reconnectByPhone(request: Request, service: ReturnType<typeof createClient>, serviceKey: string, body: JsonRecord) {
  const phone = normalizePhone(typeof body.phone === 'string' ? body.phone : '');
  const clientMac = normalizeMac(typeof body.clientMac === 'string' ? body.clientMac : '');
  if (!phone || !clientMac) {
    return json({ error: 'Enter the M-Pesa number and open this page from the Wi-Fi portal on the device you want to connect.' }, 400);
  }

  const originIp = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
    ?? request.headers.get('x-real-ip')
    ?? 'unknown';
  const ipHash = await sha256(`${serviceKey}:phone-reconnect:${originIp}`);
  const { data: allowed, error: limitError } = await service.rpc('consume_voucher_redemption_attempt', { p_ip_hash: ipHash });
  if (limitError) {
    console.error('Phone reconnect rate limit check failed.', limitError.message);
    return json({ error: 'Reconnect service is temporarily unavailable.' }, 503);
  }
  if (!allowed) return json({ error: 'Too many reconnect attempts. Please try again in 15 minutes.' }, 429);

  const { data: transaction, error } = await service.from('transactions')
    .select('receipt_code')
    .eq('phone_number', `+${phone}`)
    .eq('hotspot_client_mac', clientMac)
    .in('status', ['completed', 'processing'])
    .order('confirmed_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) {
    console.error('Phone reconnect lookup failed.', error.message);
    return json({ error: 'Reconnect service is temporarily unavailable.' }, 503);
  }
  if (!transaction) return json({ error: 'No completed purchase for this number was found on this device. Use the payment reference or connect on the device used to pay.' }, 404);
  return handleStatus(service, { receiptCode: transaction.receipt_code });
}

async function startStkPush(request: Request, service: ReturnType<typeof createClient>, projectUrl: string, serviceKey: string, body: JsonRecord) {
  const consumerKey = Deno.env.get('MPESA_CONSUMER_KEY');
  const consumerSecret = Deno.env.get('MPESA_CONSUMER_SECRET');
  const shortcode = Deno.env.get('MPESA_SHORTCODE');
  const partyB = Deno.env.get('MPESA_PARTY_B')?.trim();
  const passkey = Deno.env.get('MPESA_PASSKEY');
  const environment = Deno.env.get('MPESA_ENVIRONMENT')?.trim().toLowerCase();
  const apiHost = environment === 'sandbox'
    ? 'https://sandbox.safaricom.co.ke'
    : environment === 'production'
      ? 'https://api.safaricom.co.ke'
      : null;
  const shortcodeType = Deno.env.get('MPESA_SHORTCODE_TYPE')?.trim().toLowerCase();
  const transactionType = shortcodeType === 'paybill'
    ? 'CustomerPayBillOnline'
    : shortcodeType === 'till'
      ? 'CustomerBuyGoodsOnline'
      : environment === 'sandbox' && !shortcodeType
        ? 'CustomerPayBillOnline'
        : null;
  if (!apiHost) {
    return json({ error: 'Set MPESA_ENVIRONMENT to sandbox or production.' }, 503);
  }
  if (!transactionType) {
    return json({ error: 'Set MPESA_SHORTCODE_TYPE to paybill or till.' }, 503);
  }
  if (!consumerKey || !consumerSecret || !shortcode || !passkey) {
    return json({ error: 'M-Pesa service is not fully configured.' }, 503);
  }
  if (!partyB) {
    return json({ error: 'Set MPESA_PARTY_B to the PartyB value registered for this shortcode.' }, 503);
  }

  const planId = typeof body.planId === 'string' ? body.planId.trim() : '';
  const phone = normalizePhone(typeof body.phone === 'string' ? body.phone : '');
  const rawClientMac = typeof body.clientMac === 'string' ? body.clientMac : '';
  const clientMac = normalizeMac(rawClientMac);
  const clientIp = normalizeIpv4(typeof body.clientIp === 'string' ? body.clientIp : '');
  if (!/^[A-Za-z0-9_-]{1,40}$/.test(planId) || !phone) {
    return json({ error: 'Choose a valid package and enter a valid Kenyan M-Pesa number.' }, 400);
  }
  if (rawClientMac && !clientMac) {
    return json({ error: 'The HotSpot device address is invalid. Reopen the Wi-Fi portal and try again.' }, 400);
  }

  const originIp = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
    ?? request.headers.get('x-real-ip')
    ?? 'unknown';
  const ipHash = await sha256(`${serviceKey}:${originIp}`);
  const { data: allowed, error: limitError } = await service.rpc('consume_voucher_redemption_attempt', {
    p_ip_hash: ipHash,
  });
  if (limitError) {
    console.error('M-Pesa rate limit check failed.', limitError.message);
    return json({ error: 'Payment service is temporarily unavailable.' }, 503);
  }
  const phoneHash = await sha256(`${serviceKey}:${phone}`);
  const { data: phoneAllowed, error: phoneLimitError } = await service.rpc('consume_voucher_redemption_attempt', {
    p_ip_hash: phoneHash,
  });
  if (phoneLimitError) {
    console.error('M-Pesa phone rate limit check failed.', phoneLimitError.message);
    return json({ error: 'Payment service is temporarily unavailable.' }, 503);
  }
  if (!allowed || !phoneAllowed) return json({ error: 'Too many payment attempts. Please try again in 15 minutes.' }, 429);

  const { data: plan, error: planError } = await service
    .from('wifi_plans')
    .select('id,name,price_ksh,is_active,duration_hours,device_limit,downlink_mbps,uplink_mbps')
    .eq('id', planId)
    .eq('is_active', true)
    .maybeSingle();
  if (planError || !plan || !Number.isInteger(plan.price_ksh) || plan.price_ksh < 1) {
    return json({ error: 'That package is unavailable. Refresh the page and choose another.' }, 400);
  }

  const receiptCode = randomCode();
  const callbackToken = crypto.randomUUID().replaceAll('-', '') + crypto.randomUUID().replaceAll('-', '');
  const { data: transaction, error: insertError } = await service
    .from('transactions')
    .insert({
      receipt_code: receiptCode,
      phone_number: `+${phone}`,
      subscriber_name: 'Hotspot customer',
      plan_id: plan.id,
      plan_name: plan.name,
      amount_ksh: plan.price_ksh,
      plan_duration_hours: plan.duration_hours,
      plan_device_limit: plan.device_limit,
      plan_downlink_mbps: plan.downlink_mbps,
      plan_uplink_mbps: plan.uplink_mbps,
      status: 'processing',
      callback_token: callbackToken,
      hotspot_client_mac: clientMac,
      hotspot_client_ip: clientIp,
    })
    .select('id')
    .single();
  if (insertError || !transaction) {
    console.error('Could not create M-Pesa transaction.', insertError?.message);
    return json({ error: 'Could not start payment. Please try again.' }, 503);
  }

  try {
    const authResponse = await fetch(`${apiHost}/oauth/v1/generate?grant_type=client_credentials`, {
      headers: { Authorization: `Basic ${btoa(`${consumerKey}:${consumerSecret}`)}` },
    });
    const authData = await authResponse.json();
    if (!authResponse.ok || typeof authData.access_token !== 'string') {
      throw new Error('Daraja authorization failed.');
    }

    const timestamp = mpesaTimestamp();
    const callbackUrl = new URL(`${projectUrl.replace(/\/+$/, '')}/functions/v1/mpesa-stk-push`);
    callbackUrl.searchParams.set('callback_token', callbackToken);
    const stkResponse = await fetch(`${apiHost}/mpesa/stkpush/v1/processrequest`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${authData.access_token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        BusinessShortCode: shortcode,
        Password: btoa(`${shortcode}${passkey}${timestamp}`),
        Timestamp: timestamp,
        TransactionType: transactionType,
        Amount: plan.price_ksh,
        PartyA: phone,
        PartyB: partyB,
        PhoneNumber: phone,
        CallBackURL: callbackUrl.toString(),
        AccountReference: receiptCode,
        TransactionDesc: `${plan.name} Wi-Fi package`,
      }),
    });
    const stkData = await stkResponse.json();
    if (!stkResponse.ok || String(stkData.ResponseCode) !== '0' || typeof stkData.CheckoutRequestID !== 'string') {
      const safeMessage = typeof stkData.errorMessage === 'string' ? stkData.errorMessage : 'Daraja rejected the payment request.';
      await service.from('transactions').update({ status: 'failed' }).eq('id', transaction.id).eq('status', 'processing');
      return json({ error: safeMessage.slice(0, 180) }, 502);
    }

    const { error: updateError } = await service.from('transactions')
      .update({ provider_checkout_id: stkData.CheckoutRequestID })
      .eq('id', transaction.id);
    if (updateError) {
      console.error('Could not save Daraja checkout reference.', updateError.message);
      return json({ error: 'Payment request started, but its reference could not be saved. Contact support before retrying.' }, 503);
    }

    return json({
      receiptCode,
      status: 'processing',
      message: 'Payment request sent. Check your phone and approve it using your M-Pesa PIN.',
    }, 200);
  } catch (error) {
    await service.from('transactions').update({ status: 'failed' }).eq('id', transaction.id).eq('status', 'processing');
    console.error('M-Pesa STK request failed.', error instanceof Error ? error.message : 'Unknown error');
    return json({ error: 'Could not send the M-Pesa request. Please try again.' }, 502);
  }
}

async function handleCallback(request: Request, service: ReturnType<typeof createClient>, token: string) {
  let body: JsonRecord;
  try {
    body = await request.json();
  } catch {
    return json({ ResultCode: 1, ResultDesc: 'Invalid callback body.' }, 400);
  }
  const stk = (body?.Body as JsonRecord | undefined)?.stkCallback as JsonRecord | undefined;
  const checkoutId = typeof stk?.CheckoutRequestID === 'string' ? stk.CheckoutRequestID : '';
  const resultCode = Number(stk?.ResultCode);
  if (!checkoutId || !Number.isInteger(resultCode)) return json({ ResultCode: 1, ResultDesc: 'Invalid callback.' }, 400);

  const { data: transaction, error } = await service.from('transactions')
    .select('id,status,provider_checkout_id,provider_receipt_number,amount_ksh,phone_number')
    .eq('callback_token', token)
    .maybeSingle();
  if (error || !transaction || (transaction.provider_checkout_id && transaction.provider_checkout_id !== checkoutId)) {
    return json({ ResultCode: 1, ResultDesc: 'Transaction not found.' }, 404);
  }
  if (transaction.status === 'failed') return json({ ResultCode: 0, ResultDesc: 'Callback already handled.' }, 200);

  if (resultCode !== 0) {
    const resultDescription = typeof stk?.ResultDesc === 'string'
      ? stk.ResultDesc.replace(/\+?\d[\d\s-]{6,}\d/g, '[redacted]').replace(/[\r\n\t]+/g, ' ').slice(0, 160)
      : '';
    console.warn('M-Pesa callback reported a failed payment.', { resultCode, resultDescription });
    await service.from('transactions').update({ status: 'failed' }).eq('id', transaction.id).eq('status', 'processing');
    return json({ ResultCode: 0, ResultDesc: 'Callback received.' }, 200);
  }

  const items = ((stk?.CallbackMetadata as JsonRecord | undefined)?.Item ?? []) as Array<{ Name?: string; Value?: unknown }>;
  const metadata = new Map(items.map((item) => [item.Name, item.Value]));
  const amount = Number(metadata.get('Amount'));
  const mpesaReceipt = String(metadata.get('MpesaReceiptNumber') ?? '').trim();
  const callbackPhone = normalizePhone(String(metadata.get('PhoneNumber') ?? ''));
  if (amount !== transaction.amount_ksh || callbackPhone !== normalizePhone(transaction.phone_number) || !/^[A-Z0-9]{8,16}$/.test(mpesaReceipt)) {
    console.error('M-Pesa callback did not match the pending transaction.');
    return json({ ResultCode: 1, ResultDesc: 'Callback details did not match.' }, 400);
  }

  if (transaction.status === 'completed') {
    const { data: updated, error: updateError } = await service.from('transactions').update({
      provider_receipt_number: mpesaReceipt,
    }).eq('id', transaction.id)
      .eq('status', 'completed')
      .is('provider_receipt_number', null)
      .select('id')
      .maybeSingle();
    if (updateError) {
      console.error('Could not save M-Pesa receipt for a previously confirmed payment.', updateError.message);
      return json({ ResultCode: 1, ResultDesc: 'Could not save payment receipt.' }, 500);
    }
    if (!updated) {
      const { data: latest, error: latestError } = await service.from('transactions')
        .select('provider_receipt_number')
        .eq('id', transaction.id)
        .maybeSingle();
      if (latestError || latest?.provider_receipt_number !== mpesaReceipt) {
        return json({ ResultCode: 1, ResultDesc: 'Payment receipt does not match the confirmed transaction.' }, 409);
      }
    }
    return json({ ResultCode: 0, ResultDesc: 'Callback received.' }, 200);
  }

  const { error: updateError } = await service.from('transactions').update({
    status: 'completed',
    provider_checkout_id: checkoutId,
    provider_receipt_number: mpesaReceipt,
    confirmed_at: new Date().toISOString(),
  }).eq('id', transaction.id).eq('status', 'processing');
  if (updateError) {
    console.error('Could not complete M-Pesa transaction.', updateError.message);
    return json({ ResultCode: 1, ResultDesc: 'Could not save payment result.' }, 500);
  }
  return json({ ResultCode: 0, ResultDesc: 'Callback received.' }, 200);
}

async function handleStatus(service: ReturnType<typeof createClient>, body: JsonRecord) {
  const receiptCode = typeof body.receiptCode === 'string' ? body.receiptCode.trim().toUpperCase() : '';
  if (!/^[A-Z0-9]{10}$/.test(receiptCode)) return json({ error: 'Payment reference is invalid.' }, 400);
  const { data, error } = await service.from('transactions')
    .select('id,receipt_code,status,provider_receipt_number,provider_checkout_id,plan_name,amount_ksh')
    .eq('receipt_code', receiptCode)
    .maybeSingle();
  if (error || !data) return json({ error: 'Payment was not found.' }, 404);

  let paymentConfirmation: 'confirmed' | 'pending' | 'failed' | 'unavailable' =
    data.status === 'completed' ? 'confirmed' : data.status === 'failed' ? 'failed' : 'pending';
  if (data.status === 'processing') {
    paymentConfirmation = typeof data.provider_checkout_id === 'string'
      ? await reconcileStkTransaction(service, data)
      : 'unavailable';
  }

  let refreshed = data;
  if (data.status === 'processing') {
    const { data: latest, error: refreshError } = await service.from('transactions')
      .select('id,receipt_code,status,provider_receipt_number,provider_checkout_id,plan_name,amount_ksh')
      .eq('receipt_code', receiptCode)
      .maybeSingle();
    if (!refreshError && latest) refreshed = latest;
  }

  let hotspotAccess: {
    status: 'pending' | 'payment_confirmed' | 'provisioning' | 'activated' | 'provisioning_failed';
    username: string;
    password: string;
    routerUserReady: boolean;
    failureReason: string | null;
  } | null = null;
  if (refreshed.status === 'completed') {
    paymentConfirmation = 'confirmed';
    const { data: access, error: accessError } = await service.from('hotspot_access')
      .select('username,password,status,router_user_ready_at,last_error,session_active,session_checked_at,duration_hours,activated_at')
      .eq('transaction_id', refreshed.id)
      .maybeSingle();
    if (accessError) {
      console.error('Could not read HotSpot activation state.', accessError.message);
    } else if (access) {
      if (isHotspotActivationStatus(access.status)) {
        const checkedAt = access.session_checked_at;
        const checkedAgeMs = typeof checkedAt === 'string' ? Date.now() - Date.parse(checkedAt) : Number.POSITIVE_INFINITY;
        const sessionCheckIsFresh = Number.isFinite(checkedAgeMs) && checkedAgeMs >= -30_000 && checkedAgeMs <= 60_000;
        hotspotAccess = {
          status: access.status,
          username: access.username,
          password: access.password,
          routerUserReady: Boolean(access.router_user_ready_at),
          failureReason: access.last_error,
          sessionActive: Boolean(access.session_active && sessionCheckIsFresh),
          sessionCheckedAt: typeof checkedAt === 'string' ? checkedAt : null,
          durationHours: access.duration_hours,
          activatedAt: typeof access.activated_at === 'string' ? access.activated_at : null,
        };
      } else {
        console.error('HotSpot access row has an unknown activation status.', access.status);
      }
    }
  }

  return json({
    receiptCode: refreshed.receipt_code,
    status: refreshed.status,
    paymentConfirmation,
    mpesaReceipt: refreshed.provider_receipt_number,
    planName: refreshed.plan_name,
    amountKsh: refreshed.amount_ksh,
    hotspotAccess,
  }, 200);
}

async function reconcileStkTransaction(
  service: ReturnType<typeof createClient>,
  transaction: JsonRecord,
): Promise<'confirmed' | 'pending' | 'failed' | 'unavailable'> {
  const consumerKey = Deno.env.get('MPESA_CONSUMER_KEY');
  const consumerSecret = Deno.env.get('MPESA_CONSUMER_SECRET');
  const shortcode = Deno.env.get('MPESA_SHORTCODE');
  const passkey = Deno.env.get('MPESA_PASSKEY');
  const environment = Deno.env.get('MPESA_ENVIRONMENT')?.trim().toLowerCase();
  const apiHost = environment === 'sandbox'
    ? 'https://sandbox.safaricom.co.ke'
    : environment === 'production'
      ? 'https://api.safaricom.co.ke'
      : null;
  if (!consumerKey || !consumerSecret || !shortcode || !passkey || !apiHost) {
    console.error('M-Pesa status reconciliation is missing required configuration.');
    return 'unavailable';
  }

  try {
    const authResponse = await fetch(`${apiHost}/oauth/v1/generate?grant_type=client_credentials`, {
      headers: { Authorization: `Basic ${btoa(`${consumerKey}:${consumerSecret}`)}` },
    });
    const authData = await authResponse.json();
    if (!authResponse.ok || typeof authData.access_token !== 'string') {
      console.error('M-Pesa status reconciliation could not authenticate.', { httpStatus: authResponse.status });
      return 'unavailable';
    }

    const timestamp = mpesaTimestamp();
    const queryResponse = await fetch(`${apiHost}/mpesa/stkpushquery/v1/query`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${authData.access_token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        BusinessShortCode: shortcode,
        Password: btoa(`${shortcode}${passkey}${timestamp}`),
        Timestamp: timestamp,
        CheckoutRequestID: transaction.provider_checkout_id,
      }),
    });
    const queryData = await queryResponse.json();
    if (!queryResponse.ok) {
      console.error('M-Pesa status query returned an HTTP error.', { httpStatus: queryResponse.status });
      return 'unavailable';
    }

    const resultCode = Number(queryData.ResultCode);
    if (resultCode === 0) {
      const { error: updateError } = await service.from('transactions').update({
        status: 'completed',
        confirmed_at: new Date().toISOString(),
      }).eq('id', transaction.id).eq('status', 'processing');
      if (updateError) {
        console.error('M-Pesa confirmed payment could not be saved.', updateError.message);
        return 'unavailable';
      }
      console.info('M-Pesa status query confirmed and saved a payment.');
      return 'confirmed';
    }

    if (resultCode === 4999) return 'pending';

    if (Number.isInteger(resultCode)) {
      const { error: updateError } = await service.from('transactions').update({
        status: 'failed',
      }).eq('id', transaction.id).eq('status', 'processing');
      if (updateError) {
        console.error('M-Pesa failed payment result could not be saved.', updateError.message);
        return 'unavailable';
      }
      console.warn('M-Pesa status query reports payment was not completed.', { resultCode });
      return 'failed';
    }
    console.error('M-Pesa status query returned no usable result code.');
    return 'unavailable';
  } catch (error) {
    console.error('M-Pesa status reconciliation failed.', error instanceof Error ? error.message : 'Unknown error');
    return 'unavailable';
  }
}

function normalizePhone(value: string) {
  let digits = value.replace(/\D/g, '');
  if (digits.startsWith('0')) digits = `254${digits.slice(1)}`;
  if (digits.startsWith('7') || digits.startsWith('1')) digits = `254${digits}`;
  return /^254[17]\d{8}$/.test(digits) ? digits : '';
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

function mpesaTimestamp() {
  const nairobiTime = new Date(Date.now() + 3 * 60 * 60 * 1000);
  return nairobiTime.toISOString().replace(/[-:TZ.]/g, '').slice(0, 14);
}

function randomCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(10));
  return Array.from(bytes, (byte) => alphabet[byte % alphabet.length]).join('');
}

async function sha256(value: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function isHotspotActivationStatus(
  status: unknown,
): status is 'pending' | 'payment_confirmed' | 'provisioning' | 'activated' | 'provisioning_failed' {
  return typeof status === 'string'
    && ['pending', 'payment_confirmed', 'provisioning', 'activated', 'provisioning_failed'].includes(status);
}

function json(body: JsonRecord, status: number) {
  return new Response(JSON.stringify(body), { status, headers: corsHeaders });
}
