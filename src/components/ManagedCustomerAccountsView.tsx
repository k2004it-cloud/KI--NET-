import { useMemo, useState, type FormEvent } from 'react';
import {
  Check,
  ChevronDown,
  Download,
  Eye,
  EyeOff,
  KeyRound,
  Pencil,
  RefreshCw,
  Search,
  ShieldBan,
  Trash2,
  UserCheck,
  WifiOff,
  X,
} from 'lucide-react';
import type {
  ManagedCustomerAccount,
  ManagedCustomerAccountAction,
  ManagedCustomerCreateInput,
  ManagedCustomerUpdateInput,
} from '../types/aura';

interface ManagedCustomerAccountsViewProps {
  accounts: ManagedCustomerAccount[];
  canCreate: boolean;
  onCreateAccount: (input: ManagedCustomerCreateInput) => Promise<void>;
  onAccountAction: (
    userId: string,
    action: ManagedCustomerAccountAction,
    payload?: ManagedCustomerUpdateInput & { password?: string },
  ) => Promise<void>;
}

type AccountFilter = 'all' | 'active' | 'suspended' | 'revoked' | 'pending';

function accessLabel(account: ManagedCustomerAccount) {
  if (account.deleteRequested) return 'Deletion queued';
  if (account.accountStatus === 'suspended') return 'Account suspended';
  switch (account.accessStatus) {
    case 'activated': return 'Authorized';
    case 'payment_confirmed':
    case 'provisioning': return 'Syncing';
    case 'provisioning_failed': return 'Sync failed';
    case 'revocation_pending': return 'Revocation queued';
    case 'revoked': return 'Revoked';
    default: return 'Record missing';
  }
}

function generatedPassword() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%';
  const values = crypto.getRandomValues(new Uint32Array(16));
  return Array.from(values, (value) => alphabet[value % alphabet.length]).join('');
}

function passwordStrength(password: string) {
  let score = 0;
  if (password.length >= 12) score += 1;
  if (password.length >= 16) score += 1;
  if (/[a-z]/.test(password) && /[A-Z]/.test(password)) score += 1;
  if (/\d/.test(password)) score += 1;
  if (/[^A-Za-z0-9]/.test(password)) score += 1;
  return Math.min(score, 4);
}

function escapeCsv(value: string) {
  return `"${value.replace(/"/g, '""')}"`;
}

