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
  createdAt: string;
  accessStatus: ManagedCustomerAccessStatus;
  deleteRequested: boolean;
}

export type ManagedCustomerAccessStatus =
  | 'payment_confirmed'
  | 'provisioning'
  | 'provisioning_failed'
  | 'activated'
  | 'revocation_pending'
  | 'revoked'
  | 'missing';
export type ManagedCustomerAccountAction = 'revoke' | 'restore' | 'delete';

export type PppoeSyncStatus = 'pending' | 'provisioning' | 'provisioning_failed' | 'synced';
export type PppoePackageType = 'monthly' | 'unlimited';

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
  enabled: boolean;
  syncStatus: PppoeSyncStatus;
  lastError: string | null;
  createdAt: string;
}

export interface CustomerAnnouncement {
  id: string;
  title: string;
  body: string;
  isPublished: boolean;
  createdAt: string;
}
