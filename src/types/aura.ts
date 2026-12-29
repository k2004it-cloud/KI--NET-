export type PaymentStatus = 'completed' | 'processing' | 'failed';

export interface WifiTierPlan {
  id: string;
  name: string;
  priceKsh: number;
  durationLabel: string;
  durationHours: number;
  downlinkMbps: number;
  uplinkMbps: number;
  deviceLimit: number;
}

export interface MpesaTransaction {
  id: string;
  receiptCode: string;
  phoneNumber: string;
  subscriberName: string;
  planName: string;
  amountKsh: number;
  timestamp: string;
  status: PaymentStatus;
  deviceName?: string | null;
  deviceMac?: string | null;
  deviceMacBound?: boolean;
}

export interface VoucherCodeRecord {
  code: string;
  planId: string;
  planName: string;
  valueKsh: number;
  durationLabel: string;
  maxDevices: number;
  usedDevices: number;
  createdAt: string;
  expiresAt: string;
  status: 'available' | 'redeemed' | 'expired';
}

export type DashboardTrendPeriod = 'daily' | 'weekly' | 'monthly';

export interface AdminDashboardTrendPoint {
  bucket: string;
  label: string;
  revenueKsh: number;
  registrations: number;
}

export interface AdminDashboardActivity {
  id: string;
  occurredAt: string;
  kind: 'payment' | 'customer' | 'voucher' | 'pppoe';
  title: string;
  description: string;
}

export interface AdminDashboardAnalytics {
  generatedAt: string;
  metrics: {
    totalCustomerAccounts: number;
    activeCustomerAccounts: number;
    suspendedOrRevokedAccounts: number;
    connectedCustomers: number;
    pendingMpesaPayments: number;
    completedPayments: number;
    revenueCollectedKsh: number;
    activeVouchers: number;
  };
  network: {
    availability: 'online' | 'idle' | 'unknown';
    connectedSessions: number;
    connectedCustomers: number;
    paidHotspotSessions: number;
    managedHotspotSessions: number;
    pendingProvisioning: number;
    retryRequired: number;
    activePppoeAccounts: number;
    latestSessionCheck: string | null;
  };
  trends: Record<DashboardTrendPeriod, AdminDashboardTrendPoint[]>;
  paymentDistribution: Array<{
    category: string;
    transactionCount: number;
    revenueKsh: number;
  }>;
  recentActivities: AdminDashboardActivity[];
}

export interface CustomerReceipt {
  reference: string;
  planName: string;
  durationLabel: string;
  amountKsh: number;
  paymentMethod: 'M-Pesa' | 'Voucher';
}

export interface ManagedCustomerAccount {
  userId: string;
  username: string;
  customerName: string;
  phoneNumber: string;
  customerReference: string;
  createdAt: string;
  accessStatus: ManagedCustomerAccessStatus;
  deleteRequested: boolean;
  accountStatus: 'active' | 'suspended';
  assignedPackage: string;
  lastActivity: string | null;
  lastSessionCheck: string | null;
}

export type ManagedCustomerAccessStatus =
  | 'payment_confirmed'
  | 'provisioning'
  | 'provisioning_failed'
  | 'activated'
  | 'revocation_pending'
  | 'revoked'
  | 'missing';
export type ManagedCustomerAccountAction =
  | 'revoke'
  | 'restore'
  | 'delete'
  | 'suspend'
  | 'reactivate'
  | 'reset-password'
  | 'update';

export interface ManagedCustomerCreateInput {
  username: string;
  password: string;
  customerName?: string;
  phoneNumber?: string;
  customerReference?: string;
}

export interface ManagedCustomerUpdateInput {
  customerName?: string;
  phoneNumber?: string;
  customerReference?: string;
  assignedPackage?: string;
}

export type PppoeSyncStatus = 'pending' | 'provisioning' | 'provisioning_failed' | 'synced';
export type PppoePackageType = 'monthly' | 'unlimited';
export type PppoeManualTerm = '30_days' | 'no_expiry';

export interface PppoeProfile {
  id: string;
  name: string;
  routerProfileName: string;
  uploadMbps: number;
  downloadMbps: number;
  packageType: PppoePackageType;
  monthlyPriceKsh: number | null;
  syncStatus: PppoeSyncStatus;
  lastError: string | null;
  createdAt: string;
}

export interface PppoeAccount {
  id: string;
  customerName: string;
  username: string;
  profileId: string;
  profileName: string;
  packageType: PppoePackageType;
  phoneNumber: string | null;
  expiresAt: string | null;
  manualAccess: boolean;
  enabled: boolean;
  syncStatus: PppoeSyncStatus;
  lastError: string | null;
  deletionRequestedAt: string | null;
  createdAt: string;
}

export interface IspReconciliationRow {
  id: string;
  receiptCode: string;
  providerReceiptNumber: string | null;
  phoneNumber: string;
  subscriberName: string;
  planName: string;
  amountKsh: number;
  status: 'processing' | 'completed' | 'failed';
  createdAt: string;
  confirmedAt: string | null;
}

export interface IspVoucherAnalytics {
  generated: number;
  redeemed: number;
  unused: number;
  expired: number;
  revenueKsh: number;
}

export interface IspVoucherUsage {
  id: string;
  voucherCode: string;
  redeemedAt: string;
}

export interface IspPppoeSession {
  id: string;
  accountId: string | null;
  username: string;
  assignedIp: string | null;
  connectedAt: string | null;
  disconnectedAt: string | null;
  durationSeconds: number | null;
  uploadBytes: number;
  downloadBytes: number;
  sessionStatus: 'connected' | 'offline' | 'disconnected' | 'disconnection_requested';
  lastSeenAt: string | null;
}

export interface IspNetworkAlert {
  id: string;
  category: string;
  severity: 'info' | 'warning' | 'critical';
  title: string;
  description: string;
  source: string;
  resolutionStatus: 'open' | 'investigating' | 'resolved';
  detectedAt: string;
  resolvedAt: string | null;
}

export interface IspActivityEntry {
  id: string;
  actorUserId: string | null;
  targetUserId: string | null;
  action: string;
  severity: 'info' | 'warning' | 'critical';
  details: Record<string, unknown>;
  createdAt: string;
}

export interface IspOperationsData {
  generatedAt: string;
  reconciliation: IspReconciliationRow[];
  voucherAnalytics: IspVoucherAnalytics;
  voucherUsage: IspVoucherUsage[];
  pppoeSessions: IspPppoeSession[];
  networkAlerts: IspNetworkAlert[];
  activity: IspActivityEntry[];
}

export interface CustomerAnnouncement {
  id: string;
  title: string;
  body: string;
  isPublished: boolean;
  createdAt: string;
}
