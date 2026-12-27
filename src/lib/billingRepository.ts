import type {
  CustomerAnnouncement,
  CustomerReceipt,
  ManagedCustomerAccount,
  ManagedCustomerAccountAction,
  MpesaTransaction,
  VoucherCodeRecord,
  WifiTierPlan,
} from '../types/aura';
import { supabase } from './supabase';

async function throwFunctionError(error: { message?: string; context?: unknown }, fallback: string): Promise<never> {
  if (error.context instanceof Response) {
    let payload: unknown;
    try {
      payload = await error.context.clone().json();
    } catch {
      payload = null;
    }
    if (payload && typeof payload === 'object' && 'error' in payload && typeof payload.error === 'string') {
      throw new Error(payload.error);
    }
  }
  throw new Error(error.message || fallback);
}

interface PlanRow {
  id: string;
  name: string;
  price_ksh: number;
  duration_label: string;
  duration_hours: number;
  downlink_mbps: number;
  uplink_mbps: number;
  device_limit: number;
}

interface TransactionRow {
  id: string;
  receipt_code: string;
  phone_number: string;
  subscriber_name: string;
  plan_name: string;
  amount_ksh: number;
  status: MpesaTransaction['status'];
  hotspot_device_name?: string | null;
  hotspot_client_mac?: string | null;
  hotspot_bind_mac?: boolean;
  created_at: string;
}

interface VoucherRow {
  code: string;
  plan_id: string;
  plan_name: string;
  value_ksh: number;
  duration_label: string;
  max_devices: number;
  used_devices: number;
  status: VoucherCodeRecord['status'];
  created_at: string;
  expires_at: string;
}

interface AnnouncementRow {
  id: string;
  title: string;
  body: string;
  is_published: boolean;
  created_at: string;
}

export interface AdminRouterSummary {
  activeSessions: number;
  pendingAccess: number;
  retryRequired: number;
  latestSessionCheck: string | null;
}

function localTimestamp(value: string) {
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Africa/Nairobi',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(value));
}

function mapPlan(row: PlanRow): WifiTierPlan {
  return {
    id: row.id,
    name: row.name,
    priceKsh: row.price_ksh,
    durationLabel: row.duration_label,
    durationHours: row.duration_hours,
    downlinkMbps: row.downlink_mbps,
    uplinkMbps: row.uplink_mbps,
    deviceLimit: row.device_limit,
  };
}

function mapTransaction(row: TransactionRow): MpesaTransaction {
  return {
    id: row.id,
    receiptCode: row.receipt_code,
    phoneNumber: row.phone_number,
    subscriberName: row.subscriber_name,
    planName: row.plan_name,
    amountKsh: row.amount_ksh,
    timestamp: localTimestamp(row.created_at),
    status: row.status,
    deviceName: row.hotspot_bind_mac ? row.hotspot_device_name ?? null : null,
    deviceMac: row.hotspot_bind_mac ? row.hotspot_client_mac ?? null : null,
    deviceMacBound: Boolean(row.hotspot_bind_mac),
  };
}

function mapVoucher(row: VoucherRow): VoucherCodeRecord {
  const expired = Date.parse(row.expires_at) <= Date.now();
  return {
    code: row.code,
    planId: row.plan_id,
    planName: row.plan_name,
    valueKsh: row.value_ksh,
    durationLabel: row.duration_label,
    maxDevices: row.max_devices,
    usedDevices: row.used_devices,
    createdAt: localTimestamp(row.created_at),
    expiresAt: localTimestamp(row.expires_at),
    status: row.status === 'available' && expired ? 'expired' : row.status,
  };
}

export async function loadPlans() {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { data, error } = await supabase
    .from('wifi_plans')
    .select('id,name,price_ksh,duration_label,duration_hours,downlink_mbps,uplink_mbps,device_limit')
    .eq('is_active', true)
    .order('price_ksh');
  if (error) throw error;
  return (data as PlanRow[]).map(mapPlan);
}

function mapAnnouncement(row: AnnouncementRow): CustomerAnnouncement {
  return {
    id: row.id,
    title: row.title,
    body: row.body,
    isPublished: row.is_published,
    createdAt: localTimestamp(row.created_at),
  };
}

export async function loadAnnouncements(includeUnpublished = false): Promise<CustomerAnnouncement[]> {
  if (!supabase) return [];
  let request = supabase.from('customer_announcements')
    .select('id,title,body,is_published,created_at')
    .order('created_at', { ascending: false })
    .limit(50);
  if (!includeUnpublished) request = request.eq('is_published', true);
  const { data, error } = await request;
  if (error) throw error;
  return (data as AnnouncementRow[]).map(mapAnnouncement);
}

export async function loadAdminRouterSummary(): Promise<AdminRouterSummary> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { data, error } = await supabase.rpc('get_admin_router_summary');
  if (error) throw error;
  const row = Array.isArray(data) ? data[0] : data;
  return {
    activeSessions: Number(row?.active_sessions ?? 0),
    pendingAccess: Number(row?.pending_access ?? 0),
    retryRequired: Number(row?.retry_required ?? 0),
    latestSessionCheck: typeof row?.latest_session_check === 'string' ? row.latest_session_check : null,
  };
}

