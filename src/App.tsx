import { useCallback, useEffect, useRef, useState } from 'react';
import { AdminBillingView } from './components/AdminBillingView';
import { AdminAccessView, type StaffRole } from './components/AdminAccessView';
import { AdminPasswordChangeView } from './components/AdminPasswordChangeView';
import { CustomerBillingView } from './components/CustomerBillingView';
import { WIFI_TIER_PLANS } from './data/billingData';
import {
  createManagedCustomerAccount as createManagedAccountInSupabase,
  archivePlan as archivePlanInSupabase,
  createAnnouncement as createAnnouncementInSupabase,
  deleteAnnouncement as deleteAnnouncementInSupabase,
  loadAdminBillingData,
  loadAdminDashboardAnalytics,
  loadAdminRouterSummary,
  loadIspOperations,
  loadAnnouncements,
  loadManagedCustomerAccounts,
  loadPlans,
  manageManagedCustomerWifi,
  redeemVoucher as redeemVoucherFromSupabase,
  savePlan as savePlanToSupabase,
  saveVoucher,
  setAnnouncementPublished as setAnnouncementPublishedInSupabase,
} from './lib/billingRepository';
import { supabase, supabaseAdminWritesEnabled, supabaseConfigured } from './lib/supabase';
import { getMpesaPaymentStatus, reconnectMpesaPaymentByPhone, startMpesaPayment, startPppoePaymentPrompt } from './lib/mpesaPayments';
import { staffAuthEmail, usernameAuthEmail } from './lib/customerAuth';
import {
  createPppoeAccount as createPppoeAccountInSupabase,
  createPppoeProfile as createPppoeProfileInSupabase,
  extendManualPppoeAccount as extendManualPppoeAccountInSupabase,
  loadPppoeManagement,
  removePppoeAccount as removePppoeAccountInSupabase,
  setPppoeAccountEnabled as setPppoeAccountEnabledInSupabase,
  updatePppoeAccount as updatePppoeAccountInSupabase,
  updatePppoeProfile as updatePppoeProfileInSupabase,
} from './lib/pppoeRepository';
import {
  changeAdminPassword as changeAdminPasswordInSupabase,
  createAdminAccount as createAdminAccountInSupabase,
  createSuperadminAccount as createSuperadminAccountInSupabase,
  listAdminAccounts,
  resetAdminPassword as resetAdminPasswordInSupabase,
  type AdminAccount,
} from './lib/adminRepository';
import type { AdminRouterSummary } from './lib/billingRepository';
import type {
  AdminDashboardAnalytics,
  CustomerAnnouncement,
  CustomerReceipt,
  ManagedCustomerAccount,
  ManagedCustomerAccountAction,
  ManagedCustomerCreateInput,
  ManagedCustomerUpdateInput,
  IspOperationsData,
  MpesaTransaction,
  PppoeAccount,
  PppoeManualTerm,
  PppoePackageType,
  PppoeProfile,
  VoucherCodeRecord,
  WifiTierPlan,
} from './types/aura';

type AppRoute = 'customer' | 'admin' | 'superadmin';

function readStoredRecords<T>(key: string, fallback: T): T {
  try {
    const stored = window.localStorage.getItem(key);
    return stored ? JSON.parse(stored) as T : fallback;
  } catch {
    return fallback;
  }
}

function isVoucherExpired(voucher: VoucherCodeRecord, now = Date.now()) {
  const expiresAt = new Date(voucher.expiresAt.replace(' ', 'T')).getTime();
  return !Number.isFinite(expiresAt) || expiresAt <= now;
}

function routeFromPath(pathname: string): AppRoute {
  const path = pathname.replace(/\/+$/, '');
  return path === '/admin' ? 'admin' : path === '/superadmin' ? 'superadmin' : 'customer';
}

