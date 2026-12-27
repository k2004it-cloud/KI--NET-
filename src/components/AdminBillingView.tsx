import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowDownRight,
  ArrowRight,
  Bell,
  CalendarDays,
  ChevronDown,
  Download,
  ExternalLink,
  LayoutDashboard,
  Megaphone,
  Menu,
  Network,
  Package,
  Plus,
  ReceiptText,
  Search,
  ShieldCheck,
  Ticket,
  UserPlus,
  Users,
  WalletCards,
  Wifi,
  X,
} from 'lucide-react';
import type {
  ManagedCustomerAccount,
  ManagedCustomerAccountAction,
  CustomerAnnouncement,
  MpesaTransaction,
  VoucherCodeRecord,
  PppoeAccount,
  PppoePackageType,
  PppoeProfile,
  WifiTierPlan,
} from '../types/aura';
import type { AdminAccount } from '../lib/adminRepository';
import type { AdminRouterSummary } from '../lib/billingRepository';
import type { MpesaPaymentStart, MpesaPaymentStatus } from '../lib/mpesaPayments';
import { formatKsh } from './KshCurrency';
import { SystemFooter } from './SystemFooter';
import { ManagedCustomerAccountsView } from './ManagedCustomerAccountsView';
import { AdminPackageManagementView } from './AdminPackageManagementView';
import { AdminAccountManagementPanel } from './AdminAccountManagementPanel';
import { AdminPwaInstallButton } from './AdminPwaInstallButton';
import { AdminAnnouncementsView } from './AdminAnnouncementsView';
import { PppoeManagementView } from './PppoeManagementView';

interface AdminBillingViewProps {
  transactions: MpesaTransaction[];
  vouchers: VoucherCodeRecord[];
  plans: WifiTierPlan[];
  managedCustomerAccounts: ManagedCustomerAccount[];
  pppoeProfiles: PppoeProfile[];
  pppoeAccounts: PppoeAccount[];
  canCreateCustomerAccounts: boolean;
  canManagePppoe: boolean;
  isSuperadmin: boolean;
  adminAccounts: AdminAccount[];
  announcements: CustomerAnnouncement[];
  routerSummary: AdminRouterSummary | null;
  backendConnected: boolean;
  onSavePlan: (plan: WifiTierPlan) => Promise<void>;
  onRemovePlan: (planId: string) => Promise<void>;
  onCreateVoucher: (voucher: VoucherCodeRecord) => Promise<void>;
  onCreateCustomerAccount: (username: string, password: string) => Promise<void>;
  onManagedAccountAction: (userId: string, action: ManagedCustomerAccountAction) => Promise<void>;
  onLoadPppoeManagement: () => Promise<unknown>;
  onCreatePppoeProfile: (name: string, uploadMbps: number, downloadMbps: number, packageType: PppoePackageType, monthlyPriceKsh: number | null) => Promise<PppoeProfile>;
  onUpdatePppoeProfilePrice: (profileId: string, monthlyPriceKsh: number) => Promise<PppoeProfile>;
  onCreatePppoeAccount: (input: { customerName: string; username: string; phoneNumber: string; password: string; profileId: string }) => Promise<PppoeAccount>;
  onUpdatePppoeAccount: (accountId: string, username: string, phoneNumber: string, profileId: string, password: string) => Promise<PppoeAccount>;
  onSetPppoeAccountEnabled: (accountId: string, enabled: boolean) => Promise<PppoeAccount>;
  onRenewPppoeAccount: (accountId: string) => Promise<PppoeAccount>;
  onStartPppoeRenewal: (phone: string) => Promise<MpesaPaymentStart>;
  onGetPaymentStatus: (receiptCode: string) => Promise<MpesaPaymentStatus>;
  onLoadAdminAccounts: () => Promise<void>;
  onCreateAdminAccount: (username: string, password: string) => Promise<void>;
  onCreateSuperadminAccount: (username: string, password: string) => Promise<void>;
  onResetAdminPassword: (userId: string, password: string) => Promise<void>;
  onCreateAnnouncement: (title: string, body: string) => Promise<void>;
  onSetAnnouncementPublished: (id: string, isPublished: boolean) => Promise<void>;
  onDeleteAnnouncement: (id: string) => Promise<void>;
  onRefreshRouterSummary: () => Promise<void>;
  onSignOut: () => Promise<void>;
}

