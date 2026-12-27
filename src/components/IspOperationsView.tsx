import { useMemo, useState } from 'react';
import { Activity, AlertTriangle, CreditCard, Download, Network, Ticket } from 'lucide-react';
import type { IspOperationsData } from '../types/aura';
import { formatKsh } from './KshCurrency';

type Tab = 'activity' | 'reconciliation' | 'sessions' | 'vouchers' | 'alerts';

interface Props {
  data: IspOperationsData | null;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  canResolveAlerts: boolean;
}

function csvDownload(filename: string, rows: Array<Array<string | number>>) {
  const escape = (value: string | number) => `"${String(value).replace(/"/g, '""')}"`;
  const url = URL.createObjectURL(new Blob([rows.map((row) => row.map(escape).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function dateLabel(value: string | null) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toLocaleString('en-KE', { timeZone: 'Africa/Nairobi' }) : '—';
}

function bytes(value: number) {
  if (value < 1024) return `${value} B`;
  if (value < 1048576) return `${(value / 1024).toFixed(1)} KB`;
  return `${(value / 1048576).toFixed(1)} MB`;
}

export function IspOperationsView({ data, loading, error, onRetry, canResolveAlerts }: Props) {
  const [tab, setTab] = useState<Tab>('reconciliation');
  const [query, setQuery] = useState('');
  const reconciliation = useMemo(() => {
    const normalized = query.toLowerCase();
    return (data?.reconciliation ?? []).filter((row) =>
      !normalized || [row.receiptCode, row.providerReceiptNumber ?? '', row.phoneNumber, row.subscriberName, row.planName, row.status]
        .some((value) => value.toLowerCase().includes(normalized)),
    );
  }, [data, query]);

  const voucher = data?.voucherAnalytics;
  return (
    <section className="isp-operations-view" aria-busy={loading}>
      {error && <div className="isp-state-error" role="alert"><AlertTriangle size={15} /><span>{error}</span><button type="button" onClick={onRetry}>Retry</button></div>}
      {loading && !data && <p className="isp-state-loading">Loading ISP operations…</p>}

      <div className="isp-module-tabs" role="tablist" aria-label="ISP operations modules">
        {([
          ['reconciliation', 'M-Pesa reconciliation', CreditCard],
          ['sessions', 'PPPoE sessions', Network],
          ['vouchers', 'Voucher analytics', Ticket],
          ['alerts', 'Network alerts', AlertTriangle],
          ['activity', 'Activity logs', Activity],
        ] as const).map(([id, label, Icon]) => (
          <button type="button" role="tab" aria-selected={tab === id} key={id} onClick={() => setTab(id)}>
            <Icon size={15} /> {label}
          </button>
        ))}
      </div>

      {tab === 'reconciliation' && (
        <article className="isp-module-panel">
          <div className="isp-module-heading">
            <div><h2>M-Pesa reconciliation</h2><p>Verified database transactions only</p></div>
            <div className="isp-toolbar">
              <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search reference, customer or status..." />
              <button type="button" onClick={() => csvDownload('k-net-payment-reconciliation.csv', [
                ['Receipt', 'Provider receipt', 'Customer', 'Phone', 'Plan', 'Amount', 'Status', 'Created', 'Confirmed'],
                ...reconciliation.map((row) => [row.receiptCode, row.providerReceiptNumber ?? '', row.subscriberName, row.phoneNumber, row.planName, row.amountKsh, row.status, row.createdAt, row.confirmedAt ?? '']),
              ])}><Download size={14} /> Export</button>
            </div>
          </div>
          <div className="isp-table-wrap">
            <table className="isp-table">
              <thead><tr><th>Reference</th><th>Customer</th><th>Amount</th><th>Status</th><th>Date</th><th>Confirmed</th></tr></thead>
              <tbody>{reconciliation.map((row) => (
                <tr key={row.id}>
                  <td><strong>{row.receiptCode}</strong><small>{row.providerReceiptNumber || 'No provider receipt'}</small></td>
                  <td><strong>{row.subscriberName}</strong><small>{row.phoneNumber}</small></td>
                  <td>{formatKsh(row.amountKsh)}</td>
                  <td><span className={`isp-status is-${row.status}`}>{row.status}</span></td>
                  <td>{dateLabel(row.createdAt)}</td>
                  <td>{dateLabel(row.confirmedAt)}</td>
                </tr>
              ))}
              {!reconciliation.length && <tr><td colSpan={6} className="isp-empty">No payment records match this view.</td></tr>}
              </tbody>
            </table>
          </div>
        </article>
      )}

      {tab === 'sessions' && (
        <article className="isp-module-panel">
          <div className="isp-module-heading"><div><h2>PPPoE sessions</h2><p>Router-reported sessions only</p></div></div>
          <div className="isp-table-wrap"><table className="isp-table">
            <thead><tr><th>Username</th><th>Assigned IP</th><th>Connected</th><th>Duration</th><th>Traffic</th><th>Status</th></tr></thead>
            <tbody>{(data?.pppoeSessions ?? []).map((session) => (
              <tr key={session.id}>
                <td><strong>{session.username}</strong></td><td>{session.assignedIp || '—'}</td>
                <td>{dateLabel(session.connectedAt)}</td>
                <td>{session.durationSeconds == null ? '—' : `${Math.floor(session.durationSeconds / 60)} min`}</td>
                <td><strong>{bytes(session.downloadBytes)} down</strong><small>{bytes(session.uploadBytes)} up</small></td>
                <td><span className={`isp-status is-${session.sessionStatus}`}>{session.sessionStatus}</span></td>
              </tr>
            ))}
            {!data?.pppoeSessions.length && <tr><td colSpan={6} className="isp-empty">No PPPoE session telemetry is currently recorded.</td></tr>}
            </tbody>
          </table></div>
        </article>
      )}

      {tab === 'vouchers' && (
        <article className="isp-module-panel">
          <div className="isp-module-heading"><div><h2>Voucher analytics</h2><p>Generated, redeemed and unused voucher records</p></div></div>
          <div className="isp-stat-grid">
            {[
              ['Generated', voucher?.generated ?? 0],
              ['Redeemed', voucher?.redeemed ?? 0],
              ['Unused', voucher?.unused ?? 0],
              ['Expired', voucher?.expired ?? 0],
              ['Revenue', formatKsh(voucher?.revenueKsh ?? 0)],
            ].map(([label, value]) => <div key={String(label)}><small>{label}</small><strong>{value}</strong></div>)}
          </div>
          <div className="isp-table-wrap"><table className="isp-table">
            <thead><tr><th>Voucher code</th><th>Redemption time</th></tr></thead>
            <tbody>{(data?.voucherUsage ?? []).map((usage) => (
              <tr key={usage.id}><td><strong>{usage.voucherCode}</strong></td><td>{dateLabel(usage.redeemedAt)}</td></tr>
            ))}
            {!data?.voucherUsage.length && <tr><td colSpan={2} className="isp-empty">No voucher usage has been recorded.</td></tr>}
            </tbody>
          </table></div>
        </article>
      )}

      {tab === 'alerts' && (
        <article className="isp-module-panel">
          <div className="isp-module-heading"><div><h2>Network alerts</h2><p>Router, synchronization and payment integration incidents</p></div></div>
          <div className="isp-alert-list">
            {(data?.networkAlerts ?? []).map((alert) => (
              <div className={`isp-alert-row is-${alert.severity}`} key={alert.id}>
                <span><AlertTriangle size={16} /></span>
                <div><strong>{alert.title}</strong><small>{alert.description}</small><time>{dateLabel(alert.detectedAt)}</time></div>
                <b>{alert.resolutionStatus}</b>
              </div>
            ))}
            {!data?.networkAlerts.length && <p className="isp-empty">No network alerts recorded.</p>}
          </div>
          {!canResolveAlerts && <p className="isp-note">Only technical support, administrators and superadmins can resolve alerts.</p>}
        </article>
      )}

      {tab === 'activity' && (
        <article className="isp-module-panel">
          <div className="isp-module-heading"><div><h2>Administrator activity</h2><p>Security and operational audit log</p></div></div>
          <div className="isp-table-wrap"><table className="isp-table">
            <thead><tr><th>Timestamp</th><th>Action</th><th>Severity</th><th>Details</th></tr></thead>
            <tbody>{(data?.activity ?? []).map((entry) => (
              <tr key={entry.id}><td>{dateLabel(entry.createdAt)}</td><td><strong>{entry.action.replaceAll('_', ' ')}</strong></td>
                <td><span className={`isp-status is-${entry.severity}`}>{entry.severity}</span></td>
                <td><code>{JSON.stringify(entry.details)}</code></td></tr>
            ))}
            {!data?.activity.length && <tr><td colSpan={4} className="isp-empty">No activity entries recorded.</td></tr>}
            </tbody>
          </table></div>
        </article>
      )}
    </section>
  );
}
