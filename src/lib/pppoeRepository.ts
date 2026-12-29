import { supabase } from './supabase';
import type { PppoeAccount, PppoeManualTerm, PppoePackageType, PppoeProfile } from '../types/aura';

async function invokePppoe<T>(body: Record<string, unknown>): Promise<T> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { data, error } = await supabase.functions.invoke('manage-pppoe', { body });
  if (error) {
    if (error.context instanceof Response) {
      let payload: unknown;
      try {
        payload = await error.context.clone().json();
      } catch {
        throw new Error(error.message || 'PPPoE account action failed.');
      }
      if (payload && typeof payload === 'object' && 'error' in payload && typeof payload.error === 'string') {
        throw new Error(payload.error);
      }
    }
    throw new Error(error.message || 'PPPoE account action failed.');
  }
  if (data?.error) throw new Error(String(data.error));
  return data as T;
}

export async function loadPppoeManagement() {
  return invokePppoe<{ profiles: PppoeProfile[]; accounts: PppoeAccount[] }>({ action: 'list' });
}

export async function createPppoeProfile(
  name: string,
  uploadMbps: number,
  downloadMbps: number,
  packageType: PppoePackageType,
  monthlyPriceKsh: number | null,
) {
  const result = await invokePppoe<{ profile: PppoeProfile }>({
    action: 'create-profile',
    name,
    uploadMbps,
    downloadMbps,
    packageType,
    monthlyPriceKsh,
  });
  return result.profile;
}

export async function updatePppoeProfile(
  profileId: string,
  uploadMbps: number,
  downloadMbps: number,
  monthlyPriceKsh: number | null,
) {
  const result = await invokePppoe<{ profile: PppoeProfile }>({
    action: 'update-profile',
    profileId,
    uploadMbps,
    downloadMbps,
    monthlyPriceKsh,
  });
  return result.profile;
}

export async function createPppoeAccount(input: {
  customerName: string;
  username: string;
  phoneNumber: string;
  password: string;
  profileId: string;
  manualAccess: boolean;
  manualTerm: PppoeManualTerm;
}) {
  const result = await invokePppoe<{ account: PppoeAccount }>({ action: 'create-account', ...input });
  return result.account;
}

export async function updatePppoeAccount(accountId: string, username: string, phoneNumber: string, profileId: string, password: string) {
  const result = await invokePppoe<{ account: PppoeAccount }>({
    action: 'update-account',
    accountId,
    username,
    phoneNumber,
    profileId,
    password,
  });
  return result.account;
}

export async function setPppoeAccountEnabled(accountId: string, enabled: boolean) {
  const result = await invokePppoe<{ account: PppoeAccount }>({
    action: 'set-account-enabled',
    accountId,
    enabled,
  });
  return result.account;
}

export async function extendManualPppoeAccount(accountId: string, manualTerm: PppoeManualTerm) {
  const result = await invokePppoe<{ account: PppoeAccount }>({
    action: 'extend-manual-account',
    accountId,
    manualTerm,
  });
  return result.account;
}

export async function removePppoeAccount(accountId: string) {
  const result = await invokePppoe<{ account: PppoeAccount }>({
    action: 'remove-account',
    accountId,
  });
  return result.account;
}
