import { supabase } from './supabase';
import type { PaymentStatus } from '../types/aura';

export interface MpesaPaymentStart {
  receiptCode: string;
  status: 'processing';
  message: string;
}

export interface MpesaPaymentStatus {
  receiptCode: string;
  status: PaymentStatus;
  mpesaReceipt: string | null;
  planName: string;
  amountKsh: number;
  hotspotAccess: {
    status: 'pending' | 'active';
    username?: string;
    password?: string;
  } | null;
}

export async function startMpesaPayment(phone: string, planId: string): Promise<MpesaPaymentStart> {
  if (!supabase) throw new Error('Payment service is not configured.');
  const { data, error } = await supabase.functions.invoke('mpesa-stk-push', {
    body: { action: 'initiate', phone, planId },
  });
  if (error) throw new Error('Could not contact the payment service. Please try again.');
  if (!data || typeof data.receiptCode !== 'string' || data.status !== 'processing') {
    throw new Error(typeof data?.error === 'string' ? data.error : 'Payment request could not be started.');
  }
  return data as MpesaPaymentStart;
}

export async function getMpesaPaymentStatus(receiptCode: string): Promise<MpesaPaymentStatus> {
  if (!supabase) throw new Error('Payment service is not configured.');
  const { data, error } = await supabase.functions.invoke('mpesa-stk-push', {
    body: { action: 'status', receiptCode },
  });
  if (error) throw new Error('Could not check payment status.');
  if (!data || !['processing', 'completed', 'failed'].includes(data.status)) {
    throw new Error('Payment status could not be read.');
  }
  return data as MpesaPaymentStatus;
}
