import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownRight,
  Bell,
  CalendarDays,
  ChevronDown,
  Download,
  LayoutDashboard,
  Menu,
  Package,
  Plus,
  ReceiptText,
  Search,
  ShieldCheck,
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

const navGroups = [
  {
    title: '',
    items: [{ id: 'overview', label: 'Overview', icon: LayoutDashboard, target: 'overview' }],
  },
  {
    title: 'Customer access',
    items: [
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
  const showTransactions = activeNav === 'mpesa-transactions';
  const showPackages = activeNav === 'packages';
  const showVouchers = activeNav === 'vouchers';
  const showAdminAccounts = activeNav === 'admin-accounts' && isSuperadmin;
  const overviewDescription = 'Manage K NET Wi-Fi packages, customer payments, vouchers, and accounts.';
  const pageDescription = showAdminAccounts
    ? 'Create and maintain administrator accounts.'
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

          {showOverview && <section className="dashboard-metrics" aria-label="Business summary">
            <article className="dashboard-metric">
              <span className="metric-icon"><WalletCards size={19} /></span>
              <div><small>Revenue received</small><strong>{formatKsh(settledAmount)}</strong></div>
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
              <span className="metric-icon"><Package size={19} /></span>
              <div><small>Wi-Fi packages</small><strong>{plans.length}</strong></div>
            </article>
            <article className="dashboard-metric">
              <span className="metric-icon"><Ticket size={19} /></span>
              <div><small>Available vouchers</small><strong>{activeVoucherCount}</strong></div>
            </article>
          </section>}

          {showOverview && <section className="overview-lower-grid">
            <article className="dashboard-panel packages-panel" id="packages">
              <div className="panel-heading"><h2>Customer packages</h2></div>
              <div className="package-rank-list">
                {plans.slice(0, 5).map((plan, index) => (
                  <div className="package-rank-row" key={plan.id}>
                    <span className="rank-number">{index + 1}</span><strong>{plan.name}</strong>
                    <small>{plan.durationLabel}</small><span className="rank-track"><i style={{ width: '100%' }} /></span>
                    <small>{formatKsh(plan.priceKsh)}</small>
                  </div>
                ))}
                {!plans.length && <p className="empty-table">No Wi-Fi packages configured.</p>}
              </div>
            </article>
          </section>}

          {showPackages && <AdminPackageManagementView plans={plans} onSavePlan={onSavePlan} onRemovePlan={onRemovePlan} />}

          {(showOverview || showTransactions) && <section className={`tables-grid${showOverview ? '' : ' is-focused-view'}`}>
            {(showOverview || showTransactions) && <article className="dashboard-panel table-panel" id="transactions">
              <div className="panel-heading">
                <h2>Recent M-Pesa payments</h2>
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
                    {filteredTransactions.length === 0 && <tr><td colSpan={7} className="empty-table">{query.trim() ? 'No matching payments.' : 'No payment records yet.'}</td></tr>}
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
    </main>
  );
}