export async function createAnnouncement(title: string, body: string): Promise<CustomerAnnouncement> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { data: userResult, error: userError } = await supabase.auth.getUser();
  if (userError || !userResult.user) throw userError ?? new Error('Sign in to publish an announcement.');
  const { data, error } = await supabase.from('customer_announcements').insert({
    title: title.trim(),
    body: body.trim(),
    is_published: true,
    created_by: userResult.user.id,
  }).select('id,title,body,is_published,created_at').single();
  if (error) throw error;
  return mapAnnouncement(data as AnnouncementRow);
}

export async function setAnnouncementPublished(id: string, isPublished: boolean) {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { error } = await supabase.from('customer_announcements')
    .update({ is_published: isPublished })
    .eq('id', id);
  if (error) throw error;
}

export async function deleteAnnouncement(id: string) {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { error } = await supabase.from('customer_announcements').delete().eq('id', id);
  if (error) throw error;
}

export async function savePlan(plan: WifiTierPlan) {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { error } = await supabase.from('wifi_plans').upsert({
    id: plan.id,
    name: plan.name,
    price_ksh: plan.priceKsh,
    duration_label: plan.durationLabel,
    duration_hours: plan.durationHours,
    downlink_mbps: plan.downlinkMbps,
    uplink_mbps: plan.uplinkMbps,
    device_limit: plan.deviceLimit,
    is_active: true,
  });
  if (error) throw error;
}

export async function archivePlan(planId: string) {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { error } = await supabase
    .from('wifi_plans')
    .update({ is_active: false })
    .eq('id', planId)
    .select('id')
    .single();
  if (error) throw error;
}

export async function loadAdminBillingData() {
  if (!supabase) throw new Error('Supabase is not configured.');
  const [transactionResult, voucherResult] = await Promise.all([
    supabase.from('transactions').select('*').order('created_at', { ascending: false }).limit(500),
    supabase.from('voucher_codes').select('*').order('created_at', { ascending: false }).limit(500),
  ]);
  if (transactionResult.error) throw transactionResult.error;
  if (voucherResult.error) throw voucherResult.error;
  return {
    transactions: (transactionResult.data as TransactionRow[]).map(mapTransaction),
    vouchers: (voucherResult.data as VoucherRow[]).map(mapVoucher),
  };
}

export async function saveVoucher(voucher: VoucherCodeRecord) {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { data: userResult, error: userError } = await supabase.auth.getUser();
  if (userError) throw userError;
  const { error } = await supabase.from('voucher_codes').insert({
    code: voucher.code,
    plan_id: voucher.planId,
    plan_name: voucher.planName,
    value_ksh: voucher.valueKsh,
    duration_label: voucher.durationLabel,
    max_devices: voucher.maxDevices,
    used_devices: 0,
    status: 'available',
    created_by: userResult.user.id,
    created_at: new Date(voucher.createdAt.replace(' ', 'T')).toISOString(),
    expires_at: new Date(voucher.expiresAt.replace(' ', 'T')).toISOString(),
  });
  if (error) throw error;
}

export async function loadManagedCustomerAccounts(): Promise<ManagedCustomerAccount[]> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { data, error } = await supabase.functions.invoke('revoke-managed-hotspot', {
    body: { action: 'list' },
  });
  if (error) await throwFunctionError(error, 'Managed customer accounts could not be loaded.');
  if (data?.error) throw new Error(String(data.error));
  const accounts = data?.accounts as {
    user_id: string;
    username: string;
    created_at: string;
    access_status: ManagedCustomerAccount['accessStatus'];
    delete_requested: boolean;
  }[] | undefined;
  if (!accounts) throw new Error('Managed customer accounts could not be loaded.');
  return accounts.map((row) => ({
    userId: row.user_id,
    username: row.username,
    createdAt: localTimestamp(row.created_at),
    accessStatus: row.access_status,
    deleteRequested: row.delete_requested,
  }));
}

export async function createManagedCustomerAccount(username: string, password: string): Promise<ManagedCustomerAccount> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { data, error } = await supabase.functions.invoke('create-managed-customer', {
    body: { username, password },
  });
  if (error) await throwFunctionError(error, 'Could not create this customer account.');
  return {
    userId: data.user_id,
    username: data.username,
    createdAt: localTimestamp(data.created_at),
    accessStatus: 'payment_confirmed',
    deleteRequested: false,
  };
}

export async function manageManagedCustomerWifi(userId: string, action: ManagedCustomerAccountAction): Promise<void> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { data, error } = await supabase.functions.invoke('revoke-managed-hotspot', {
    body: { action, userId },
  });
  if (error) await throwFunctionError(error, 'The managed account action could not be completed.');
  if (data?.error) throw new Error(data.error);
}

export async function redeemVoucher(code: string): Promise<CustomerReceipt> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { data, error } = await supabase.functions.invoke('redeem-voucher', { body: { code } });
  if (error) throw error;
  const row = (Array.isArray(data) ? data[0] : data) as {
    code: string;
    plan_id: string;
    plan_name: string;
    value_ksh: number;
    duration_label: string;
  } | null;
  if (!row) throw new Error('Voucher could not be redeemed.');
  return {
    reference: row.code,
    planName: row.plan_name,
    durationLabel: row.duration_label,
    amountKsh: row.value_ksh,
    paymentMethod: 'Voucher',
  };
}