function planForTransaction(transaction: MpesaTransaction) {
  const legacyPlanIds: Record<string, string> = {
    'Daily unlimited': 'daily',
    'Weekly unlimited': 'weekly',
    'Monthly unlimited': 'monthly',
  };
  return WIFI_TIER_PLANS.find((plan) => plan.name === transaction.planName)
    ?? WIFI_TIER_PLANS.find((plan) => plan.id === legacyPlanIds[transaction.planName]);
}

export default function App() {
  const [route, setRoute] = useState<AppRoute>(() => routeFromPath(window.location.pathname));
  const [transactions, setTransactions] = useState(() =>
    supabaseConfigured ? [] : readStoredRecords<MpesaTransaction[]>('k-net.transactions', []),
  );
  const [vouchers, setVouchers] = useState(() =>
    supabaseConfigured ? [] : readStoredRecords<VoucherCodeRecord[]>('k-net.vouchers', []),
  );
  const [plans, setPlans] = useState(() => supabaseAdminWritesEnabled
    ? WIFI_TIER_PLANS
    : readStoredRecords<WifiTierPlan[]>('k-net.plans', WIFI_TIER_PLANS));
  const [isStaff, setIsStaff] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [adminRole, setAdminRole] = useState<StaffRole | null>(null);
  const [adminUsername, setAdminUsername] = useState('');
  const [mustChangePassword, setMustChangePassword] = useState(false);
  const [adminAccounts, setAdminAccounts] = useState<AdminAccount[]>([]);
  const [backendConnected, setBackendConnected] = useState(false);
  const [managedCustomerAccounts, setManagedCustomerAccounts] = useState<ManagedCustomerAccount[]>([]);
  const [pppoeProfiles, setPppoeProfiles] = useState<PppoeProfile[]>([]);
  const [pppoeAccounts, setPppoeAccounts] = useState<PppoeAccount[]>([]);
  const [announcements, setAnnouncements] = useState<CustomerAnnouncement[]>([]);
  const [routerSummary, setRouterSummary] = useState<AdminRouterSummary | null>(null);
  const [dashboardAnalytics, setDashboardAnalytics] = useState<AdminDashboardAnalytics | null>(null);
  const [dashboardAnalyticsLoading, setDashboardAnalyticsLoading] = useState(false);
  const [dashboardAnalyticsError, setDashboardAnalyticsError] = useState<string | null>(null);
  const [ispOperations, setIspOperations] = useState<IspOperationsData | null>(null);
  const [ispOperationsLoading, setIspOperationsLoading] = useState(false);
  const [ispOperationsError, setIspOperationsError] = useState<string | null>(null);
  const [customerUsername, setCustomerUsername] = useState<string | null>(null);
  const [customerReceipt, setCustomerReceipt] = useState<CustomerReceipt | null>(null);
  const dashboardAnalyticsRequest = useRef(false);
  const dashboardAnalyticsAuthorized = useRef(false);
  const refreshDashboardAnalytics = useCallback(async () => {
    if (!dashboardAnalyticsAuthorized.current) return;
    if (!supabase) {
      setDashboardAnalyticsError('Supabase is not configured for live dashboard analytics.');
      setDashboardAnalyticsLoading(false);
      return;
    }
    if (dashboardAnalyticsRequest.current) return;
    dashboardAnalyticsRequest.current = true;
    setDashboardAnalyticsLoading(true);
    try {
      const analytics = await loadAdminDashboardAnalytics();
      if (dashboardAnalyticsAuthorized.current) {
        setDashboardAnalytics(analytics);
        setDashboardAnalyticsError(null);
      }
    } catch (error) {
      console.error('Could not load admin dashboard analytics.', error);
      if (dashboardAnalyticsAuthorized.current) {
        setDashboardAnalyticsError(error instanceof Error ? error.message : 'Dashboard analytics could not be loaded.');
      }
    } finally {
      dashboardAnalyticsRequest.current = false;
      if (dashboardAnalyticsAuthorized.current) setDashboardAnalyticsLoading(false);
    }
  }, []);

  useEffect(() => {
    const currentPath = window.location.pathname.replace(/\/+$/, '') || '/';
    if (currentPath !== '/admin' && currentPath !== '/superadmin' && currentPath !== '/customer' && currentPath !== '/connected') {
      window.history.replaceState({}, '', '/customer');
    }

    const syncRoute = () => setRoute(routeFromPath(window.location.pathname));
    window.addEventListener('popstate', syncRoute);
    return () => window.removeEventListener('popstate', syncRoute);
  }, []);

  useEffect(() => {
    const client = supabase;
    if (!client) return;
    let active = true;
    let hasLocalPlanDraft = false;
    if (!supabaseAdminWritesEnabled) {
      try {
        hasLocalPlanDraft = window.localStorage.getItem('k-net.plans') !== null;
      } catch {
        // Local package edits remain in memory when browser storage is unavailable.
      }
    }
    const checkStaffAccess = async (userId: string | undefined) => {
      if (!userId) {
        if (active) {
          setIsStaff(false);
          setIsAdmin(false);
          setAdminRole(null);
          setAdminUsername('');
          setMustChangePassword(false);
          setCustomerUsername(null);
        }
        return;
      }
      const { data, error } = await client.from('profiles').select('role,username,must_change_password').eq('user_id', userId).maybeSingle();
      if (active) {
        const role: StaffRole | null = !error && (data?.role === 'admin' || data?.role === 'superadmin') ? data.role : null;
        const needsPasswordChange = Boolean(!error && data?.must_change_password);
        setAdminRole(role);
        setAdminUsername(role ? data?.username ?? '' : '');
        setMustChangePassword(needsPasswordChange);
        setIsStaff(!error && ['staff', 'admin', 'superadmin'].includes(data?.role ?? '') && !needsPasswordChange);
        setIsAdmin(!error && ['admin', 'superadmin'].includes(data?.role ?? '') && !needsPasswordChange);
        setCustomerUsername(!error && data?.role === 'customer' ? data.username : null);
      }
    };
    void client.auth.getSession().then(({ data }) => checkStaffAccess(data.session?.user.id));
    const { data: authState } = client.auth.onAuthStateChange((_event, session) => {
      window.setTimeout(() => { void checkStaffAccess(session?.user.id); }, 0);
    });
    void loadPlans().then((remotePlans) => {
      if (active) {
        if (remotePlans.length && (supabaseAdminWritesEnabled || !hasLocalPlanDraft)) setPlans(remotePlans);
        setBackendConnected(true);
      }
    }).catch((error) => {
      if (active) setBackendConnected(false);
      console.error('Could not load plans from Supabase.', error);
    });
    void loadAnnouncements().then((items) => {
      if (active) setAnnouncements(items);
    }).catch((error) => {
      console.error('Could not load customer announcements.', error);
    });
    return () => {
      active = false;
      authState.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    const client = supabase;
    if (!client) return;
    let active = true;
    const refreshAnnouncements = () => loadAnnouncements().then((items) => {
      if (active) setAnnouncements(items);
    }).catch((error) => {
      console.error('Could not refresh customer announcements.', error);
    });
    const refreshCustomerPlans = () => loadPlans().then((remotePlans) => {
      if (active && remotePlans.length) setPlans(remotePlans);
    }).catch((error) => {
      console.error('Could not refresh customer packages.', error);
    });
    const channel = client.channel('customer-announcement-updates')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'customer_announcements' }, () => { void refreshAnnouncements(); })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'wifi_plans' }, () => { void refreshCustomerPlans(); })
      .subscribe();
    const refreshTimer = window.setInterval(() => {
      void refreshAnnouncements();
      void refreshCustomerPlans();
    }, 30_000);
    return () => {
      active = false;
      window.clearInterval(refreshTimer);
      void client.removeChannel(channel);
    };
  }, []);

  useEffect(() => {
    const client = supabase;
    if (!client || !isStaff) return;
    let active = true;
    const refreshBillingData = () => loadAdminBillingData().then(async (data) => {
      if (!active) return;
      setTransactions(data.transactions);
      setVouchers(data.vouchers);
      setBackendConnected(true);
      const accounts = await loadManagedCustomerAccounts();
      if (active) setManagedCustomerAccounts(accounts);
      const notices = await loadAnnouncements(true);
      if (active) setAnnouncements(notices);
      void refreshRouterSummary().catch((error) => {
        console.error('Could not load MikroTik session summary.', error);
      });
    }).catch((error) => {
      console.error('Could not load billing records from Supabase.', error);
    });
    void refreshBillingData();
    const channel = client.channel('billing-admin-updates')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'transactions' }, () => { void refreshBillingData(); })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'voucher_codes' }, () => { void refreshBillingData(); })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'customer_announcements' }, () => { void refreshBillingData(); })
      .subscribe();
    return () => {
      active = false;
      void client.removeChannel(channel);
    };
  }, [isStaff]);

  useEffect(() => {
    if (!isAdmin) {
      dashboardAnalyticsAuthorized.current = false;
      setDashboardAnalytics(null);
      setDashboardAnalyticsLoading(false);
      setDashboardAnalyticsError(null);
      return;
    }

    dashboardAnalyticsAuthorized.current = true;
    const client = supabase;
    if (!client) {
      setDashboardAnalyticsError('Supabase is not configured for live dashboard analytics.');
      setDashboardAnalyticsLoading(false);
      return;
    }

    void refreshDashboardAnalytics();

    const channel = client.channel('admin-dashboard-analytics-updates');
    [
      'transactions',
      'profiles',
      'voucher_codes',
      'voucher_redemptions',
      'hotspot_access',
      'managed_hotspot_access',
      'pppoe_accounts',
      'pppoe_profiles',
    ].forEach((table) => {
      channel.on('postgres_changes', { event: '*', schema: 'public', table }, () => { void refreshDashboardAnalytics(); });
    });
    channel.subscribe();

    const refreshTimer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void refreshDashboardAnalytics();
    }, 60_000);
    return () => {
      dashboardAnalyticsAuthorized.current = false;
      window.clearInterval(refreshTimer);
      void client.removeChannel(channel);
    };
  }, [isAdmin, refreshDashboardAnalytics]);

  const refreshIspOperations = useCallback(async () => {
    if (!isStaff) return;
    setIspOperationsLoading(true);
    try {
      const data = await loadIspOperations();
      setIspOperations(data);
      setIspOperationsError(null);
    } catch (error) {
      setIspOperationsError(error instanceof Error ? error.message : 'ISP operations could not be loaded.');
    } finally {
      setIspOperationsLoading(false);
    }
  }, [isStaff]);

  useEffect(() => {
    if (!isStaff) {
      setIspOperations(null);
      setIspOperationsError(null);
      return;
    }
    void refreshIspOperations();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void refreshIspOperations();
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [isStaff, refreshIspOperations]);

  useEffect(() => {
    try {
      if (!supabaseConfigured) {
        window.localStorage.setItem('k-net.transactions', JSON.stringify(transactions));
        window.localStorage.setItem('k-net.vouchers', JSON.stringify(vouchers));
      }
      if (!supabaseAdminWritesEnabled) window.localStorage.setItem('k-net.plans', JSON.stringify(plans));
    } catch {
      // The current session remains usable when browser storage is unavailable.
    }
  }, [transactions, vouchers, plans]);

  useEffect(() => {
    const expireVouchers = () => setVouchers((current) => {
      const updated = current.map((voucher) =>
        voucher.status === 'available' && isVoucherExpired(voucher)
          ? { ...voucher, status: 'expired' as const }
          : voucher,
      );
      return updated.some((voucher, index) => voucher !== current[index]) ? updated : current;
    });
    expireVouchers();
    const timer = window.setInterval(expireVouchers, 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const redeemVoucher = async (code: string): Promise<CustomerReceipt | null> => {
    if (supabaseConfigured) {
      const receipt = await redeemVoucherFromSupabase(code);
      setVouchers((current) => current.map((item) => item.code === code
        ? { ...item, usedDevices: item.usedDevices + 1, status: item.usedDevices + 1 >= item.maxDevices ? 'redeemed' : 'available' }
        : item));
      setCustomerReceipt(receipt);
      return receipt;
    }
    const voucher = vouchers.find((item) => item.code === code && item.status === 'available');
    if (!voucher) return null;
    if (isVoucherExpired(voucher)) {
      setVouchers((current) => current.map((item) => item.code === code
        ? { ...item, status: 'expired' }
        : item));
      return null;
    }
    if (voucher.usedDevices >= voucher.maxDevices) {
      setVouchers((current) => current.map((item) => item.code === code
        ? { ...item, status: 'redeemed' }
        : item));
      return null;
    }

    setVouchers((current) => current.map((item) => item.code === code
      ? {
          ...item,
          usedDevices: item.usedDevices + 1,
          status: item.usedDevices + 1 >= item.maxDevices ? 'redeemed' : 'available',
        }
      : item));

    const receipt: CustomerReceipt = {
      reference: code,
      planName: voucher.planName,
      durationLabel: voucher.durationLabel,
      amountKsh: voucher.valueKsh,
      paymentMethod: 'Voucher',
    };
    setCustomerReceipt(receipt);
    return receipt;
  };

  const reconnectCode = (code: string): CustomerReceipt | null => {
    const transaction = transactions.find((item) =>
      item.receiptCode.toUpperCase() === code.toUpperCase() && item.status === 'completed',
    );
    if (!transaction) return null;
    const plan = planForTransaction(transaction);
    if (!plan) return null;
    const receipt: CustomerReceipt = {
      reference: transaction.receiptCode,
      planName: transaction.planName,
      durationLabel: plan.durationLabel,
      amountKsh: transaction.amountKsh,
      paymentMethod: 'M-Pesa',
    };
    setCustomerReceipt(receipt);
    return receipt;
  };

  const createVoucher = async (voucher: VoucherCodeRecord) => {
    if (supabaseConfigured && supabaseAdminWritesEnabled && isStaff) await saveVoucher(voucher);
    setVouchers((current) => [voucher, ...current]);
  };

  const updatePlan = async (plan: (typeof WIFI_TIER_PLANS)[number]) => {
    if (supabaseConfigured && supabaseAdminWritesEnabled && isStaff) await savePlanToSupabase(plan);
    setPlans((current) => {
      const exists = current.some((item) => item.id === plan.id);
      return exists ? current.map((item) => item.id === plan.id ? plan : item) : [...current, plan]
        .sort((left, right) => left.priceKsh - right.priceKsh);
    });
  };

  const removePlan = async (planId: string) => {
    if (supabaseConfigured && supabaseAdminWritesEnabled && isStaff) await archivePlanInSupabase(planId);
    setPlans((current) => current.filter((plan) => plan.id !== planId));
  };

  const createCustomerAnnouncement = async (title: string, body: string) => {
    const announcement = await createAnnouncementInSupabase(title, body);
    setAnnouncements((current) => [announcement, ...current]);
  };

  const setCustomerAnnouncementPublished = async (id: string, isPublished: boolean) => {
    await setAnnouncementPublishedInSupabase(id, isPublished);
    setAnnouncements((current) => current.map((item) => item.id === id ? { ...item, isPublished } : item));
  };

  const deleteCustomerAnnouncement = async (id: string) => {
    await deleteAnnouncementInSupabase(id);
    setAnnouncements((current) => current.filter((item) => item.id !== id));
  };

  const adminSignOut = async () => {
    if (supabase) await supabase.auth.signOut();
    setIsStaff(false);
    setIsAdmin(false);
    setAdminRole(null);
    setAdminUsername('');
    setMustChangePassword(false);
    setTransactions([]);
    setVouchers([]);
    setManagedCustomerAccounts([]);
    setPppoeProfiles([]);
    setPppoeAccounts([]);
    setRouterSummary(null);
    if (window.location.pathname !== '/customer') window.history.pushState({}, '', '/customer');
    setRoute('customer');
  };

  const adminLogin = async (username: string, password: string, expectedRole: StaffRole): Promise<string | null> => {
    if (!supabase) return 'Administrator sign-in is not configured.';
    await supabase.auth.signOut();
    const { data, error } = await supabase.auth.signInWithPassword({ email: staffAuthEmail(username), password });
    if (error || !data.user) return 'Username or password is incorrect.';
    const { data: profile, error: profileError } = await supabase.from('profiles')
      .select('role,username,must_change_password').eq('user_id', data.user.id).maybeSingle();
    if (profileError || !profile || !['admin', 'superadmin'].includes(profile.role)) {
      await supabase.auth.signOut();
      return 'This account does not have administrator access.';
    }
    if (profile.role !== expectedRole) {
      await supabase.auth.signOut();
      return profile.role === 'superadmin' ? 'Use the superadmin sign-in path.' : 'Use the admin sign-in path.';
    }
    setAdminRole(profile.role);
    setAdminUsername(profile.username ?? username.trim().toLowerCase());
    setMustChangePassword(Boolean(profile.must_change_password));
    setIsStaff(!profile.must_change_password);
    setIsAdmin(!profile.must_change_password);
    setCustomerUsername(null);
    return null;
  };

  const changeAdminPassword = async (password: string): Promise<string | null> => {
    try {
      await changeAdminPasswordInSupabase(password);
      setMustChangePassword(false);
      setIsStaff(true);
      setIsAdmin(true);
      const next: AppRoute = adminRole === 'superadmin' ? 'superadmin' : 'admin';
      const path = next === 'superadmin' ? '/superadmin' : '/admin';
      window.history.replaceState({}, '', path);
      setRoute(next);
      return null;
    } catch (error) {
      return error instanceof Error ? error.message : 'Password could not be changed.';
    }
  };

  const refreshAdminAccounts = useCallback(async () => {
    const accounts = await listAdminAccounts();
    setAdminAccounts(accounts);
  }, []);

  const refreshRouterSummary = useCallback(async () => {
    try {
      const summary = await loadAdminRouterSummary();
      setRouterSummary(summary);
    } catch (error) {
      console.error('Could not load MikroTik session summary.', error);
    }
  }, []);

  const refreshPppoeManagement = useCallback(async () => {
    const data = await loadPppoeManagement();
    setPppoeProfiles(data.profiles);
    setPppoeAccounts(data.accounts);
    return data;
  }, []);

  const createPppoeProfile = async (
    name: string,
    uploadMbps: number,
    downloadMbps: number,
    packageType: PppoePackageType,
    monthlyPriceKsh: number | null,
  ) => {
    const profile = await createPppoeProfileInSupabase(name, uploadMbps, downloadMbps, packageType, monthlyPriceKsh);
    setPppoeProfiles((current) => [profile, ...current]);
    return profile;
  };

  const updatePppoeProfile = async (
    profileId: string,
    uploadMbps: number,
    downloadMbps: number,
    monthlyPriceKsh: number | null,
  ) => {
    const profile = await updatePppoeProfileInSupabase(profileId, uploadMbps, downloadMbps, monthlyPriceKsh);
    setPppoeProfiles((current) => current.map((item) => item.id === profile.id ? profile : item));
    return profile;
  };

  const removePppoeAccount = async (accountId: string) => {
    const account = await removePppoeAccountInSupabase(accountId);
    setPppoeAccounts((current) => current.map((item) => item.id === account.id ? account : item));
    return account;
  };

  const createPppoeAccount = async (input: {
    customerName: string;
    username: string;
    phoneNumber: string;
    password: string;
    profileId: string;
    manualAccess: boolean;
    manualTerm: PppoeManualTerm;
  }) => {
    const account = await createPppoeAccountInSupabase(input);
    setPppoeAccounts((current) => [account, ...current]);
    return account;
  };

  const updatePppoeAccount = async (accountId: string, username: string, phoneNumber: string, profileId: string, password: string) => {
    const account = await updatePppoeAccountInSupabase(accountId, username, phoneNumber, profileId, password);
    setPppoeAccounts((current) => current.map((item) => item.id === account.id ? account : item));
    return account;
  };

  const setPppoeAccountEnabled = async (accountId: string, enabled: boolean) => {
    const account = await setPppoeAccountEnabledInSupabase(accountId, enabled);
    setPppoeAccounts((current) => current.map((item) => item.id === account.id ? account : item));
    return account;
  };

  const extendManualPppoeAccount = async (accountId: string, manualTerm: PppoeManualTerm) => {
    const account = await extendManualPppoeAccountInSupabase(accountId, manualTerm);
    setPppoeAccounts((current) => current.map((item) => item.id === account.id ? account : item));
    return account;
  };

  const createAdminAccount = async (username: string, password: string) => {
    await createAdminAccountInSupabase(username, password);
    await refreshAdminAccounts();
  };

  const createSuperadminAccount = async (username: string, password: string) => {
    await createSuperadminAccountInSupabase(username, password);
    await refreshAdminAccounts();
  };

  const resetAdminPassword = async (userId: string, password: string) => {
    await resetAdminPasswordInSupabase(userId, password);
    await refreshAdminAccounts();
  };

  const customerLogin = async (username: string, password: string): Promise<string | null> => {
    if (!supabase) return 'Customer account sign-in is not configured yet.';
    const { data, error } = await supabase.auth.signInWithPassword({
      email: usernameAuthEmail(username),
      password,
    });
    if (error || !data.user) return 'Username or password is incorrect.';
    const { data: profile, error: profileError } = await supabase
      .from('profiles').select('role,account_type,username,must_change_password,account_status').eq('user_id', data.user.id).maybeSingle();
    if (profileError || profile?.role !== 'customer' || profile.account_type !== 'managed') {
      await supabase.auth.signOut();
      return 'This account is not a managed customer account.';
    }
    if (profile.account_status === 'suspended') {
      await supabase.auth.signOut();
      return 'This customer account is suspended. Contact K NET support.';
    }
    if (profile.must_change_password) {
      await supabase.auth.signOut();
      return 'A temporary password was issued. Contact K NET support to complete password activation.';
    }
    setCustomerUsername(profile.username);
    setIsStaff(false);
    return null;
  };

  const getManagedWifiCredentials = async () => {
    if (!supabase) throw new Error('Managed Wi-Fi access is not configured.');
    for (let attempt = 0; attempt < 30; attempt += 1) {
      const { data, error } = await supabase.functions.invoke('managed-hotspot-login', { body: {} });
      if (error) throw new Error('Could not prepare Wi-Fi sign-in. Contact K NET support.');
      if (data?.username && data?.password) return { username: data.username as string, password: data.password as string };
      if (!data?.pending) throw new Error(data?.error ?? 'Managed Wi-Fi access is not available.');
      await new Promise((resolve) => window.setTimeout(resolve, 2000));
    }
    throw new Error('Your 10 Mbps Wi-Fi access is still being prepared. Keep this page open and sign in again shortly.');
  };

  const customerSignOut = async () => {
    if (supabase) await supabase.auth.signOut();
    setCustomerUsername(null);
  };

  const createManagedCustomer = async (input: ManagedCustomerCreateInput) => {
    const account = await createManagedAccountInSupabase(input);
    setManagedCustomerAccounts((current) => [account, ...current]);
  };

  const manageManagedWifi = async (
    userId: string,
    action: ManagedCustomerAccountAction,
    payload?: ManagedCustomerUpdateInput & { password?: string },
  ) => {
    await manageManagedCustomerWifi(userId, action, payload);
    setManagedCustomerAccounts(await loadManagedCustomerAccounts());
  };

  return (
    <div className="app-shell">
      {route !== 'customer' ? (
        !adminRole ? <AdminAccessView role={route} onSignIn={adminLogin} />
        : mustChangePassword ? <AdminPasswordChangeView role={adminRole} onChangePassword={changeAdminPassword} onSignOut={adminSignOut} />
        : route === 'superadmin' && adminRole !== 'superadmin'
          ? <AdminAccessView role="superadmin" onSignIn={adminLogin} />
          : adminRole === 'superadmin' || adminRole === 'admin'
            ? <AdminBillingView
              transactions={transactions}
              vouchers={vouchers}
              plans={plans}
              backendConnected={backendConnected}
              dashboardAnalytics={dashboardAnalytics}
              dashboardAnalyticsLoading={dashboardAnalyticsLoading}
              dashboardAnalyticsError={dashboardAnalyticsError}
              onRetryDashboardAnalytics={refreshDashboardAnalytics}
              ispOperations={ispOperations}
              ispOperationsLoading={ispOperationsLoading}
              ispOperationsError={ispOperationsError}
              onRetryIspOperations={refreshIspOperations}
              managedCustomerAccounts={managedCustomerAccounts}
              pppoeProfiles={pppoeProfiles}
              pppoeAccounts={pppoeAccounts}
              canCreateCustomerAccounts={isAdmin}
              canManagePppoe={isAdmin && supabaseAdminWritesEnabled}
              isSuperadmin={adminRole === 'superadmin'}
              adminAccounts={adminAccounts}
              announcements={announcements}
              routerSummary={routerSummary}
              onSavePlan={updatePlan}
              onRemovePlan={removePlan}
              onCreateVoucher={createVoucher}
              onCreateCustomerAccount={createManagedCustomer}
              onManagedAccountAction={manageManagedWifi}
              onLoadPppoeManagement={refreshPppoeManagement}
              onCreatePppoeProfile={createPppoeProfile}
              onUpdatePppoeProfile={updatePppoeProfile}
              onCreatePppoeAccount={createPppoeAccount}
              onUpdatePppoeAccount={updatePppoeAccount}
              onSetPppoeAccountEnabled={setPppoeAccountEnabled}
              onExtendManualPppoeAccount={extendManualPppoeAccount}
              onRemovePppoeAccount={removePppoeAccount}
              onStartPppoePaymentPrompt={startPppoePaymentPrompt}
              onGetPaymentStatus={getMpesaPaymentStatus}
              onLoadAdminAccounts={refreshAdminAccounts}
              onCreateAdminAccount={createAdminAccount}
              onCreateSuperadminAccount={createSuperadminAccount}
              onResetAdminPassword={resetAdminPassword}
              onCreateAnnouncement={createCustomerAnnouncement}
              onSetAnnouncementPublished={setCustomerAnnouncementPublished}
              onDeleteAnnouncement={deleteCustomerAnnouncement}
              onRefreshRouterSummary={refreshRouterSummary}
              onSignOut={adminSignOut}
            />
            : <AdminAccessView role="admin" onSignIn={adminLogin} />
      ) : (
        <CustomerBillingView
          plans={plans}
          announcements={announcements.filter((item) => item.isPublished)}
          receipt={customerReceipt}
          onStartPayment={startMpesaPayment}
          onGetPaymentStatus={getMpesaPaymentStatus}
          onReconnectAccount={(phone, context) => reconnectMpesaPaymentByPhone(phone, context)}
          onRedeemVoucher={redeemVoucher}
          onReconnectCode={reconnectCode}
          paymentStatusLookupEnabled={supabaseConfigured}
          customerUsername={customerUsername}
          onCustomerSignIn={customerLogin}
          onGetManagedWifiCredentials={getManagedWifiCredentials}
          onCustomerSignOut={customerSignOut}
          onClearReceipt={() => setCustomerReceipt(null)}
        />
      )}
    </div>
  );
}
