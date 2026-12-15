import { supabase } from './supabase';

export interface AdminAccount {
  user_id: string;
  username: string;
  role: 'admin' | 'superadmin';
  created_at: string;
  must_change_password: boolean;
}

async function invokeAdmin<T>(body: Record<string, unknown>): Promise<T> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { data, error } = await supabase.functions.invoke('manage-admin-accounts', { body });
  if (error) throw new Error(error.message || 'Administrator account action failed.');
  if (data?.error) throw new Error(String(data.error));
  return data as T;
}

export async function listAdminAccounts() {
  const result = await invokeAdmin<{ accounts: AdminAccount[] }>({ action: 'list' });
  return result.accounts ?? [];
}

export async function createAdminAccount(username: string, password: string) {
  const result = await invokeAdmin<{ account: AdminAccount }>({ action: 'create', username, password });
  return result.account;
}

export async function createSuperadminAccount(username: string, password: string) {
  const result = await invokeAdmin<{ account: AdminAccount }>({ action: 'create-superadmin', username, password });
  return result.account;
}

export async function resetAdminPassword(userId: string, password: string) {
  await invokeAdmin<{ ok: true }>({ action: 'reset-password', userId, password });
}

export async function changeAdminPassword(password: string) {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { data, error } = await supabase.functions.invoke('change-admin-password', { body: { password } });
  if (error) throw new Error(error.message || 'Password could not be changed.');
  if (data?.error) throw new Error(String(data.error));
}
