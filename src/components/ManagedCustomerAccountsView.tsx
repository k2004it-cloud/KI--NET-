import { useState, type FormEvent } from 'react';
import type { ManagedCustomerAccount, ManagedCustomerAccountAction } from '../types/aura';

interface ManagedCustomerAccountsViewProps {
  accounts: ManagedCustomerAccount[];
  canCreate: boolean;
  onCreateAccount: (username: string, password: string) => Promise<void>;
  onAccountAction: (userId: string, action: ManagedCustomerAccountAction) => Promise<void>;
}

function accessStatusLabel(account: ManagedCustomerAccount) {
  if (account.deleteRequested) return 'Deletion queued · waiting for router';
  switch (account.accessStatus) {
    case 'payment_confirmed':
    case 'provisioning':
      return 'Wi-Fi access syncing';
    case 'provisioning_failed':
      return 'Router sync needs attention';
    case 'activated':
      return '10 Mbps · active';
    case 'revocation_pending':
      return 'Wi-Fi revocation queued';
    case 'revoked':
      return 'Wi-Fi access revoked';
    case 'missing':
      return 'Wi-Fi record missing';
  }
}

export function ManagedCustomerAccountsView({ accounts, canCreate, onCreateAccount, onAccountAction }: ManagedCustomerAccountsViewProps) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState(false);
  const [saving, setSaving] = useState(false);
  const [busyAccountId, setBusyAccountId] = useState('');

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaving(true);
    setMessage('');
    try {
      await onCreateAccount(username.trim(), password);
      setMessage(`Customer account "${username.trim()}" was created.`);
      setError(false);
      setUsername('');
      setPassword('');
    } catch (reason) {
      setMessage(reason instanceof Error ? reason.message : 'Account could not be created.');
      setError(true);
    } finally {
      setSaving(false);
    }
  };

  const handleAccountAction = async (account: ManagedCustomerAccount, action: ManagedCustomerAccountAction) => {
    if (action === 'delete' && !window.confirm(
      `Permanently delete "${account.username}"? If Wi-Fi is not already revoked, deletion waits until the router confirms access is disabled. This cannot be undone.`,
    )) return;

    setBusyAccountId(account.userId);
    setMessage('');
    try {
      await onAccountAction(account.userId, action);
      setError(false);
      setMessage(action === 'revoke'
        ? `Wi-Fi revocation queued for "${account.username}".`
        : action === 'restore'
          ? `Wi-Fi restoration queued for "${account.username}".`
          : `Deletion requested for "${account.username}". If Wi-Fi access is still active, the account will be removed after the router confirms revocation.`);
    } catch (reason) {
      setMessage(reason instanceof Error ? reason.message : 'The managed account action could not be completed.');
      setError(true);
    } finally {
      setBusyAccountId('');
    }
  };

  return (
    <section className="managed-customers-view">
      {canCreate ? <form className="managed-customer-form" onSubmit={submit}>
        <div>
          <span className="managed-customer-eyebrow">CUSTOMER ACCESS</span>
          <h2>Create a managed customer</h2>
          <p>Managed customers receive 10 Mbps Wi-Fi access with no expiry. Administrators can revoke or restore access below.</p>
        </div>
        <label htmlFor="managed-customer-username">Username</label>
        <input
          id="managed-customer-username"
          type="text"
          minLength={3}
          maxLength={30}
          pattern="[A-Za-z0-9][A-Za-z0-9._-]{2,29}"
          autoComplete="off"
          value={username}
          onChange={(event) => setUsername(event.target.value)}
          required
        />
        <label htmlFor="managed-customer-password">Temporary password</label>
        <input
          id="managed-customer-password"
          type="password"
          minLength={8}
          maxLength={72}
          autoComplete="new-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          required
        />
        <small>Give the password to the customer securely. It is not shown again after creation.</small>
        <button type="submit" disabled={saving}>{saving ? 'Creating account…' : 'Create customer account'}</button>
      </form> : <section className="managed-customer-form">
        <span className="managed-customer-eyebrow">CUSTOMER ACCESS</span>
        <h2>Managed customer accounts</h2>
        <p>Only an administrator can create username and password customer accounts.</p>
      </section>}
      {message && <p className={error ? 'managed-customer-message is-error' : 'managed-customer-message'} role={error ? 'alert' : 'status'}>{message}</p>}

      <section className="managed-customer-list">
        <div className="panel-heading">
          <div><h2>Managed customer accounts</h2><p>{accounts.length} account{accounts.length === 1 ? '' : 's'}</p></div>
        </div>
        {accounts.length ? (
          <div className="managed-customer-rows">
            {accounts.map((account) => (
              <div className="managed-customer-row" key={account.userId}>
                <strong>{account.username}</strong>
                <span className={`managed-customer-status is-${account.deleteRequested || account.accessStatus === 'revocation_pending' || account.accessStatus === 'provisioning_failed' ? 'pending' : account.accessStatus === 'revoked' || account.accessStatus === 'missing' ? 'inactive' : 'active'}`}>
                  {accessStatusLabel(account)}
                </span>
                <small>Created {account.createdAt}</small>
                {canCreate && <div className="managed-customer-actions">
                  {!account.deleteRequested && (account.accessStatus === 'revocation_pending' || account.accessStatus === 'revoked' ? (
                    <button
                      type="button"
                      disabled={busyAccountId === account.userId}
                      onClick={() => { void handleAccountAction(account, 'restore'); }}
                    >
                      {busyAccountId === account.userId ? 'Working…' : 'Restore Wi-Fi'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={busyAccountId === account.userId || account.accessStatus === 'missing'}
                      onClick={() => { void handleAccountAction(account, 'revoke'); }}
                    >
                      {busyAccountId === account.userId ? 'Working…' : 'Revoke Wi-Fi'}
                    </button>
                  ))}
                  {!account.deleteRequested && <button
                    type="button"
                    className="is-danger"
                    disabled={busyAccountId === account.userId || account.accessStatus === 'missing'}
                    onClick={() => { void handleAccountAction(account, 'delete'); }}
                  >
                    {busyAccountId === account.userId ? 'Working…' : 'Delete account'}
                  </button>}
                </div>}
              </div>
            ))}
          </div>
        ) : <p className="managed-customer-empty">No managed customer accounts yet.</p>}
      </section>
    </section>
  );
}