const navGroups = [
  {
    title: '',
    items: [{ id: 'overview', label: 'Overview', icon: LayoutDashboard, target: 'overview' }],
  },
  {
    title: 'Customer access',
    items: [
      { id: 'customer-list', label: 'Customers', icon: Users, target: 'customer-list' },
      { id: 'customers', label: 'Managed accounts', icon: Users, target: 'customers' },
      { id: 'vouchers', label: 'Vouchers', icon: Ticket, target: 'vouchers' },
    ],
  },
  {
    title: 'Billing',
    items: [
      { id: 'packages', label: 'Packages', icon: Package, target: 'packages' },
      { id: 'mpesa-transactions', label: 'M-Pesa Transactions', icon: ReceiptText, target: 'transactions' },
    ],
  },
  {
    title: 'Customer communication',
    items: [
      { id: 'announcements', label: 'Announcements', icon: Megaphone, target: 'announcements' },
    ],
  },
  {
    title: 'Network management',
    items: [
      { id: 'network-status', label: 'Network status', icon: Wifi, target: 'network-status' },
      { id: 'pppoe', label: 'PPPoE access', icon: Network, target: 'pppoe' },
    ],
  },
  {
    title: 'Reports & analytics',
    items: [
      { id: 'reports', label: 'Reports', icon: ReceiptText, target: 'reports' },
    ],
  },
  {
    title: 'System',
    items: [
      { id: 'admin-accounts', label: 'Admin accounts', icon: ShieldCheck, target: 'admin-accounts' },
    ],
  },
];

function createVoucherCode(existingCodes: Set<string>) {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  do {
    const randomBytes = crypto.getRandomValues(new Uint8Array(8));
    const first = Array.from(randomBytes.slice(0, 4), (byte) => alphabet[byte % alphabet.length]).join('');
    const second = Array.from(randomBytes.slice(4), (byte) => alphabet[byte % alphabet.length]).join('');
    code = `WIFI-${first}-${second}`;
  } while (existingCodes.has(code));
  return code;
}

