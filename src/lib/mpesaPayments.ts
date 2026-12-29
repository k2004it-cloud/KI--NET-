import { supabase } from './supabase';
import type { PaymentStatus } from '../types/aura';

export interface MpesaPaymentStart {
  receiptCode: string;
  status: 'processing';
  message: string;
  amountKsh?: number;
  planName?: string;
}

export interface HotspotClientContext {
  clientMac: string | null;
  clientIp: string | null;
  bindMac?: boolean;
  deviceName?: string | null;
}

export type HotspotActivationStatus =
  | 'pending'
  | 'payment_confirmed'
  | 'provisioning'
  | 'activated'
  | 'provisioning_failed';

export interface MpesaPaymentStatus {
  receiptCode: string;
  status: PaymentStatus;
  paymentConfirmation?: 'confirmed' | 'pending' | 'failed' | 'unavailable';
  mpesaReceipt: string | null;
  planName: string;
  amountKsh: number;
  purchaseType?: 'wifi' | 'pppoe_renewal';
  pppoeRenewalStatus?: 'renewed' | 'account_unavailable' | null;
  hotspotAccess: {
    status: HotspotActivationStatus;
    username?: string;
    password?: string;
    deviceName?: string | null;
    deviceMac?: string | null;
    bindMac?: boolean;
    routerUserReady: boolean;
    failureReason: string | null;
    sessionActive: boolean;
    sessionCheckedAt: string | null;
    durationHours: number;
    activatedAt: string | null;
  } | null;
}

async function functionErrorMessage(error: unknown, fallback: string) {
  if (error && typeof error === 'object' && 'context' in error) {
    const context = (error as { context?: unknown }).context;
    if (context instanceof Response) {
      try {
        const body = await context.clone().json() as { error?: unknown };
        if (typeof body.error === 'string' && body.error.trim()) return body.error;
      } catch {
        // Use the generic message when the function error has no JSON body.
      }
    }
  }
  return fallback;
}

export async function startMpesaPayment(
  phone: string,
  planId: string,
  clientContext?: HotspotClientContext,
): Promise<MpesaPaymentStart> {
  if (!supabase) throw new Error('Payment service is not configured.');
  const { data, error } = await supabase.functions.invoke('mpesa-stk-push', {
    body: {
      action: 'initiate',
      phone,
      planId,
      clientMac: clientContext?.clientMac ?? null,
      clientIp: clientContext?.clientIp ?? null,
      bindMac: clientContext?.bindMac ?? false,
      deviceName: clientContext?.deviceName ?? null,
    },
  });
  if (error) throw new Error('Could not contact the payment service. Please try again.');
  if (!data || typeof data.receiptCode !== 'string' || data.status !== 'processing') {
    throw new Error(typeof data?.error === 'string' ? data.error : 'Payment request could not be started.');
  }
  return data as MpesaPaymentStart;
}

export async function startPppoePaymentPrompt(phone: string): Promise<MpesaPaymentStart> {
  if (!supabase) throw new Error('Payment service is not configured.');
  const { data, error } = await supabase.functions.invoke('mpesa-stk-push', {
    body: { action: 'pppoe-renewal', phone },
  });
  if (error) throw new Error(await functionErrorMessage(error, 'Could not contact the payment service.'));
  if (!data || typeof data.receiptCode !== 'string' || data.status !== 'processing') {
    throw new Error(typeof data?.error === 'string' ? data.error : 'PPPoE payment prompt could not be started.');
  }
  return data as MpesaPaymentStart;
}

export async function getMpesaPaymentStatus(receiptCode: string): Promise<MpesaPaymentStatus> {
  if (!supabase) throw new Error('Payment service is not configured.');
  const { data, error } = await supabase.functions.invoke('mpesa-stk-push', {
    body: { action: 'status', receiptCode },
  });
  if (error) throw new Error(await functionErrorMessage(error, 'Could not check payment status.'));
  if (!data || !['processing', 'completed', 'failed'].includes(data.status)) {
    throw new Error('Payment status could not be read.');
  }
  return data as MpesaPaymentStatus;
}

export async function reconnectMpesaPaymentByPhone(
  phone: string,
  clientContext?: HotspotClientContext,
): Promise<MpesaPaymentStatus> {
  if (!supabase) throw new Error('Payment service is not configured.');
  const { data, error } = await supabase.functions.invoke('mpesa-stk-push', {
    body: {
      action: 'reconnect-phone',
      phone,
      clientMac: clientContext?.clientMac ?? null,
    },
  });
  if (error) throw new Error(await functionErrorMessage(error, 'Could not look up this M-Pesa number.'));
  if (!data || !['processing', 'completed', 'failed'].includes(data.status)) {
    throw new Error(typeof data?.error === 'string' ? data.error : 'No Wi-Fi purchase was found for this device and number.');
  }
  return data as MpesaPaymentStatus;
}
