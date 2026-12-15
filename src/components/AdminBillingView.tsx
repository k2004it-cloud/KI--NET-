import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownRight,
  ArrowLeftRight,
  ArrowUpRight,
  Bell,
  CalendarDays,
  ChartColumnIncreasing,
  ChevronDown,
  Download,
  FileText,
  LayoutDashboard,
  Menu,
  Monitor,
  Network,
  Package,
  Plus,
  ReceiptText,
  Router,
  Search,
  Settings,
  ShieldCheck,
  Smartphone,
  Ticket,
  Users,
  WalletCards,
  Wifi,
  X,
} from 'lucide-react';
import type {
  ManagedCustomerAccount,
  MpesaTransaction,
  VoucherCodeRecord,
  WifiTierPlan,
} from '../types/aura';
import type { AdminAccount } from '../lib/adminRepository';
import { formatKsh } from './KshCurrency';
import { ManagedCustomerAccountsView } from './ManagedCustomerAccountsView';
import { AdminPackageManagementView } from './AdminPackageManagementView';
import { AdminAccountManagementPanel } from './AdminAccountManagementPanel';
import { AdminPwaInstallButton } from './AdminPwaInstallButton';

interface AdminBillingViewProps {
  transactions: MpesaTransaction[];
  vouchers: VoucherCodeRecord[];
  plans: WifiTierPlan[];
  managedCustomerAccounts: ManagedCustomerAccount[];
  canCreateCustomerAccounts: boolean;
  isSuperadmin: boolean;
  adminAccounts: AdminAccount[];
  backendConnected: boolean;
  onSavePlan: (plan: WifiTierPlan) => Promise<void>;
  onRemovePlan: (planId: string) => Promise<void>;
  onCreateVoucher: (voucher: VoucherCodeRecord) => Promise<void>;
  onCreateCustomerAccount: (username: string, password: string) => Promise<void>;
  onLoadAdminAccounts: () => Promise<void>;
  onCreateAdminAccount: (username: string, password: string) => Promise<void>;
  onCreateSuperadminAccount: (username: string, password: string) => Promise<void>;
  onResetAdminPassword: (userId: string, password: string) => Promise<void>;
  onSignOut: () => Promise<void>;
}

interface Connection {
  id: string;
  device: string;
  ipAddress: string;
  plan: string;
  connected: string;
}

const initialConnections: Connection[] = [
  { id: 'C1:8A:61:9C:82:BD', device: 'iPhone 14', ipAddress: '192.168.88.101', plan: 'Daily unlimited', connected: '1h 24m' },
  { id: 'F4:CA:14:3D:7E:01', device: 'Samsung A54', ipAddress: '192.168.88.102', plan: '12 hours unlimited', connected: '2h 11m' },
  { id: '1C:3E:84:6F:2A:9C', device: 'Redmi Note 12', ipAddress: '192.168.88.103', plan: 'Weekly unlimited', connected: '4h 36m' },
  { id: 'B8:27:EB:9D:4F:10', device: 'Windows laptop', ipAddress: '192.168.88.104', plan: 'Daily unlimited', connected: '36m' },
  { id: 'D4:A3:6B:2C:1F:77', device: 'iPad Air', ipAddress: '192.168.88.105', plan: '4 hours unlimited', connected: '1h 02m' },
];

const revenueValues = {
  '7': [7, 8, 13, 11, 16, 14, 18],
  '30': [5, 7, 8, 13, 11, 16, 14, 18],
};
const customerValues = {
  '7': [48, 73, 62, 85, 77, 104, 96],
  '30': [52, 48, 73, 62, 85, 77, 104, 96],
};