function exportCsv(transactions: MpesaTransaction[]) {
  const escapeCsv = (value: string) => `"${value.replace(/"/g, '""')}"`;
  const rows = [
    ['Receipt', 'Customer', 'Phone', 'Plan', 'Device', 'Amount KSh', 'Status', 'Date'].join(','),
    ...transactions.map((transaction) => [
      transaction.receiptCode,
      transaction.subscriberName,
      transaction.phoneNumber,
      transaction.planName,
      transaction.deviceName || transaction.deviceMac || '',
      transaction.amountKsh,
      transaction.status,
      transaction.timestamp,
    ].map((value) => escapeCsv(String(value))).join(',')),
  ];
  const url = URL.createObjectURL(new Blob([rows.join('\r\n')], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'k-net-transactions.csv';
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function AdminBillingView({
  transactions,
  vouchers,
  plans,
  managedCustomerAccounts,
  pppoeProfiles,
  pppoeAccounts,
  canCreateCustomerAccounts,
  canManagePppoe,
  isSuperadmin,
  adminAccounts,
  announcements,
  routerSummary,
  backendConnected,
  onSavePlan,
  onRemovePlan,
  onCreateVoucher,
  onCreateCustomerAccount,
  onManagedAccountAction,
  onLoadPppoeManagement,
  onCreatePppoeProfile,
  onUpdatePppoeProfilePrice,
  onCreatePppoeAccount,
  onUpdatePppoeAccount,
  onSetPppoeAccountEnabled,
  onRenewPppoeAccount,
  onStartPppoeRenewal,
  onGetPaymentStatus,
  onLoadAdminAccounts,
  onCreateAdminAccount,
  onCreateSuperadminAccount,
  onResetAdminPassword,
  onCreateAnnouncement,
  onSetAnnouncementPublished,
  onDeleteAnnouncement,
  onRefreshRouterSummary,
  onSignOut,
}: AdminBillingViewProps) {
  const [query, setQuery] = useState('');
  const [selectedPlanId, setSelectedPlanId] = useState(plans[0]?.id ?? '');
  const [copiedCode, setCopiedCode] = useState('');
  const [copyError, setCopyError] = useState('');
  const [activeNav, setActiveNav] = useState('overview');
  const [quickActionsOpen, setQuickActionsOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const [chartRange, setChartRange] = useState<7 | 30 | 90>(30);
  const [routerStatusBusy, setRouterStatusBusy] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const settledAmount = transactions
    .filter((transaction) => transaction.status === 'completed')
    .reduce((total, transaction) => total + transaction.amountKsh, 0);
  const activeVoucherCount = vouchers.filter((voucher) => voucher.status === 'available').length;
  const pendingCount = transactions.filter((transaction) => transaction.status === 'processing').length;
  const filteredTransactions = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    if (!normalizedQuery) return transactions;
    return transactions.filter((transaction) =>
      [transaction.receiptCode, transaction.subscriberName, transaction.phoneNumber, transaction.planName, transaction.deviceName ?? '', transaction.deviceMac ?? '']
        .some((value) => value.toLowerCase().includes(normalizedQuery)),
    );
  }, [query, transactions]);
  const todayKey = new Intl.DateTimeFormat('sv-SE').format(now);
  const revenueToday = transactions
    .filter((transaction) => transaction.status === 'completed' && transaction.timestamp.startsWith(todayKey))
    .reduce((total, transaction) => total + transaction.amountKsh, 0);
  const dailyRevenue = useMemo(() => {
    const today = new Date(`${todayKey}T12:00:00+03:00`);
    const days = Array.from({ length: chartRange }, (_, index) => {
      const day = new Date(today);
      day.setDate(day.getDate() - (chartRange - index - 1));
      return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Africa/Nairobi' }).format(day);
    });
    const totals = new Map(days.map((day) => [day, 0]));
    transactions.forEach((transaction) => {
      const day = transaction.timestamp.slice(0, 10);
      if (transaction.status === 'completed' && totals.has(day)) {
        totals.set(day, (totals.get(day) ?? 0) + transaction.amountKsh);
      }
    });
    return days.map((day) => ({ day, amount: totals.get(day) ?? 0 }));
  }, [chartRange, todayKey, transactions]);
  const maxDailyRevenue = Math.max(1, ...dailyRevenue.map((item) => item.amount));
  const chartPoints = dailyRevenue.map((item, index) => ({
    ...item,
    x: 28 + index * (544 / Math.max(1, dailyRevenue.length - 1)),
    y: 170 - (item.amount / maxDailyRevenue) * 132,
  }));
  const revenueLine = chartPoints.map((point, index) => `${index ? 'L' : 'M'} ${point.x} ${point.y}`).join(' ');
  const revenueArea = `${revenueLine} L 572 178 L 28 178 Z`;
  const completedPaymentCount = transactions.filter((transaction) => transaction.status === 'completed').length;
  const salesByPlan = new Map<string, number>();
  transactions.filter((transaction) => transaction.status === 'completed').forEach((transaction) => {
    salesByPlan.set(transaction.planName, (salesByPlan.get(transaction.planName) ?? 0) + 1);
  });
  const topPlans = plans
    .map((plan) => ({ ...plan, sales: salesByPlan.get(plan.name) ?? 0 }))
    .sort((left, right) => right.sales - left.sales || left.priceKsh - right.priceKsh)
    .slice(0, 4);
  const customerRows = useMemo(() => {
    const customers = new Map<string, { phoneNumber: string; completedPayments: number; totalPaid: number; latest: MpesaTransaction }>();
    transactions.forEach((transaction) => {
      const current = customers.get(transaction.phoneNumber) ?? {
        phoneNumber: transaction.phoneNumber,
        completedPayments: 0,
        totalPaid: 0,
        latest: transaction,
      };
      if (transaction.status === 'completed') {
        current.completedPayments += 1;
        current.totalPaid += transaction.amountKsh;
      }
      if (transaction.timestamp > current.latest.timestamp) current.latest = transaction;
      customers.set(transaction.phoneNumber, current);
    });
    return [...customers.values()].sort((left, right) => right.latest.timestamp.localeCompare(left.latest.timestamp));
  }, [transactions]);

  useEffect(() => {
    const handleSearchShortcut = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', handleSearchShortcut);
    return () => window.removeEventListener('keydown', handleSearchShortcut);
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => { void onRefreshRouterSummary(); }, 30_000);
    return () => window.clearInterval(timer);
  }, [onRefreshRouterSummary]);

  const issueVoucher = async () => {
    const plan = plans.find((item) => item.id === selectedPlanId);
    if (!plan) return;
    const now = new Date();
    const expiration = new Date(now.getTime() + plan.durationHours * 60 * 60 * 1000);
    const formatDate = (date: Date) => date.toLocaleString('sv-SE', { hour12: false }).slice(0, 16);
    const code = createVoucherCode(new Set(vouchers.map((voucher) => voucher.code)));
    const voucher: VoucherCodeRecord = {
      code,
      planId: plan.id,
      planName: plan.name,
      valueKsh: plan.priceKsh,
      durationLabel: plan.durationLabel,
      maxDevices: plan.deviceLimit,
      usedDevices: 0,
      createdAt: formatDate(now),
      expiresAt: formatDate(expiration),
      status: 'available',
    };
    try {
      await onCreateVoucher(voucher);
    } catch (error) {
      setCopyError(error instanceof Error ? error.message : 'Voucher could not be saved.');
      return;
    }
    setQuickActionsOpen(false);
    setActiveNav('vouchers');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const selectNavigation = (id: string, _target?: string) => {
    setActiveNav(id);
    setSidebarOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const copyVoucher = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(code);
      setCopyError('');
      window.setTimeout(() => setCopiedCode(''), 1500);
    } catch (error) {
      setCopyError('Clipboard unavailable. Select and copy the code.');
      console.error('Could not copy voucher code.', error);
    }
  };

  const displayDate = new Intl.DateTimeFormat('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(now);
  const displayTime = new Intl.DateTimeFormat('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  }).format(now);
  const visibleNavGroups = navGroups
    .map((group) => ({ ...group, items: group.items.filter((item) => item.id !== 'admin-accounts' || isSuperadmin) }))
    .filter((group) => group.items.length > 0);
  const currentNavItem = visibleNavGroups.flatMap((group) => group.items).find((item) => item.id === activeNav);
  const currentPageTitle = currentNavItem?.label ?? 'Overview';
  const showOverview = activeNav === 'overview';
  const showCustomerAccounts = activeNav === 'customers';
  const showCustomerList = activeNav === 'customer-list';
  const showTransactions = activeNav === 'mpesa-transactions';
  const showReports = activeNav === 'reports';
  const showPackages = activeNav === 'packages';
  const showVouchers = activeNav === 'vouchers';
  const showAdminAccounts = activeNav === 'admin-accounts' && isSuperadmin;
  const showAnnouncements = activeNav === 'announcements';
  const showNetworkStatus = activeNav === 'network-status';
  const showPppoe = activeNav === 'pppoe';
  const overviewDescription = 'Manage K NET Wi-Fi packages, customer payments, vouchers, and accounts.';
  const pageDescription = showAdminAccounts
    ? 'Create and maintain administrator accounts.'
    : showPppoe
      ? 'Create MikroTik PPP profiles and manage customer PPPoE credentials.'
    : showAnnouncements
      ? 'Publish service updates directly to the customer portal.'
    : showNetworkStatus
      ? 'View MikroTik sessions and the paid-access provisioning queue.'
    : showReports
      ? 'Review payment performance and export the available transaction records.'
    : showCustomerList
      ? 'Customer records derived from recent M-Pesa purchases.'
    : showCustomerAccounts
      ? 'Create customer accounts for network access.'
      : showTransactions
        ? 'Review completed, pending, and failed M-Pesa payments.'
        : showPackages
          ? 'Manage the Wi-Fi packages customers can purchase.'
          : showVouchers
            ? 'Create and track Wi-Fi access vouchers.'
            : overviewDescription;

  return (
    <main className="admin-console">
      <aside className={`admin-sidebar${sidebarOpen ? ' is-open' : ''}`}>
        <a href={isSuperadmin ? '/superadmin' : '/admin'} className="admin-brand">
          <span className="admin-brand-mark"><Wifi size={24} /></span>
          <span className="admin-brand-copy"><strong>K NET</strong><small>{isSuperadmin ? 'SUPERADMIN CONSOLE' : 'ADMIN CONSOLE'}</small></span>
        </a>
        <button type="button" className="sidebar-close" aria-label="Close navigation" onClick={() => setSidebarOpen(false)}>
          <X size={18} />
        </button>
        <nav className="admin-side-nav" aria-label="Admin navigation">
          {visibleNavGroups.map((group, groupIndex) => (
            <div className={`nav-group${group.title ? ' has-title' : ''}`} key={group.title || group.items[0].id}>
              {group.title && <span className="nav-group-title">{group.title}</span>}
              {group.items.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    type="button"
                    key={item.id}
                    className={`side-nav-item${activeNav === item.id ? ' is-active' : ''}`}
                    aria-current={activeNav === item.id ? 'page' : undefined}
                    onClick={() => selectNavigation(item.id, item.target)}
                  >
                    <Icon size={15} strokeWidth={1.8} />
                    <span>{item.label}</span>
                    {item.id === 'mpesa-transactions' && pendingCount > 0 && <b className="side-nav-badge">{pendingCount}</b>}
                  </button>
                );
              })}
              {groupIndex < navGroups.length - 1 && <span className="nav-divider" />}
            </div>
          ))}
        </nav>
        <div className="sidebar-footer">
          <span className="sidebar-online-dot" />
          <span>{backendConnected ? 'Supabase connected' : 'Browser storage'}</span>
          <small>{backendConnected ? 'Live database' : 'Local only'}</small>
        </div>
      </aside>

      <div className="admin-workspace">
        <header className="admin-topbar">
          <button type="button" className="mobile-menu-button" aria-label="Open navigation" onClick={() => setSidebarOpen(true)}>
            <Menu size={19} />
          </button>
          <label className="global-search">
            <Search size={16} />
            <input
              ref={searchInputRef}
              type="search"
              placeholder="Search customer accounts and payments..."
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
            <kbd>Ctrl K</kbd>
          </label>
          <div className="topbar-spacer" />
          <AdminPwaInstallButton />
          <span className="top-system-status"><i /> {backendConnected ? 'Supabase' : 'Local only'}</span>
          <div className="topbar-popover-wrap">
            <button type="button" className="top-icon-button" aria-label="Notifications" onClick={() => setNotificationsOpen((open) => !open)}>
              <Bell size={17} />
              {pendingCount > 0 && <b>{pendingCount}</b>}
            </button>
            {notificationsOpen && (
              <div className="top-popover notification-popover">
                <strong>Notifications</strong>
                {pendingCount ? <p>{pendingCount} M-Pesa payment(s) awaiting confirmation.</p> : <p>No payments are waiting for review.</p>}
                <button type="button" onClick={() => { setNotificationsOpen(false); selectNavigation('mpesa-transactions', 'transactions'); }}>
                  View transactions
                </button>
              </div>
            )}
          </div>
          <div className="topbar-popover-wrap">
            <button type="button" className="admin-profile" aria-expanded={profileOpen} onClick={() => setProfileOpen((open) => !open)}>
            <span className="profile-avatar">{isSuperadmin ? 'S' : 'A'}</span>
            <span><strong>{isSuperadmin ? 'Superadmin' : 'Admin'}</strong><small>{isSuperadmin ? 'System maintenance' : 'Administrator'}</small></span>
            <ChevronDown size={14} />
            </button>
            {profileOpen && (
              <div className="top-popover profile-popover">
                <strong>{isSuperadmin ? 'Superadmin' : 'Administrator'}</strong>
                <p>Signed in with {isSuperadmin ? 'superadmin' : 'admin'} access.</p>
                <button type="button" onClick={() => { setProfileOpen(false); void onSignOut(); }}>
                  Sign out
                </button>
              </div>
            )}
          </div>
        </header>

        <div className="admin-content">
          <section className="dashboard-heading" id="overview">
            <div>
              <h1>{currentPageTitle}</h1>
              <p>{pageDescription}</p>
            </div>
            <div className="dashboard-actions">
              <div className="dashboard-date">
                <CalendarDays size={18} />
                <span>{displayDate}<small>{displayTime}</small></span>
              </div>
              <div className="topbar-popover-wrap">
                <button type="button" className="quick-action-button" onClick={() => setQuickActionsOpen((open) => !open)}>
                  <Plus size={16} /> Quick Actions <ChevronDown size={14} />
                </button>
                {quickActionsOpen && (
                  <div className="top-popover quick-actions-popover">
                    <button type="button" onClick={() => { void issueVoucher(); }}><Ticket size={15} /> Create voucher</button>
                    <button type="button" onClick={() => { exportCsv(filteredTransactions); setQuickActionsOpen(false); }}>
                      <Download size={15} /> Export transactions
                    </button>
                  </div>
                )}
              </div>
            </div>
          </section>

          {(showOverview || showReports) && <section className="dashboard-metrics" aria-label="Business summary">
            <article className="dashboard-metric">
              <span className="metric-icon"><WalletCards size={19} /></span>
              <div><small>Revenue in recent records</small><strong>{formatKsh(settledAmount)}</strong></div>
            </article>
            <article className="dashboard-metric">
              <span className="metric-icon"><ReceiptText size={19} /></span>
              <div><small>Revenue today</small><strong>{formatKsh(revenueToday)}</strong></div>
            </article>
            <article className="dashboard-metric">
              <span className="metric-icon"><ReceiptText size={19} /></span>
              <div><small>Payments pending</small><strong>{pendingCount}</strong></div>
            </article>
            <article className="dashboard-metric">
              <span className="metric-icon"><ReceiptText size={19} /></span>
              <div><small>Completed payments</small><strong>{completedPaymentCount}</strong></div>
            </article>
            <article className="dashboard-metric">
              <span className="metric-icon"><Ticket size={19} /></span>
              <div><small>Available vouchers</small><strong>{activeVoucherCount}</strong></div>
            </article>
            <article className="dashboard-metric">
              <span className="metric-icon"><Users size={19} /></span>
              <div><small>Managed accounts</small><strong>{managedCustomerAccounts.length}</strong></div>
            </article>
          </section>}

          {(showOverview || showReports) && <section className={`analytics-grid admin-overview-analytics${showReports ? ' is-focused-view' : ''}`}>
            <article className="dashboard-panel chart-panel">
              <div className="panel-heading">
                <div><h2>Revenue overview</h2><p>Confirmed payments in loaded records</p></div>
                <select aria-label="Revenue chart range" value={chartRange} onChange={(event) => setChartRange(Number(event.target.value) as 7 | 30 | 90)}>
                  <option value={7}>Last 7 days</option>
                  <option value={30}>Last 30 days</option>
                  <option value={90}>Last 90 days</option>
                </select>
              </div>
              <div className="admin-revenue-chart">
                <div className="admin-chart-axis-labels"><span>{formatKsh(maxDailyRevenue)}</span><span>{formatKsh(Math.round(maxDailyRevenue / 2))}</span><span>KSh 0</span></div>
                <svg viewBox="0 0 600 200" role="img" aria-label={`Confirmed revenue by day, total ${formatKsh(dailyRevenue.reduce((sum, item) => sum + item.amount, 0))}`}>
                  <defs><linearGradient id="admin-revenue-fill" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor="#ffc928" stopOpacity=".34" /><stop offset="100%" stopColor="#ffc928" stopOpacity=".02" /></linearGradient></defs>
                  {[38, 104, 170].map((y) => <line key={y} x1="28" y1={y} x2="572" y2={y} className="admin-revenue-gridline" />)}
                  {chartPoints.length > 1 && <>
                    <path d={revenueArea} fill="url(#admin-revenue-fill)" />
                    <path d={revenueLine} className="admin-revenue-line" />
                    {chartPoints.filter((_, index) => index === 0 || index === chartPoints.length - 1 || index % Math.ceil(chartPoints.length / 6) === 0).map((point) => (
                      <circle key={point.day} cx={point.x} cy={point.y} r="3" className="admin-revenue-dot"><title>{point.day}: {formatKsh(point.amount)}</title></circle>
                    ))}
                  </>}
                </svg>
              </div>
              <div className="admin-revenue-dates"><span>{dailyRevenue[0]?.day}</span><strong>{formatKsh(dailyRevenue.reduce((sum, item) => sum + item.amount, 0))} total</strong><span>{dailyRevenue.at(-1)?.day}</span></div>
            </article>

            <article className="dashboard-panel dashboard-quick-actions">
              <div className="panel-heading"><h2>Quick actions</h2></div>
              <div className="quick-action-list">
                <button type="button" className="is-primary" onClick={() => selectNavigation('customers')}><UserPlus size={16} /> Add customer account</button>
                <button type="button" onClick={() => selectNavigation('packages')}><Package size={16} /> Create package</button>
                <button type="button" onClick={() => selectNavigation('mpesa-transactions')}><ReceiptText size={16} /> Review payments</button>
                <button type="button" onClick={() => { void issueVoucher(); }}><Ticket size={16} /> Issue voucher</button>
                <a href="/customer" target="_blank" rel="noreferrer"><ExternalLink size={16} /> Open customer page</a>
              </div>
            </article>
          </section>}

          {showOverview && <section className="overview-lower-grid">
            <article className="dashboard-panel packages-panel" id="packages">
              <div className="panel-heading"><h2>Top packages</h2><button type="button" className="panel-link" onClick={() => selectNavigation('packages')}>Manage packages <ArrowRight size={12} /></button></div>
              <div className="package-rank-list">
                {topPlans.map((plan, index) => (
                  <div className="package-rank-row" key={plan.id}>
                    <span className="rank-number">{index + 1}</span><strong>{plan.name}</strong>
                    <small>{formatKsh(plan.priceKsh)}</small><span className="rank-track"><i style={{ width: `${topPlans[0]?.sales ? Math.max(6, (plan.sales / topPlans[0].sales) * 100) : 0}%` }} /></span>
                    <small>{plan.sales} sold</small>
                  </div>
                ))}
                {!plans.length && <p className="empty-table">No Wi-Fi packages configured.</p>}
              </div>
            </article>
            <article className="dashboard-panel admin-system-panel">
              <div className="panel-heading"><h2>System status</h2><Activity size={17} /></div>
              <div className="admin-status-list">
                <div><span><i className={backendConnected ? 'is-online' : 'is-offline'} />Database</span><strong>{backendConnected ? 'Connected' : 'Unavailable'}</strong></div>
                <div><span><i className={pendingCount ? 'is-pending' : 'is-online'} />Payment records</span><strong>{pendingCount ? `${pendingCount} pending` : 'Up to date'}</strong></div>
                <div><span><i className="is-online" />Admin access</span><strong>Authorized</strong></div>
                <div><span><i className={routerSummary?.activeSessions ? 'is-online' : 'is-pending'} />Router sessions</span><strong>{routerSummary ? routerSummary.activeSessions : '—'}</strong></div>
              </div>
            </article>
            <article className="dashboard-panel admin-activity-panel">
              <div className="panel-heading"><h2>Recent activity</h2><Bell size={17} /></div>
              <div className="admin-activity-list">
                {pendingCount > 0 && <div><i className="is-pending" /><span><strong>{pendingCount} payment{pendingCount === 1 ? '' : 's'} awaiting confirmation</strong><small>Check M-Pesa transactions</small></span></div>}
                {transactions.find((item) => item.status === 'completed') && <div><i className="is-online" /><span><strong>Latest payment confirmed</strong><small>{formatKsh(transactions.find((item) => item.status === 'completed')!.amountKsh)} · {transactions.find((item) => item.status === 'completed')!.planName}</small></span></div>}
                <div><i className="is-info" /><span><strong>{activeVoucherCount} vouchers available</strong><small>Ready for customer redemption</small></span></div>
                {!transactions.length && <p>No payment activity has been recorded yet.</p>}
              </div>
            </article>
          </section>}

          {showPackages && <AdminPackageManagementView plans={plans} onSavePlan={onSavePlan} onRemovePlan={onRemovePlan} />}

          {showPppoe && <PppoeManagementView
            profiles={pppoeProfiles}
            accounts={pppoeAccounts}
            canManage={canManagePppoe}
            onLoad={onLoadPppoeManagement}
            onCreateProfile={onCreatePppoeProfile}
            onUpdateProfilePrice={onUpdatePppoeProfilePrice}
            onCreateAccount={onCreatePppoeAccount}
            onUpdateAccount={onUpdatePppoeAccount}
            onSetAccountEnabled={onSetPppoeAccountEnabled}
            onRenewAccount={onRenewPppoeAccount}
            onStartRenewalPrompt={onStartPppoeRenewal}
            onGetPaymentStatus={onGetPaymentStatus}
          />}

          {showAnnouncements && <AdminAnnouncementsView
            announcements={announcements}
            backendConnected={backendConnected}
            onCreate={onCreateAnnouncement}
            onSetPublished={onSetAnnouncementPublished}
            onDelete={onDeleteAnnouncement}
          />}

          {showNetworkStatus && <section className="dashboard-panel admin-network-status-panel">
            <div className="panel-heading"><div><h2>MikroTik network status</h2><p>Active session counts refresh every 30 seconds.</p></div><button type="button" className="quick-action-button" disabled={routerStatusBusy} onClick={async () => { setRouterStatusBusy(true); try { await onRefreshRouterSummary(); } finally { setRouterStatusBusy(false); } }}><Activity size={14} />{routerStatusBusy ? 'Refreshing…' : 'Refresh status'}</button></div>
            <div className="network-status-grid">
              <article><span className="metric-icon"><Wifi size={18} /></span><small>Active verified sessions</small><strong>{routerSummary?.activeSessions ?? '—'}</strong></article>
              <article><span className="metric-icon"><ReceiptText size={18} /></span><small>Access provisioning</small><strong>{routerSummary?.pendingAccess ?? '—'}</strong></article>
              <article><span className="metric-icon"><Activity size={18} /></span><small>Retry required</small><strong>{routerSummary?.retryRequired ?? '—'}</strong></article>
            </div>
            <p className="network-status-note">A payment is not counted as connected until the router reports the customer's active HotSpot session. Last session check: {routerSummary?.latestSessionCheck ? new Date(routerSummary.latestSessionCheck).toLocaleString('en-KE') : 'No active session reported yet'}.</p>
          </section>}

          {(showOverview || showTransactions || showReports) && <section className={`tables-grid${showOverview ? '' : ' is-focused-view'}`}>
            {(showOverview || showTransactions || showReports) && <article className="dashboard-panel table-panel" id="transactions">
              <div className="panel-heading">
                <h2>Recent M-Pesa payments</h2>
                <button type="button" className="panel-link" onClick={() => exportCsv(filteredTransactions)}>Export CSV</button>
              </div>
              <div className="admin-table-wrap">
                <table className="console-table">
                  <thead><tr><th>#</th><th>Phone Number</th><th>Amount</th><th>Package</th><th>Device</th><th>Transaction ID</th><th>Status</th><th>Date & Time</th></tr></thead>
                  <tbody>
                    {filteredTransactions.slice(0, 6).map((transaction, index) => (
                      <tr key={transaction.id}>
                        <td>{index + 1}</td><td>{transaction.phoneNumber}</td><td>{formatKsh(transaction.amountKsh)}</td><td>{transaction.planName}</td>
                        <td>{transaction.deviceName || transaction.deviceMac || '—'}{transaction.deviceMacBound ? ' · bound' : ''}</td>
                        <td className="console-mono">{transaction.receiptCode}</td>
                        <td><span className={`console-status ${transaction.status}`}>{transaction.status}</span></td><td>{transaction.timestamp}</td>
                      </tr>
                    ))}
                    {filteredTransactions.length === 0 && <tr><td colSpan={8} className="empty-table">{query.trim() ? 'No matching payments.' : 'No payment records yet.'}</td></tr>}
                  </tbody>
                </table>
              </div>
            </article>}

          </section>}

          {showCustomerAccounts && <ManagedCustomerAccountsView
            accounts={managedCustomerAccounts}
            canCreate={canCreateCustomerAccounts}
            onCreateAccount={onCreateCustomerAccount}
            onAccountAction={onManagedAccountAction}
          />}

          {showCustomerList && <section className="dashboard-panel customer-list-panel">
            <div className="panel-heading"><div><h2>Customer payment records</h2><p>{customerRows.length} phone numbers in the recent transaction records</p></div><button type="button" className="panel-link" onClick={() => selectNavigation('mpesa-transactions')}>View payments <ArrowRight size={12} /></button></div>
            <div className="admin-table-wrap">
              <table className="console-table">
                <thead><tr><th>Phone number</th><th>Completed purchases</th><th>Total paid</th><th>Latest package</th><th>Last activity</th><th>Contact</th></tr></thead>
                <tbody>
                  {customerRows.map((customer) => (
                    <tr key={customer.phoneNumber}>
                      <td>{customer.phoneNumber}</td><td>{customer.completedPayments}</td><td>{formatKsh(customer.totalPaid)}</td>
                      <td>{customer.latest.planName}</td><td>{customer.latest.timestamp}</td>
                      <td><a className="customer-contact-link" href={`tel:${customer.phoneNumber}`}>Call</a></td>
                    </tr>
                  ))}
                  {!customerRows.length && <tr><td colSpan={6} className="empty-table">Customer records appear here after M-Pesa purchases.</td></tr>}
                </tbody>
              </table>
            </div>
          </section>}

          {showVouchers && <section className="dashboard-panel admin-vouchers-panel" id="vouchers">
            <div className="panel-heading">
              <div><h2>Vouchers</h2><p>{activeVoucherCount} available · {vouchers.length} total</p></div>
              <div className="voucher-panel-actions">
                <select aria-label="Voucher package" value={selectedPlanId} onChange={(event) => setSelectedPlanId(event.target.value)}>
                  {plans.map((plan) => <option key={plan.id} value={plan.id}>{plan.name} · {formatKsh(plan.priceKsh)}</option>)}
                </select>
                <button type="button" className="quick-action-button" onClick={() => { void issueVoucher(); }}><Plus size={15} /> Create voucher</button>
              </div>
            </div>
            {copyError && <p className="voucher-copy-error" role="alert">{copyError}</p>}
            <div className="admin-voucher-list">
              {vouchers.map((voucher) => (
                <div className="admin-voucher-row" key={voucher.code}>
                  <span><strong>{voucher.code}</strong><small>{voucher.planName} · {voucher.usedDevices}/{voucher.maxDevices} used</small></span>
                  <span className={`console-status ${voucher.status}`}>{voucher.status}</span>
                  {voucher.status === 'available' && (
                    <button type="button" className="voucher-copy-button" onClick={() => { void copyVoucher(voucher.code); }}>
                      {copiedCode === voucher.code ? 'Copied' : <><Download size={13} /> Copy</>}
                    </button>
                  )}
                </div>
              ))}
              {vouchers.length === 0 && <p className="empty-table">No vouchers issued yet.</p>}
            </div>
          </section>}

          {showAdminAccounts && <section className="dashboard-panel admin-system-panel admin-account-panel" id="admin-accounts">
            <div className="panel-heading"><div><h2>Administrator maintenance</h2><p>Superadmin access only</p></div><span className="live-tag">Protected</span></div>
            <AdminAccountManagementPanel accounts={adminAccounts} onLoad={onLoadAdminAccounts} onCreate={async (username, password, role) => {
              if (role === 'superadmin') await onCreateSuperadminAccount(username, password);
              else await onCreateAdminAccount(username, password);
            }} onResetPassword={onResetAdminPassword} />
          </section>}

          <section className="dashboard-footer-note">
            <span><ArrowDownRight size={13} /> Manage K NET Wi-Fi sales and customer access.</span>
            <span id="system">K NET Admin Console</span>
          </section>
        </div>
      </div>
      {sidebarOpen && <button className="sidebar-backdrop" aria-label="Close navigation" onClick={() => setSidebarOpen(false)} />}
      <SystemFooter />
    </main>
  );
}
