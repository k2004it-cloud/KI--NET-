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
}

export interface CustomerAnnouncement {
  id: string;
  title: string;
  body: string;
  isPublished: boolean;
  createdAt: string;
}
