import type {
  CustomerAnnouncement,
  CustomerReceipt,
  AdminDashboardAnalytics,
  AdminDashboardActivity,
  AdminDashboardTrendPoint,
  DashboardTrendPeriod,
  IspOperationsData,
  ManagedCustomerAccount,
  ManagedCustomerAccountAction,
  ManagedCustomerCreateInput,
  ManagedCustomerUpdateInput,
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

interface AdminDashboardAnalyticsRow {
  generated_at: string;
  metrics: {
    total_customer_accounts: number;
    active_customer_accounts: number;
    suspended_or_revoked_accounts: number;
    connected_customers: number;
    pending_mpesa_payments: number;
    completed_payments: number;
    revenue_collected_ksh: number;
    active_vouchers: number;
  };
  network: {
    availability: AdminDashboardAnalytics['network']['availability'];
    connected_sessions: number;
    connected_customers: number;
    paid_hotspot_sessions: number;
    managed_hotspot_sessions: number;
    pending_provisioning: number;
    retry_required: number;
    active_pppoe_accounts: number;
    latest_session_check: string | null;
  };
  trends: Record<DashboardTrendPeriod, Array<{
    bucket: string;
    label: string;
    revenue_ksh: number;
    registrations: number;
  }>>;
  payment_distribution: Array<{
    category: string;
    transaction_count: number;
    revenue_ksh: number;
  }>;
  recent_activities: Array<{
    id: string;
    occurred_at: string;
    kind: AdminDashboardActivity['kind'];
    title: string;
    description: string;
  }>;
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

export async function loadAdminDashboardAnalytics(): Promise<AdminDashboardAnalytics> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { data, error } = await supabase.rpc('get_admin_dashboard_analytics');
  if (error) throw error;
  if (!data || typeof data !== 'object') throw new Error('Dashboard analytics are unavailable.');

  const row = data as AdminDashboardAnalyticsRow;
  if (!row.metrics || !row.network || !row.trends) throw new Error('Dashboard analytics returned an invalid response.');
  const mapTrend = (period: DashboardTrendPeriod): AdminDashboardTrendPoint[] => (row.trends[period] ?? []).map((point) => ({
    bucket: point.bucket,
    label: point.label,
    revenueKsh: Number(point.revenue_ksh),
    registrations: Number(point.registrations),
  }));
  return {
    generatedAt: row.generated_at,
    metrics: {
      totalCustomerAccounts: Number(row.metrics.total_customer_accounts),
      activeCustomerAccounts: Number(row.metrics.active_customer_accounts),
      suspendedOrRevokedAccounts: Number(row.metrics.suspended_or_revoked_accounts),
      connectedCustomers: Number(row.metrics.connected_customers),
      pendingMpesaPayments: Number(row.metrics.pending_mpesa_payments),
      completedPayments: Number(row.metrics.completed_payments),
      revenueCollectedKsh: Number(row.metrics.revenue_collected_ksh),
      activeVouchers: Number(row.metrics.active_vouchers),
    },
    network: {
      availability: row.network.availability,
      connectedSessions: Number(row.network.connected_sessions),
      connectedCustomers: Number(row.network.connected_customers),
      paidHotspotSessions: Number(row.network.paid_hotspot_sessions),
      managedHotspotSessions: Number(row.network.managed_hotspot_sessions),
      pendingProvisioning: Number(row.network.pending_provisioning),
      retryRequired: Number(row.network.retry_required),
      activePppoeAccounts: Number(row.network.active_pppoe_accounts),
      latestSessionCheck: row.network.latest_session_check,
    },
    trends: {
      daily: mapTrend('daily'),
      weekly: mapTrend('weekly'),
      monthly: mapTrend('monthly'),
    },
    paymentDistribution: (row.payment_distribution ?? []).map((item) => ({
      category: item.category,
      transactionCount: Number(item.transaction_count),
      revenueKsh: Number(item.revenue_ksh),
    })),
    recentActivities: (row.recent_activities ?? []).map((activity) => ({
      id: activity.id,
      occurredAt: activity.occurred_at,
      kind: activity.kind,
      title: activity.title,
      description: activity.description,
    })),
  };
}

export async function loadIspOperations(): Promise<IspOperationsData> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { data, error } = await supabase.rpc('get_isp_operations');
  if (error) throw error;
  if (!data || typeof data !== 'object') throw new Error('ISP operations data is unavailable.');
  const row = data as {
    generated_at: string;
    reconciliation: Array<Record<string, unknown>>;
    voucher_analytics: Record<string, unknown>;
    voucher_usage: Array<Record<string, unknown>>;
    pppoe_sessions: Array<Record<string, unknown>>;
    network_alerts: Array<Record<string, unknown>>;
    activity: Array<Record<string, unknown>>;
  };
  return {
    generatedAt: row.generated_at,
    reconciliation: (row.reconciliation ?? []).map((item) => ({
      id: String(item.id),
      receiptCode: String(item.receipt_code),
      providerReceiptNumber: typeof item.provider_receipt_number === 'string' ? item.provider_receipt_number : null,
      phoneNumber: String(item.phone_number),
      subscriberName: String(item.subscriber_name),
      planName: String(item.plan_name),
      amountKsh: Number(item.amount_ksh),
      status: item.status as 'processing' | 'completed' | 'failed',
      createdAt: String(item.created_at),
      confirmedAt: typeof item.confirmed_at === 'string' ? item.confirmed_at : null,
    })),
    voucherAnalytics: {
      generated: Number(row.voucher_analytics?.generated ?? 0),
      redeemed: Number(row.voucher_analytics?.redeemed ?? 0),
      unused: Number(row.voucher_analytics?.unused ?? 0),
      expired: Number(row.voucher_analytics?.expired ?? 0),
      revenueKsh: Number(row.voucher_analytics?.revenue_ksh ?? 0),
    },
    voucherUsage: (row.voucher_usage ?? []).map((item) => ({
      id: String(item.id),
      voucherCode: String(item.voucher_code),
      redeemedAt: String(item.redeemed_at),
    })),
    pppoeSessions: (row.pppoe_sessions ?? []).map((item) => ({
      id: String(item.id),
      accountId: typeof item.account_id === 'string' ? item.account_id : null,
      username: String(item.username),
      assignedIp: typeof item.assigned_ip === 'string' ? item.assigned_ip : null,
      connectedAt: typeof item.connected_at === 'string' ? item.connected_at : null,
      disconnectedAt: typeof item.disconnected_at === 'string' ? item.disconnected_at : null,
      durationSeconds: item.duration_seconds == null ? null : Number(item.duration_seconds),
      uploadBytes: Number(item.upload_bytes),
      downloadBytes: Number(item.download_bytes),
      sessionStatus: item.session_status as IspOperationsData['pppoeSessions'][number]['sessionStatus'],
      lastSeenAt: typeof item.last_seen_at === 'string' ? item.last_seen_at : null,
    })),
    networkAlerts: (row.network_alerts ?? []).map((item) => ({
      id: String(item.id),
      category: String(item.category),
      severity: item.severity as 'info' | 'warning' | 'critical',
      title: String(item.title),
      description: String(item.description),
      source: String(item.source),
      resolutionStatus: item.resolution_status as 'open' | 'investigating' | 'resolved',
      detectedAt: String(item.detected_at),
      resolvedAt: typeof item.resolved_at === 'string' ? item.resolved_at : null,
    })),
    activity: (row.activity ?? []).map((item) => ({
      id: String(item.id),
      actorUserId: typeof item.actor_user_id === 'string' ? item.actor_user_id : null,
      targetUserId: typeof item.target_user_id === 'string' ? item.target_user_id : null,
      action: String(item.action),
      severity: item.severity as 'info' | 'warning' | 'critical',
      details: item.details && typeof item.details === 'object' ? item.details as Record<string, unknown> : {},
      createdAt: String(item.created_at),
    })),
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
    customer_name?: string | null;
    phone_number?: string | null;
    customer_reference?: string | null;
    account_status?: 'active' | 'suspended';
    assigned_package?: string | null;
    last_activity?: string | null;
    session_checked_at?: string | null;
  }[] | undefined;
  if (!accounts) throw new Error('Managed customer accounts could not be loaded.');
  return accounts.map((row) => ({
    userId: row.user_id,
    username: row.username,
    createdAt: localTimestamp(row.created_at),
    accessStatus: row.access_status,
    deleteRequested: row.delete_requested,
    customerName: row.customer_name ?? '',
    phoneNumber: row.phone_number ?? '',
    customerReference: row.customer_reference ?? '',
    accountStatus: row.account_status ?? 'active',
    assignedPackage: row.assigned_package ?? '10 Mbps Managed Wi-Fi',
    lastActivity: row.last_activity ?? row.session_checked_at ?? null,
    lastSessionCheck: row.session_checked_at ?? null,
  }));
}

export async function createManagedCustomerAccount(input: ManagedCustomerCreateInput): Promise<ManagedCustomerAccount> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { data, error } = await supabase.functions.invoke('create-managed-customer', {
    body: input,
  });
  if (error) await throwFunctionError(error, 'Could not create this customer account.');
  return {
    userId: data.user_id,
    username: data.username,
    createdAt: localTimestamp(data.created_at),
    accessStatus: 'payment_confirmed',
    deleteRequested: false,
    customerName: input.customerName ?? '',
    phoneNumber: input.phoneNumber ?? '',
    customerReference: input.customerReference ?? '',
    accountStatus: 'active',
    assignedPackage: '10 Mbps Managed Wi-Fi',
    lastActivity: null,
    lastSessionCheck: null,
  };
}

export async function manageManagedCustomerWifi(
  userId: string,
  action: ManagedCustomerAccountAction,
  payload?: ManagedCustomerUpdateInput & { password?: string },
): Promise<void> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { data, error } = await supabase.functions.invoke('revoke-managed-hotspot', {
    body: { action, userId, ...payload },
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
