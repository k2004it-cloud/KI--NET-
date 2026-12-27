import { useState } from 'react';
import {
  Activity,
  AlertCircle,
  CircleCheck,
  Clock3,
  CreditCard,
  RefreshCw,
  ShieldAlert,
  Ticket,
  TrendingUp,
  UserPlus,
  Users,
  Wifi,
} from 'lucide-react';
import type { AdminDashboardAnalytics, DashboardTrendPeriod } from '../types/aura';
import { formatKsh } from './KshCurrency';

interface AdminDashboardAnalyticsProps {
  analytics: AdminDashboardAnalytics | null;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
}

const periods: Array<{ value: DashboardTrendPeriod; label: string }> = [
  { value: 'daily', label: 'Daily' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'monthly', label: 'Monthly' },
];

function formatActivityTime(value: string) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return 'Time unavailable';
  return new Intl.DateTimeFormat('en-KE', {
    timeZone: 'Africa/Nairobi',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

function AnalyticsEmptyState({ message }: { message: string }) {
  return <p className="analytics-empty-state">{message}</p>;
}

function RevenueTrendChart({
  analytics,
  period,
  onPeriodChange,
}: {
  analytics: AdminDashboardAnalytics | null;
  period: DashboardTrendPeriod;
  onPeriodChange: (period: DashboardTrendPeriod) => void;
}) {
  const points = analytics?.trends[period] ?? [];
  const maxRevenue = Math.max(1, ...points.map((point) => point.revenueKsh));
  const chartPoints = points.map((point, index) => ({
    ...point,
    x: 34 + index * (572 / Math.max(1, points.length - 1)),
    y: 170 - (point.revenueKsh / maxRevenue) * 132,
  }));
  const line = chartPoints.map((point, index) => `${index ? 'L' : 'M'} ${point.x} ${point.y}`).join(' ');
  const area = `${line} L 606 180 L 34 180 Z`;
  const total = points.reduce((sum, point) => sum + point.revenueKsh, 0);

  return (
    <article className="dashboard-panel analytics-chart-panel">
      <div className="panel-heading analytics-chart-heading">
        <div><h2>Revenue analytics</h2><p>Completed M-Pesa receipts · Africa/Nairobi</p></div>
        <div className="analytics-period-toggle" role="group"         aria-label="Revenue and registration chart period">
          {periods.map((option) => (
            <button
              key={option.value}
              type="button"
              aria-pressed={period === option.value}
              onClick={() => onPeriodChange(option.value)}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>
      <div className="analytics-chart-total"><strong>{formatKsh(total)}</strong><span>in selected period</span></div>
      <div className="analytics-line-chart">
        <div className="analytics-y-labels"><span>{formatKsh(maxRevenue)}</span><span>{formatKsh(Math.round(maxRevenue / 2))}</span><span>KSh 0</span></div>
        {points.length ? (
          <svg viewBox="0 0 640 210" role="img" aria-label={`${period} completed revenue trend, ${formatKsh(total)} total`}>
            <defs>
              <linearGradient id="analytics-revenue-gradient" x1="0" x2="0" y1="0" y2="1">
                <stop offset="0%" stopColor="#ffc928" stopOpacity=".25" />
                <stop offset="100%" stopColor="#ffc928" stopOpacity=".01" />
              </linearGradient>
            </defs>
            {[38, 104, 170].map((y) => <line key={y} x1="34" y1={y} x2="606" y2={y} className="analytics-gridline" />)}
            {chartPoints.length > 1 && <>
              <path d={area} className="analytics-revenue-area" />
              <path d={line} className="analytics-revenue-line" />
            </>}
            {chartPoints.map((point) => (
              <circle key={point.bucket} cx={point.x} cy={point.y} r="3.2" className="analytics-revenue-point">
                <title>{point.label}: {formatKsh(point.revenueKsh)}</title>
              </circle>
            ))}
            {chartPoints.filter((_, index) =>
              index === 0 || index === chartPoints.length - 1 || index % Math.ceil(chartPoints.length / 5) === 0,
            ).map((point) => (
              <text key={`label-${point.bucket}`} x={point.x} y="202" textAnchor="middle" className="analytics-axis-label">{point.label}</text>
            ))}
          </svg>
        ) : <AnalyticsEmptyState message="Revenue trend is unavailable until analytics load." />}
      </div>
      {points.length > 0 && total === 0 && <AnalyticsEmptyState message="No completed revenue in this period." />}
    </article>
  );
}

function RegistrationTrendChart({ analytics, period }: { analytics: AdminDashboardAnalytics | null; period: DashboardTrendPeriod }) {
  const points = analytics?.trends[period] ?? [];
  const maxRegistrations = Math.max(1, ...points.map((point) => point.registrations));
  const barWidth = points.length ? Math.min(34, 500 / points.length) : 0;
  const labelStep = Math.max(1, Math.ceil(points.length / 6));

  return (
    <article className="dashboard-panel analytics-chart-panel">
      <div className="panel-heading analytics-chart-heading">
        <div><h2>Customer registrations</h2><p>New customer profiles created</p></div>
        <span className="analytics-chart-icon"><UserPlus size={17} /></span>
      </div>
      <div className="analytics-chart-total"><strong>{points.reduce((sum, point) => sum + point.registrations, 0)}</strong><span>in selected period</span></div>
      <div className="analytics-bar-chart">
        {points.length ? (
          <svg viewBox="0 0 640 210" role="img" aria-label={`${period} customer registration trend`}>
            {[38, 104, 170].map((y) => <line key={y} x1="34" y1={y} x2="606" y2={y} className="analytics-gridline" />)}
            {points.map((point, index) => {
              const x = 40 + index * (568 / points.length);
              const height = (point.registrations / maxRegistrations) * 132;
              return (
                <g key={point.bucket}>
                  <rect
                    x={x}
                    y={170 - height}
                    width={barWidth}
                    height={Math.max(height, point.registrations ? 2 : 0)}
                    rx="3"
                    className="analytics-registration-bar"
                  >
                    <title>{point.label}: {point.registrations} customer accounts</title>
                  </rect>
                  {(index % labelStep === 0 || index === points.length - 1) && (
                    <text x={x + barWidth / 2} y="202" textAnchor="middle" className="analytics-axis-label">{point.label}</text>
                  )}
                </g>
              );
            })}
          </svg>
        ) : <AnalyticsEmptyState message="Registration trend is unavailable until analytics load." />}
      </div>
      {points.length > 0 && points.every((point) => point.registrations === 0) && (
        <AnalyticsEmptyState message="No new customer accounts in this period." />
      )}
    </article>
  );
}

function PaymentDistributionChart({ analytics }: { analytics: AdminDashboardAnalytics | null }) {
  const distribution = analytics?.paymentDistribution ?? [];
  const totalTransactions = distribution.reduce((sum, item) => sum + item.transactionCount, 0);
  const colors = ['is-gold', 'is-blue', 'is-teal'];

  return (
    <article className="dashboard-panel analytics-chart-panel">
      <div className="panel-heading analytics-chart-heading">
        <div><h2>Payment distribution</h2><p>Completed receipts by service type</p></div>
        <span className="analytics-chart-icon"><CreditCard size={17} /></span>
      </div>
      {totalTransactions > 0 ? (
        <>
          <div className="analytics-distribution-bar" role="img" aria-label={`${totalTransactions} completed payments distributed by service`}>
            {distribution.map((item, index) => (
              <span
                key={item.category}
                className={colors[index % colors.length]}
                style={{ width: `${(item.transactionCount / totalTransactions) * 100}%` }}
                title={`${item.category}: ${item.transactionCount} payments`}
              />
            ))}
          </div>
          <div className="analytics-distribution-list">
            {distribution.map((item, index) => (
              <div className="analytics-distribution-row" key={item.category}>
                <span className={`analytics-legend-dot ${colors[index % colors.length]}`} />
                <span className="analytics-distribution-name">{item.category}</span>
                <strong>{item.transactionCount}</strong>
                <small>{formatKsh(item.revenueKsh)}</small>
              </div>
            ))}
          </div>
        </>
      ) : analytics
        ? <AnalyticsEmptyState message="No completed payments to distribute yet." />
        : <AnalyticsEmptyState message="Payment distribution is unavailable until analytics load." />}
    </article>
  );
}

function NetworkOverviewChart({ analytics }: { analytics: AdminDashboardAnalytics | null }) {
  if (!analytics) {
    return (
      <article className="dashboard-panel analytics-chart-panel">
        <div className="panel-heading"><div><h2>Network connections</h2><p>Live router-confirmed view</p></div></div>
        <AnalyticsEmptyState message="Network connection data is unavailable until analytics load." />
      </article>
    );
  }

  const network = analytics.network;
  const availability = network.availability === 'online'
    ? { label: 'Online', tone: 'online', detail: 'Router-confirmed clients are active.' }
    : network.availability === 'idle'
      ? { label: 'Idle', tone: 'idle', detail: 'No active clients; a recent session check was received.' }
      : { label: 'No recent signal', tone: 'unknown', detail: 'No current session telemetry; this does not prove the router is offline.' };

  return (
    <article className="dashboard-panel analytics-chart-panel analytics-network-panel">
      <div className="panel-heading analytics-chart-heading">
        <div><h2>Network connections</h2><p>Router-verified HotSpot session telemetry</p></div>
        <span className={`analytics-network-status is-${availability.tone}`}><i />{availability.label}</span>
      </div>
      <div className="analytics-network-primary">
        <span className="metric-icon"><Wifi size={19} /></span>
        <div><strong>{network.connectedCustomers}</strong><small>connected HotSpot devices</small></div>
      </div>
      <div className="analytics-network-rows">
        <div><span>Paid HotSpot sessions</span><strong>{network.paidHotspotSessions}</strong></div>
        <div><span>Managed Wi-Fi sessions</span><strong>{network.managedHotspotSessions}</strong></div>
        <div><span>Awaiting provisioning</span><strong>{network.pendingProvisioning}</strong></div>
        <div><span>Retry required</span><strong>{network.retryRequired}</strong></div>
        <div><span>Enabled PPPoE accounts</span><strong>{network.activePppoeAccounts}</strong></div>
      </div>
      <p className="analytics-network-note">
        {availability.detail}
        {network.latestSessionCheck && <> Last verified session: {formatActivityTime(network.latestSessionCheck)}.</>}
        {' '}PPPoE online sessions are not included because the current router sync does not report them.
      </p>
    </article>
  );
}

function RecentCustomerActivity({ analytics, loading }: { analytics: AdminDashboardAnalytics | null; loading: boolean }) {
  const activities = analytics?.recentActivities ?? [];

  return (
    <article className="dashboard-panel analytics-activity-panel">
      <div className="panel-heading">
        <div><h2>Recent customer activity</h2><p>Latest account, payment, voucher, and PPPoE events</p></div>
        <Activity size={17} />
      </div>
      {activities.length ? (
        <div className="analytics-activity-list">
          {activities.map((item) => {
            const Icon = item.kind === 'payment'
              ? CreditCard
              : item.kind === 'customer'
                ? UserPlus
                : item.kind === 'voucher'
                  ? Ticket
                  : Wifi;
            return (
              <div className="analytics-activity-item" key={item.id}>
                <span className={`analytics-activity-icon is-${item.kind}`}><Icon size={14} /></span>
                <span className="analytics-activity-copy">
                  <strong>{item.title}</strong>
                  <small>{item.description}</small>
                </span>
                <time dateTime={item.occurredAt}>{formatActivityTime(item.occurredAt)}</time>
              </div>
            );
          })}
        </div>
      ) : !analytics
        ? <AnalyticsEmptyState message={loading ? 'Loading recent customer activity…' : 'Customer activity is unavailable until analytics load.'} />
        : <AnalyticsEmptyState message="No customer activity recorded yet." />}
    </article>
  );
}

export function AdminDashboardAnalyticsView({ analytics, loading, error, onRetry }: AdminDashboardAnalyticsProps) {
  const [period, setPeriod] = useState<DashboardTrendPeriod>('daily');
  const metrics = analytics?.metrics;
  const availability = analytics?.network.availability;
  const cards = [
    { label: 'Total customer accounts', value: metrics?.totalCustomerAccounts, note: 'Customer profiles in Supabase', Icon: Users, tone: 'blue' },
    { label: 'Active customer accounts', value: metrics?.activeCustomerAccounts, note: 'Profiles excluding managed accounts flagged for revocation', Icon: CircleCheck, tone: 'green' },
    { label: 'Currently connected customers', value: metrics?.connectedCustomers, note: 'Verified HotSpot devices · last 60 sec', Icon: Wifi, tone: 'cyan' },
    { label: 'Suspended or revoked', value: metrics?.suspendedOrRevokedAccounts, note: 'Managed accounts pending or completed revocation', Icon: ShieldAlert, tone: 'red' },
    { label: 'Pending M-Pesa payments', value: metrics?.pendingMpesaPayments, note: 'Transactions awaiting confirmation', Icon: Clock3, tone: 'amber' },
    { label: 'Total revenue collected', value: metrics ? formatKsh(metrics.revenueCollectedKsh) : undefined, note: `${metrics?.completedPayments ?? '—'} completed receipts`, Icon: TrendingUp, tone: 'gold' },
    { label: 'Active vouchers', value: metrics?.activeVouchers, note: 'Available, unexpired, with uses remaining', Icon: Ticket, tone: 'violet' },
    {
      label: 'Network availability',
      value: !availability ? undefined : availability === 'online' ? 'Online' : availability === 'idle' ? 'Idle' : 'No recent signal',
      note: availability === 'online'
        ? 'Recent router-verified HotSpot session'
        : availability === 'idle'
          ? 'No active clients; session recently checked'
          : 'No session telemetry; not assumed offline',
      Icon: Activity,
      tone: availability === 'online' ? 'green' : availability === 'idle' ? 'amber' : 'blue',
    },
  ];

  return (
    <section className="admin-dashboard-analytics" aria-busy={loading}>
      {error && (
        <div className="analytics-error-state" role="alert">
          <AlertCircle size={16} />
          <span>{analytics ? `Analytics refresh failed: ${error}. Showing the last successful data.` : error}</span>
          <button type="button" onClick={onRetry}><RefreshCw size={14} /> Retry</button>
        </div>
      )}
      {!analytics && loading && <p className="analytics-loading-state"><RefreshCw size={14} /> Loading live Supabase analytics…</p>}
      <div className="analytics-stat-grid">
        {cards.map(({ label, value, note, Icon, tone }) => (
          <article className="dashboard-panel analytics-stat-card" key={label}>
            <span className={`analytics-stat-icon is-${tone}`}><Icon size={17} strokeWidth={1.8} /></span>
            <div className="analytics-stat-copy">
              <small>{label}</small>
              <strong>{value === undefined ? '—' : value}</strong>
              <span>{note}</span>
            </div>
          </article>
        ))}
      </div>
      <div className="analytics-insights-grid">
        <RevenueTrendChart analytics={analytics} period={period} onPeriodChange={setPeriod} />
        <RegistrationTrendChart analytics={analytics} period={period} />
        <PaymentDistributionChart analytics={analytics} />
        <NetworkOverviewChart analytics={analytics} />
      </div>
      <RecentCustomerActivity analytics={analytics} loading={loading} />
    </section>
  );
}
