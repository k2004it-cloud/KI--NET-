export type WorkspaceTab =
  | 'operations'
  | 'captive-portal'
  | 'mesh-nodes'
  | 'billing-vouchers'
  | 'design-system';

export type NodeStatus = 'online' | 'degraded' | 'offline';
export type PaymentStatus = 'completed' | 'processing' | 'failed';
export type RadioBand = '2.4 GHz' | '5.8 GHz' | '6.0 GHz';

export interface WifiTierPlan {
  id: string;
  name: string;
  targetAudience: string;
  priceKsh: number;
  durationLabel: string;
  durationHours: number;
  downlinkMbps: number;
  uplinkMbps: number;
  deviceLimit: number;
  dataCapLabel: string;
  frequencyPriority: RadioBand;
  isVip?: boolean;
  description: string;
}

export interface AccessPointNode {
  id: string;
  hostname: string;
  locationZone: string;
  macAddress: string;
  ipAddress: string;
  band: RadioBand;
  channel: number;
  txPowerDbm: number;
  connectedClients: number;
  maxCapacity: number;
  throughputMbps: number;
  uptimeHours: number;
  packetLossPct: number;
  status: NodeStatus;
}

export interface SubscriberSession {
  id: string;
  clientAlias: string;
  deviceModel: string;
  macAddress: string;
  assignedIp: string;
  apHostname: string;
  band: RadioBand;
  planName: string;
  authMethod: 'M-Pesa STK' | 'Exec Voucher' | 'RADIUS Enterprise';
  downlinkMbps: number;
  dataUsedGb: number;
  remainingMinutes: number;
  signalDbm: number;
  status: 'active' | 'throttled' | 'expiring';
}

export interface MpesaTransaction {
  id: string;
  receiptCode: string;
  phoneNumber: string;
  subscriberName: string;
  planName: string;
  amountKsh: number;
  timestamp: string;
  apZone: string;
  macAddress: string;
  status: PaymentStatus;
}

export interface VoucherCodeRecord {
  code: string; // e.g. "AURA-884K-VIP9"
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

export interface SSIDNetworkOption {
  id: string;
  ssid: string;
  band: RadioBand;
  security: string;
  signalStrengthPct: number;
  channelWidth: string;
  recommendedFor: string;
}