export function ManagedCustomerAccountsView({
  accounts,
  canCreate,
  onCreateAccount,
  onAccountAction,
}: ManagedCustomerAccountsViewProps) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [customerReference, setCustomerReference] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState(false);
  const [createdCredentials, setCreatedCredentials] = useState<{ username: string; password: string } | null>(null);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<AccountFilter>('all');
  const [sort, setSort] = useState<'newest' | 'oldest' | 'username'>('newest');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [drawerAccountId, setDrawerAccountId] = useState('');
  const [editMode, setEditMode] = useState(false);
  const [editName, setEditName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editReference, setEditReference] = useState('');
  const [resetPassword, setResetPassword] = useState('');
  const [resetVisible, setResetVisible] = useState(false);

  const drawerAccount = accounts.find((account) => account.userId === drawerAccountId) ?? null;
  const normalizedUsername = username.trim().toLowerCase();
  const usernameUnavailable = accounts.some((account) => account.username.toLowerCase() === normalizedUsername);
  const usernameValid = /^[a-z0-9][a-z0-9._-]{2,29}$/.test(normalizedUsername);
  const strength = passwordStrength(password);

  const filteredAccounts = useMemo(() => {
    const query = search.trim().toLowerCase();
    const result = accounts.filter((account) => {
      const matchesSearch = !query || [
        account.username,
        account.customerName,
        account.phoneNumber,
        account.customerReference,
      ].some((value) => value.toLowerCase().includes(query));
      const matchesFilter = filter === 'all'
        || (filter === 'active' && account.accountStatus === 'active' && account.accessStatus !== 'revoked')
        || (filter === 'suspended' && account.accountStatus === 'suspended')
        || (filter === 'revoked' && (account.accessStatus === 'revoked' || account.accessStatus === 'revocation_pending'))
        || (filter === 'pending' && ['payment_confirmed', 'provisioning', 'provisioning_failed'].includes(account.accessStatus));
      return matchesSearch && matchesFilter;
    });
    return [...result].sort((left, right) => {
      if (sort === 'username') return left.username.localeCompare(right.username);
      const leftTime = new Date(left.createdAt).getTime();
      const rightTime = new Date(right.createdAt).getTime();
      return sort === 'oldest' ? leftTime - rightTime : rightTime - leftTime;
    });
  }, [accounts, filter, search, sort]);

  const pageSize = 10;
  const pageCount = Math.max(1, Math.ceil(filteredAccounts.length / pageSize));
  const currentPage = Math.min(page, pageCount);
  const visibleAccounts = filteredAccounts.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(false);
    setMessage('');
    setCreatedCredentials(null);
    if (!usernameValid) {
      setError(true);
      setMessage('Enter a valid username of 3-30 letters, numbers, dots, underscores or hyphens.');
      return;
    }
    if (usernameUnavailable) {
      setError(true);
      setMessage('This username is already in use.');
      return;
    }
    if (password.length < 12 || strength < 3) {
      setError(true);
      setMessage('Use a stronger temporary password with at least 12 characters.');
      return;
    }
    setSaving(true);
    try {
      await onCreateAccount({
        username: normalizedUsername,
        password,
        customerName: customerName.trim(),
        phoneNumber: phoneNumber.trim(),
        customerReference: customerReference.trim(),
      });
      setCreatedCredentials({ username: normalizedUsername, password });
      setMessage(`Customer "${normalizedUsername}" was created successfully.`);
      setUsername('');
      setPassword('');
      setCustomerName('');
      setPhoneNumber('');
      setCustomerReference('');
    } catch (reason) {
      setError(true);
      setMessage(reason instanceof Error ? reason.message : 'Account could not be created.');
    } finally {
      setSaving(false);
    }
  };

  const runAction = async (
    account: ManagedCustomerAccount,
    action: ManagedCustomerAccountAction,
    payload?: ManagedCustomerUpdateInput & { password?: string },
  ) => {
    const confirmations: Partial<Record<ManagedCustomerAccountAction, string>> = {
      delete: `Permanently delete "${account.username}"? If Wi-Fi is still active, deletion waits for router confirmation.`,
      revoke: `Revoke Wi-Fi access for "${account.username}"?`,
      suspend: `Suspend "${account.username}" and revoke network access?`,
      'reset-password': `Reset the password for "${account.username}"?`,
    };
    if (confirmations[action] && !window.confirm(confirmations[action]!)) return;
    setBusyId(account.userId);
    setMessage('');
    try {
      await onAccountAction(account.userId, action, payload);
      setError(false);
      setMessage(action === 'delete'
        ? `Deletion requested for "${account.username}".`
        : action === 'revoke'
          ? `Wi-Fi revocation queued for "${account.username}".`
          : action === 'restore' || action === 'reactivate'
            ? `Wi-Fi restoration queued for "${account.username}".`
            : action === 'suspend'
              ? `"${account.username}" was suspended.`
              : action === 'reset-password'
                ? `Temporary password reset for "${account.username}".`
                : `Customer information updated for "${account.username}".`);
      if (action === 'update') setEditMode(false);
    } catch (reason) {
      setError(true);
      setMessage(reason instanceof Error ? reason.message : 'The account action could not be completed.');
    } finally {
      setBusyId('');
    }
  };

  const openDrawer = (account: ManagedCustomerAccount) => {
    setDrawerAccountId(account.userId);
    setEditName(account.customerName);
    setEditPhone(account.phoneNumber);
    setEditReference(account.customerReference);
    setResetPassword('');
    setEditMode(false);
  };

  const copyText = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setError(false);
      setMessage('Copied to clipboard.');
    } catch {
      setError(true);
      setMessage('Clipboard unavailable. Select the credentials and copy manually.');
    }
  };

  const exportCsv = () => {
    const rows = [
      ['Username', 'Customer name', 'Phone', 'Reference', 'Created', 'Account status', 'Wi-Fi status', 'Package', 'Last activity'].join(','),
      ...filteredAccounts.map((account) => [
        account.username,
        account.customerName,
        account.phoneNumber,
        account.customerReference,
        account.createdAt,
        account.accountStatus,
        accessLabel(account),
        account.assignedPackage,
        account.lastActivity ?? '',
      ].map((value) => escapeCsv(String(value))).join(',')),
    ];
    const url = URL.createObjectURL(new Blob([rows.join('\r\n')], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'k-net-managed-customers.csv';
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <section className="managed-customers-view">
      {canCreate ? (
        <form className="managed-customer-form" onSubmit={submit}>
          <div>
            <span className="managed-customer-eyebrow">CUSTOMER ACCESS</span>
            <h2>Create managed customer</h2>
            <p>Create a secure portal and Wi-Fi account.</p>
          </div>
          <label htmlFor="managed-username">Username</label>
          <input id="managed-username" value={username} maxLength={30} autoComplete="off"
            onChange={(event) => setUsername(event.target.value.toLowerCase())} required />
          {normalizedUsername && (
            <small className={usernameValid && !usernameUnavailable ? 'managed-field-success' : 'managed-field-error'}>
              {usernameUnavailable ? 'Username is already taken.' : usernameValid ? 'Username is available.' : 'Use 3-30 letters, numbers, dots, underscores or hyphens.'}
            </small>
          )}
          <label htmlFor="managed-password">Temporary password</label>
          <div className="managed-password-input">
            <input id="managed-password" type={showPassword ? 'text' : 'password'} value={password}
              minLength={12} maxLength={72} autoComplete="new-password"
              onChange={(event) => setPassword(event.target.value)} required />
            <button type="button" aria-label={showPassword ? 'Hide password' : 'Show password'} onClick={() => setShowPassword((shown) => !shown)}>
              {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
          </div>
          <div className="managed-password-tools">
            <button type="button" onClick={() => setPassword(generatedPassword())}><RefreshCw size={13} /> Generate secure password</button>
            <div className="managed-strength" aria-label={`Password strength ${strength} of 4`}>
              {[1, 2, 3, 4].map((level) => <i key={level} className={level <= strength ? 'is-filled' : ''} />)}
              <span>{strength >= 3 ? 'Strong' : strength > 0 ? 'Weak' : 'No password'}</span>
            </div>
          </div>
          <div className="managed-form-grid">
            <label>Customer name <input value={customerName} maxLength={80} onChange={(event) => setCustomerName(event.target.value)} /></label>
            <label>Contact number <input value={phoneNumber} maxLength={20} placeholder="+254..." onChange={(event) => setPhoneNumber(event.target.value)} /></label>
            <label>Customer reference <input value={customerReference} maxLength={40} onChange={(event) => setCustomerReference(event.target.value)} /></label>
          </div>
          {createdCredentials && (
            <div className="managed-created-credentials">
              <div><small>New credentials</small><strong>{createdCredentials.username}</strong><code>{createdCredentials.password}</code></div>
              <button type="button" onClick={() => { void copyText(`${createdCredentials.username}\n${createdCredentials.password}`); }}>Copy credentials</button>
            </div>
          )}
          <button type="submit" disabled={saving || usernameUnavailable || !usernameValid || strength < 3}>
            {saving ? 'Creating account…' : 'Create customer account'}
          </button>
        </form>
      ) : (
        <section className="managed-customer-form">
          <span className="managed-customer-eyebrow">CUSTOMER ACCESS</span>
          <h2>Managed customer accounts</h2>
          <p>Only an administrator can create customer accounts.</p>
        </section>
      )}

      <section className="managed-customer-list">
        <div className="managed-table-toolbar">
          <div><h2>Customer accounts</h2><p>{filteredAccounts.length} of {accounts.length} accounts</p></div>
          <div className="managed-table-actions">
            <label className="managed-search"><Search size={14} /><input value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} placeholder="Search customers..." /></label>
            <label className="managed-select"><select value={filter} onChange={(event) => { setFilter(event.target.value as AccountFilter); setPage(1); }}>
              <option value="all">All statuses</option><option value="active">Active</option><option value="suspended">Suspended</option><option value="revoked">Wi-Fi revoked</option><option value="pending">Sync pending</option>
            </select><ChevronDown size={13} /></label>
            <button type="button" onClick={exportCsv}><Download size={14} /> Export</button>
          </div>
        </div>

        {selected.size > 0 && (
          <div className="managed-bulk-bar">
            <strong>{selected.size} selected</strong>
            <button type="button" onClick={() => {
              const target = accounts.find((account) => selected.has(account.userId));
              if (target) void runAction(target, 'revoke');
              setSelected(new Set());
            }}><WifiOff size={14} /> Revoke Wi-Fi</button>
            <button type="button" onClick={() => { setSelected(new Set()); }}><X size={14} /> Clear</button>
          </div>
        )}

        {message && <p className={error ? 'managed-customer-message is-error' : 'managed-customer-message'} role={error ? 'alert' : 'status'}>{message}</p>}
        <div className="managed-table-wrap">
          <table className="managed-account-table">
            <thead>
              <tr>
                <th><input type="checkbox" aria-label="Select all accounts" checked={visibleAccounts.length > 0 && visibleAccounts.every((account) => selected.has(account.userId))}
                  onChange={(event) => setSelected((current) => {
                    const next = new Set(current);
                    visibleAccounts.forEach((account) => event.target.checked ? next.add(account.userId) : next.delete(account.userId));
                    return next;
                  })} /></th>
                <th><button type="button" onClick={() => setSort((current) => current === 'username' ? 'newest' : 'username')}>Username</button></th>
                <th>Customer</th><th>Created</th><th>Account status</th><th>Wi-Fi status</th><th>Package</th><th>Last activity</th><th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {visibleAccounts.map((account) => (
                <tr key={account.userId}>
                  <td><input type="checkbox" aria-label={`Select ${account.username}`} checked={selected.has(account.userId)}
                    onChange={(event) => setSelected((current) => {
                      const next = new Set(current);
                      event.target.checked ? next.add(account.userId) : next.delete(account.userId);
                      return next;
                    })} /></td>
                  <td><button type="button" className="managed-username-link" onClick={() => openDrawer(account)}>{account.username}</button></td>
                  <td><strong>{account.customerName || '—'}</strong><small>{account.phoneNumber || account.customerReference || 'No contact details'}</small></td>
                  <td>{account.createdAt}</td>
                  <td><span className={`managed-account-status is-${account.accountStatus}`}>{account.accountStatus}</span></td>
                  <td><span className={`managed-wifi-status is-${account.accessStatus}`}>{accessLabel(account)}</span></td>
                  <td>{account.assignedPackage}</td>
                  <td>{account.lastActivity || 'No recent activity'}</td>
                  <td><button type="button" className="managed-row-menu" onClick={() => openDrawer(account)}>Manage</button></td>
                </tr>
              ))}
              {!visibleAccounts.length && <tr><td colSpan={9} className="managed-customer-empty">No customer accounts match this view.</td></tr>}
            </tbody>
          </table>
        </div>
        <div className="managed-pagination">
          <button type="button" disabled={currentPage === 1} onClick={() => setPage((value) => Math.max(1, value - 1))}>Previous</button>
          <span>Page {currentPage} of {pageCount}</span>
          <button type="button" disabled={currentPage === pageCount} onClick={() => setPage((value) => Math.min(pageCount, value + 1))}>Next</button>
        </div>
      </section>

      {drawerAccount && (
        <div className="managed-drawer-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setDrawerAccountId(''); }}>
          <aside className="managed-account-drawer" aria-label={`Account details for ${drawerAccount.username}`}>
            <div className="managed-drawer-heading">
              <div><span>CUSTOMER ACCOUNT</span><h2>{drawerAccount.username}</h2></div>
              <button type="button" aria-label="Close account details" onClick={() => setDrawerAccountId('')}><X size={18} /></button>
            </div>
            <div className="managed-drawer-statuses">
              <span className={`managed-account-status is-${drawerAccount.accountStatus}`}>{drawerAccount.accountStatus}</span>
              <span className={`managed-wifi-status is-${drawerAccount.accessStatus}`}>{accessLabel(drawerAccount)}</span>
            </div>
            {editMode ? (
              <div className="managed-edit-form">
                <label>Customer name <input value={editName} onChange={(event) => setEditName(event.target.value)} /></label>
                <label>Contact number <input value={editPhone} onChange={(event) => setEditPhone(event.target.value)} /></label>
                <label>Customer reference <input value={editReference} onChange={(event) => setEditReference(event.target.value)} /></label>
                <div><button type="button" onClick={() => void runAction(drawerAccount, 'update', { customerName: editName, phoneNumber: editPhone, customerReference: editReference })}><Check size={14} /> Save</button><button type="button" onClick={() => setEditMode(false)}>Cancel</button></div>
              </div>
            ) : (
              <dl className="managed-detail-grid">
                <div><dt>Customer name</dt><dd>{drawerAccount.customerName || 'Not provided'}</dd></div>
                <div><dt>Contact</dt><dd>{drawerAccount.phoneNumber || 'Not provided'}</dd></div>
                <div><dt>Reference</dt><dd>{drawerAccount.customerReference || 'Not assigned'}</dd></div>
                <div><dt>Created</dt><dd>{drawerAccount.createdAt}</dd></div>
                <div><dt>Assigned package</dt><dd>{drawerAccount.assignedPackage}</dd></div>
                <div><dt>Last activity</dt><dd>{drawerAccount.lastActivity || 'No activity recorded'}</dd></div>
              </dl>
            )}
            <section className="managed-drawer-section">
              <h3>Payment history</h3>
              <p>No account-specific payment history is linked to this profile yet.</p>
            </section>
            <section className="managed-drawer-section">
              <h3>Connection history</h3>
              <p>{drawerAccount.lastSessionCheck ? `Router checked this account at ${drawerAccount.lastSessionCheck}.` : 'No router session has been reported.'}</p>
              <div className="managed-network-detail"><WifiOff size={15} /><span>{accessLabel(drawerAccount)}</span></div>
            </section>
            {canCreate && (
              <div className="managed-drawer-actions">
                <button type="button" onClick={() => setEditMode(true)}><Pencil size={14} /> Edit</button>
                <div className="managed-reset-line">
                  <input type={resetVisible ? 'text' : 'password'} value={resetPassword} maxLength={72} placeholder="New temporary password"
                    onChange={(event) => setResetPassword(event.target.value)} />
                  <button type="button" aria-label="Toggle reset password visibility" onClick={() => setResetVisible((visible) => !visible)}>{resetVisible ? <EyeOff size={14} /> : <Eye size={14} />}</button>
                  <button type="button" disabled={passwordStrength(resetPassword) < 3} onClick={() => void runAction(drawerAccount, 'reset-password', { password: resetPassword })}><KeyRound size={14} /> Reset</button>
                </div>
                {drawerAccount.accountStatus === 'suspended' ? (
                  <button type="button" onClick={() => void runAction(drawerAccount, 'reactivate')}><UserCheck size={14} /> Reactivate</button>
                ) : (
                  <button type="button" onClick={() => void runAction(drawerAccount, 'suspend')}><ShieldBan size={14} /> Suspend</button>
                )}
                {drawerAccount.accessStatus === 'revoked' || drawerAccount.accessStatus === 'revocation_pending' ? (
                  <button type="button" disabled={drawerAccount.deleteRequested} onClick={() => void runAction(drawerAccount, 'restore')}><RefreshCw size={14} /> Restore Wi-Fi</button>
                ) : (
                  <button type="button" disabled={drawerAccount.accessStatus === 'missing'} onClick={() => void runAction(drawerAccount, 'revoke')}><WifiOff size={14} /> Revoke Wi-Fi</button>
                )}
                <button type="button" className="is-danger" disabled={drawerAccount.deleteRequested} onClick={() => void runAction(drawerAccount, 'delete')}><Trash2 size={14} /> Delete account</button>
              </div>
            )}
          </aside>
        </div>
      )}
    </section>
  );
}