const navGroups = [
  {
    title: '',
    items: [{ id: 'overview', label: 'Overview', icon: LayoutDashboard, target: 'overview' }],
  },
  {
    title: '',
    items: [{ id: 'network-monitoring', label: 'Network Monitoring', icon: Router, target: 'network-status' }],
  },
  {
    title: '',
    items: [{ id: 'analytics', label: 'Analytics', icon: ChartColumnIncreasing, target: 'analytics' }],
  },
  {
    title: 'Customers',
    items: [
      { id: 'customers', label: 'Customers', icon: Users, target: 'connections' },
      { id: 'active-connections', label: 'Active Connections', icon: Network, target: 'connections' },
      { id: 'devices', label: 'Devices', icon: Smartphone, target: 'connections' },
      { id: 'vouchers', label: 'Vouchers', icon: Ticket, target: 'vouchers' },
    ],
  },
  {
    title: 'Billing',
    items: [
      { id: 'packages', label: 'Packages', icon: Package, target: 'packages' },
      { id: 'mpesa-transactions', label: 'M-Pesa Transactions', icon: ReceiptText, target: 'transactions' },
      { id: 'subscriptions', label: 'Subscriptions', icon: WalletCards, target: 'packages' },
      { id: 'revenue', label: 'Revenue & Expenses', icon: FileText, target: 'revenue' },
    ],
  },
  {
    title: 'Network',
    items: [
      { id: 'mikrotik', label: 'MikroTik Routers', icon: Wifi, target: 'network-status' },
      { id: 'access-points', label: 'Access Points', icon: Network, target: 'network-status' },
      { id: 'bandwidth', label: 'Bandwidth Management', icon: ChartColumnIncreasing, target: 'network-traffic' },
      { id: 'network-security', label: 'Network Security', icon: ShieldCheck, target: 'network-status' },
    ],
  },
  {
    title: 'System',
    items: [
      { id: 'admin-accounts', label: 'Admin accounts', icon: ShieldCheck, target: 'admin-accounts' },
      { id: 'notifications', label: 'Notifications', icon: Bell, target: 'system' },
      { id: 'audit-logs', label: 'Audit Logs', icon: FileText, target: 'transactions' },
      { id: 'settings', label: 'Settings', icon: Settings, target: 'system' },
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
    ['Receipt', 'Customer', 'Phone', 'Plan', 'Amount KSh', 'Status', 'Date'].join(','),
    ...transactions.map((transaction) => [
      transaction.receiptCode,
      transaction.subscriberName,
      transaction.phoneNumber,
      transaction.planName,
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

function linePoints(values: number[], width = 300, height = 115, max = 20) {
  return values.map((value, index) => {
    const x = 4 + (index / (values.length - 1)) * (width - 8);
    const y = height - 5 - (value / max) * (height - 15);
    return `${x},${y}`;
  }).join(' ');
}

function ActivityChart({
  values,
  color,
  fillId,
  max,
}: {
  values: number[];
  color: string;
  fillId: string;
  max: number;
}) {
  const points = linePoints(values, 300, 115, max);
  const areaPoints = `4,115 ${points} 296,115`;
  return (
    <svg className="admin-chart-svg" viewBox="0 0 300 120" role="img" aria-label="Recent activity chart">
      <defs>
        <linearGradient id={fillId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity=".25" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      {[20, 45, 70, 95].map((y) => (
        <line key={y} x1="3" x2="297" y1={y} y2={y} className="chart-gridline" />
      ))}
      <polygon points={areaPoints} fill={`url(#${fillId})`} />
      <polyline points={points} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
      {values.map((value, index) => {
        const x = 4 + (index / (values.length - 1)) * 292;
        const y = 110 - (value / max) * 100;
        return <circle key={`${value}-${index}`} cx={x} cy={y} r="2" fill={color} />;
      })}
    </svg>
  );
}

function CustomerBars({ period, labels }: { period: '7' | '30'; labels: string[] }) {
  return (
    <div className="customer-bars" aria-label={`Sample daily customer activity for the last ${period} days`}>
      {customerValues[period].map((value, index) => (
        <div className="customer-bar-group" key={labels[index]}>
          <div className="customer-bar-pair">
            <span className="customer-bar new-bar" style={{ height: `${Math.min(96, Math.max(14, value))}%` }} />
            <span className="customer-bar active-bar" style={{ height: `${Math.min(96, Math.max(10, value * 0.72))}%` }} />
          </div>
          <small>{labels[index]}</small>
        </div>
      ))}
    </div>
  );
}

export function AdminBillingView({
  transactions,
  vouchers,
  plans,
  managedCustomerAccounts,
  canCreateCustomerAccounts,
  isSuperadmin,
  adminAccounts,
  backendConnected,
  onSavePlan,
  onRemovePlan,
  onCreateVoucher,
  onCreateCustomerAccount,
  onLoadAdminAccounts,
  onCreateAdminAccount,
  onCreateSuperadminAccount,
  onResetAdminPassword,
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
  const [chartPeriod, setChartPeriod] = useState<'7' | '30'>('7');
  const [routerDetailsOpen, setRouterDetailsOpen] = useState(false);
  const [connections, setConnections] = useState(initialConnections);
  const [lastDisconnected, setLastDisconnected] = useState<Connection | null>(null);
  const [connectionMessage, setConnectionMessage] = useState('');
  const [now, setNow] = useState(() => new Date());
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
      [transaction.receiptCode, transaction.subscriberName, transaction.phoneNumber, transaction.planName]
        .some((value) => value.toLowerCase().includes(normalizedQuery)),
    );
  }, [query, transactions]);
  const filteredConnections = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    if (!normalizedQuery) return connections;
    return connections.filter((connection) =>
      [connection.device, connection.id, connection.ipAddress, connection.plan]
        .some((value) => value.toLowerCase().includes(normalizedQuery)),
    );
  }, [connections, query]);
  const todayKey = new Intl.DateTimeFormat('sv-SE').format(now);
  const revenueToday = transactions
    .filter((transaction) => transaction.status === 'completed' && transaction.timestamp.startsWith(todayKey))
    .reduce((total, transaction) => total + transaction.amountKsh, 0);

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

  const disconnectConnection = (connection: Connection) => {
    setConnections((current) => current.filter((item) => item.id !== connection.id));
    setLastDisconnected(connection);
    setConnectionMessage(`${connection.device} removed from the connection list.`);
  };

  const undoDisconnect = () => {
    if (!lastDisconnected) return;
    setConnections((current) => [lastDisconnected, ...current]);
    setLastDisconnected(null);
    setConnectionMessage('Connection restored.');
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

  const chartLabels = useMemo(() => {
    const count = chartPeriod === '7' ? 7 : 8;
    const intervalDays = chartPeriod === '7' ? 1 : 4;
    return Array.from({ length: count }, (_, index) => {
      const date = new Date(now);
      date.setDate(now.getDate() - (count - index - 1) * intervalDays);
      return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' }).format(date);
    });
  }, [chartPeriod, now]);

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
  const showAnalytics = ['analytics', 'revenue'].includes(activeNav);
  const showNetwork = ['network-monitoring', 'mikrotik', 'access-points', 'bandwidth', 'network-security'].includes(activeNav);
  const showCustomerAccounts = activeNav === 'customers';
  const showCustomers = ['active-connections', 'devices'].includes(activeNav);
  const showTransactions = ['mpesa-transactions', 'audit-logs'].includes(activeNav);
  const showPackages = ['packages', 'subscriptions'].includes(activeNav);
  const showVouchers = activeNav === 'vouchers';
  const showAdminAccounts = activeNav === 'admin-accounts' && isSuperadmin;
  const showSystem = ['notifications', 'settings'].includes(activeNav);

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
                    {item.id === 'notifications' && pendingCount > 0 && <b className="side-nav-badge">{pendingCount}</b>}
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
              placeholder="Search customers, transactions, devices..."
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
                {pendingCount ? <p>{pendingCount} M-Pesa transaction(s) awaiting confirmation.</p> : <p>You’re all caught up.</p>}
                <button type="button" onClick={() => { setNotificationsOpen(false); selectNavigation('mpesa-transactions', 'transactions'); }}>
                  View transactions
                </button>
              </div>
            )}
          </div>
          <div className="topbar-popover-wrap">
            <button type="button" className="admin-profile" aria-expanded={profileOpen} onClick={() => setProfileOpen((open) => !open)}>
            <span className="profile-avatar">A</span>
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
              <p>{showAdminAccounts ? 'Create administrator accounts and reset passwords.' : showOverview ? 'Billing overview with sample network and activity data.' : `Manage ${currentPageTitle.toLowerCase()} for your K NET hotspot.`}</p>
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

          {showOverview && <section className="dashboard-metrics" aria-label="Business summary">
            <article className="dashboard-metric">
              <span className="metric-icon"><WalletCards size={19} /></span>
              <div><small>Total Revenue</small><strong>{formatKsh(settledAmount)}</strong><em><ArrowUpRight size={12} /> 12.5% <small>vs last month</small></em></div>
            </article>
            <article className="dashboard-metric">
              <span className="metric-icon"><ChartColumnIncreasing size={19} /></span>
              <div><small>Revenue Today</small><strong>{formatKsh(revenueToday)}</strong><em><ArrowUpRight size={12} /> 8.3% <small>vs yesterday</small></em></div>
            </article>
            <article className="dashboard-metric">
              <span className="metric-icon"><Users size={19} /></span>
              <div><small>Active Customers</small><strong>126</strong><em><ArrowUpRight size={12} /> 4.1% <small>online now</small></em></div>
            </article>
            <article className="dashboard-metric">
              <span className="metric-icon"><Wifi size={19} /></span>
              <div><small>Connected Devices</small><strong>{connections.length + 93}</strong><em><ArrowUpRight size={12} /> 2.7% <small>online now</small></em></div>
            </article>
            <article className="dashboard-metric">
              <span className="metric-icon"><FileText size={19} /></span>
              <div><small>Active Subscriptions</small><strong>214</strong><em><ArrowUpRight size={12} /> 6.8% <small>sample figure</small></em></div>
            </article>
            <article className="dashboard-metric">
              <span className="metric-icon"><ArrowLeftRight size={19} /></span>
              <div><small>Total Transactions</small><strong>{862 + transactions.length - 3}</strong><em><ArrowUpRight size={12} /> 11.2% <small>this month</small></em></div>
            </article>
          </section>}

          {(showOverview || showAnalytics || activeNav === 'bandwidth') && <section className={`analytics-grid${showOverview ? '' : ' is-focused-view'}`} id="analytics">
            {(showOverview || showAnalytics) && <article className="dashboard-panel chart-panel" id="revenue">
              <div className="panel-heading">
                <h2>Revenue Trends</h2>
                <select aria-label="Revenue chart period" value={chartPeriod} onChange={(event) => setChartPeriod(event.target.value === '30' ? '30' : '7')}>
                  <option value="7">Last 7 days</option>
                  <option value="30">Last 30 days</option>
                </select>
              </div>
              <div className="chart-axis">
                <span>KSh 20K</span><span>KSh 15K</span><span>KSh 10K</span><span>KSh 5K</span><span>0</span>
                <div className="chart-stage">
                  <ActivityChart values={revenueValues[chartPeriod]} color="#f4bb39" fillId="revenue-fill" max={20} />
                  <div className="chart-x-labels">{chartLabels.map((label) => <small key={label}>{label}</small>)}</div>
                </div>
              </div>
            </article>}

            {(showOverview || showAnalytics) && <article className="dashboard-panel chart-panel">
              <div className="panel-heading">
                <h2>Customer Activity</h2>
                <select aria-label="Customer chart period" value={chartPeriod} onChange={(event) => setChartPeriod(event.target.value === '30' ? '30' : '7')}>
                  <option value="7">Last 7 days</option>
                  <option value="30">Last 30 days</option>
                </select>
              </div>
              <div className="chart-legend"><span><i className="legend-blue" /> New Customers</span><span><i className="legend-sky" /> Active Customers</span></div>
              <CustomerBars period={chartPeriod} labels={chartLabels} />
            </article>}

            {(showOverview || activeNav === 'bandwidth') && <article className="dashboard-panel chart-panel" id="network-traffic">
              <div className="panel-heading">
                <h2>Network Traffic</h2>
                <span className="live-tag">Sample data</span>
              </div>
              <div className="chart-legend"><span><i className="legend-blue" /> Download</span><span><i className="legend-yellow" /> Upload</span></div>
              <div className="traffic-chart">
                <ActivityChart values={[5, 10, 13, 16, 14, 23, 18, 20]} color="#078ff0" fillId="download-fill" max={30} />
                <svg className="traffic-overlay" viewBox="0 0 300 120" aria-label="Upload traffic">
                  <polyline points={linePoints([3, 7, 8, 12, 9, 14, 11, 13], 300, 115, 30)} fill="none" stroke="#f4bb39" strokeWidth="1.8" />
                </svg>
              </div>
              <div className="traffic-x-labels"><small>00:00</small><small>04:00</small><small>08:00</small><small>12:00</small><small>16:00</small><small>20:00</small></div>
            </article>}
          </section>}

          {(showOverview || showNetwork || activeNav === 'revenue') && <section className={`overview-lower-grid${showOverview ? '' : ' is-focused-view'}`}>
            {(showOverview || showNetwork) && <article className="dashboard-panel router-panel" id="network-status">
              <div className="panel-heading">
                <h2>Router Status</h2>
                <button type="button" className="panel-link" aria-expanded={routerDetailsOpen} onClick={() => setRouterDetailsOpen((open) => !open)}>
                  {routerDetailsOpen ? 'Hide details' : 'View details'}
                </button>
              </div>
              <div className="router-content">
                <div className="router-device">
                  <span className="router-device-icon"><Router size={31} /></span>
                  <span><strong>Main MikroTik Router</strong><small>192.168.88.1</small><b className="router-online">Status unavailable</b><small>Sample uptime: 12d 4h 32m</small></span>
                </div>
                {routerDetailsOpen && <p className="connection-message">Router metrics are sample data; no MikroTik device is connected.</p>}
                <div className="health-rings">
                  <div><span className="health-ring cpu-ring">32%</span><small>CPU</small></div>
                  <div><span className="health-ring memory-ring">48%</span><small>Memory</small></div>
                  <div><span className="health-ring disk-ring">28%</span><small>Disk</small></div>
                </div>
              </div>
            </article>}

            {showOverview && <article className="dashboard-panel packages-panel" id="packages">
              <div className="panel-heading"><h2>Customer packages</h2></div>
              <div className="package-rank-list">
                {plans.slice(0, 5).map((plan, index) => (
                  <div className="package-rank-row" key={plan.id}>
                    <span className="rank-number">{index + 1}</span><strong>{plan.name}</strong>
                    <small>{plan.durationLabel}</small><span className="rank-track"><i style={{ width: '100%' }} /></span>
                    <small>{formatKsh(plan.priceKsh)}</small>
                  </div>
                ))}
              </div>
            </article>}

            {(showOverview || activeNav === 'revenue') && <article className="dashboard-panel payment-panel">
              <div className="panel-heading"><h2>Payment Methods</h2></div>
              <div className="payment-breakdown">
                <div className="payment-donut"><div><strong>{formatKsh(settledAmount)}</strong><small>Total Revenue</small></div></div>
                <div className="payment-legend">
                  <span><i className="legend-green" /> M-Pesa <b>78%</b></span>
                  <span><i className="legend-yellow" /> Vouchers <b>15%</b></span>
                  <span><i className="legend-sky" /> Cash <b>5%</b></span>
                  <span><i className="legend-muted" /> Other <b>2%</b></span>
                </div>
              </div>
            </article>}
          </section>}

          {showPackages && <AdminPackageManagementView plans={plans} onSavePlan={onSavePlan} onRemovePlan={onRemovePlan} />}

          {(showOverview || showTransactions || showCustomers) && <section className={`tables-grid${showOverview ? '' : ' is-focused-view'}`}>
            {(showOverview || showTransactions) && <article className="dashboard-panel table-panel" id="transactions">
              <div className="panel-heading">
                <h2>Recent Transactions</h2>
                <button type="button" className="panel-link" onClick={() => exportCsv(filteredTransactions)}>Export CSV</button>
              </div>
              <div className="admin-table-wrap">
                <table className="console-table">
                  <thead><tr><th>#</th><th>Phone Number</th><th>Amount</th><th>Package</th><th>Transaction ID</th><th>Status</th><th>Date & Time</th></tr></thead>
                  <tbody>
                    {filteredTransactions.slice(0, 6).map((transaction, index) => (
                      <tr key={transaction.id}>
                        <td>{index + 1}</td><td>{transaction.phoneNumber}</td><td>{formatKsh(transaction.amountKsh)}</td><td>{transaction.planName}</td>
                        <td className="console-mono">{transaction.receiptCode}</td>
                        <td><span className={`console-status ${transaction.status}`}>{transaction.status}</span></td><td>{transaction.timestamp}</td>
                      </tr>
                    ))}
                    {filteredTransactions.length === 0 && <tr><td colSpan={7} className="empty-table">No matching transactions.</td></tr>}
                  </tbody>
                </table>
              </div>
            </article>}

            {(showOverview || showCustomers) && <article className="dashboard-panel table-panel" id="connections">
              <div className="panel-heading">
                <h2>Active Connections</h2>
                <button type="button" className="panel-link" onClick={() => {
                  setActiveNav('active-connections');
                  document.getElementById('connections')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                }}>View All</button>
              </div>
              {connectionMessage && (
                <p className="connection-message" aria-live="polite">
                  {connectionMessage}
                  {lastDisconnected && <button type="button" className="undo-disconnect-button" onClick={undoDisconnect}>Undo</button>}
                </p>
              )}
              <div className="admin-table-wrap">
                <table className="console-table connections-table">
                  <thead><tr><th>Device</th><th>IP Address</th><th>Package</th><th>Connected</th><th>Action</th></tr></thead>
                  <tbody>
                    {filteredConnections.map((connection) => (
                      <tr key={connection.id}>
                        <td><span className="device-cell"><Monitor size={12} /> {connection.id}</span></td><td>{connection.ipAddress}</td><td>{connection.plan}</td><td>{connection.connected}</td>
                        <td><button type="button" className="disconnect-button" onClick={() => disconnectConnection(connection)}>Disconnect</button></td>
                      </tr>
                    ))}
                    {filteredConnections.length === 0 && <tr><td colSpan={5} className="empty-table">No active devices found.</td></tr>}
                  </tbody>
                </table>
              </div>
            </article>}
          </section>}

          {showCustomerAccounts && <ManagedCustomerAccountsView
            accounts={managedCustomerAccounts}
            canCreate={canCreateCustomerAccounts}
            onCreateAccount={onCreateCustomerAccount}
          />}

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

          {showSystem && <section className="dashboard-panel admin-system-panel" id="system-settings">
            <div className="panel-heading"><h2>{currentPageTitle}</h2><span className="live-tag">{backendConnected ? 'Connected' : 'Local storage'}</span></div>
            <p>Notification delivery and system preferences will appear here as those services are configured.</p>
          </section>}

          {showAdminAccounts && <section className="dashboard-panel admin-system-panel admin-account-panel" id="admin-accounts">
            <div className="panel-heading"><div><h2>Administrator maintenance</h2><p>Superadmin access only</p></div><span className="live-tag">Protected</span></div>
            <AdminAccountManagementPanel accounts={adminAccounts} onLoad={onLoadAdminAccounts} onCreate={async (username, password, role) => {
              if (role === 'superadmin') await onCreateSuperadminAccount(username, password);
              else await onCreateAdminAccount(username, password);
            }} onResetPassword={onResetAdminPassword} />
          </section>}

          <section className="dashboard-footer-note">
            <span><ArrowDownRight size={13} /> Metrics and device activity include sample values.</span>
            <span id="system">K NET Admin Console</span>
          </section>
        </div>
      </div>
      {sidebarOpen && <button className="sidebar-backdrop" aria-label="Close navigation" onClick={() => setSidebarOpen(false)} />}
    </main>
  );
}
