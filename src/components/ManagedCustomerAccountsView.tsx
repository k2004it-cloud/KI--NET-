import { useState, type FormEvent } from 'react';
import type { ManagedCustomerAccount } from '../types/aura';

interface ManagedCustomerAccountsViewProps {
  accounts: ManagedCustomerAccount[];
  canCreate: boolean;
  onCreateAccount: (username: string, password: string) => Promise<void>;
  onRevokeWifi: (userId: string) => Promise<void>;
}

export function ManagedCustomerAccountsView({ accounts, canCreate, onCreateAccount, onRevokeWifi }: ManagedCustomerAccountsViewProps) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState(false);
  const [saving, setSaving] = useState(false);
  const [revoked, setRevoked] = useState<string[]>([]);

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

  return (
    <section className="managed-customers-view">
      {canCreate ? <form className="managed-customer-form" onSubmit={submit}>
        <div>
          <span className="managed-customer-eyebrow">CUSTOMER ACCESS</span>
          <h2>Create a managed customer</h2>
          <p>Managed customers receive 10 Mbps Wi-Fi access with no expiry. An administrator can revoke access below.</p>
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
        {message && <p className={error ? 'managed-customer-message is-error' : 'managed-customer-message'} role={error ? 'alert' : 'status'}>{message}</p>}
        <button type="submit" disabled={saving}>{saving ? 'Creating account…' : 'Create customer account'}</button>
      </form> : <section className="managed-customer-form">
        <span className="managed-customer-eyebrow">CUSTOMER ACCESS</span>
        <h2>Managed customer accounts</h2>
        <p>Only an administrator can create username and password customer accounts.</p>
      </section>}

      <section className="managed-customer-list">
        <div className="panel-heading">
          <div><h2>Managed customer accounts</h2><p>{accounts.length} account{accounts.length === 1 ? '' : 's'}</p></div>
        </div>
        {accounts.length ? (
          <div className="managed-customer-rows">
            {accounts.map((account) => (
              <div className="managed-customer-row" key={account.userId}>
                <strong>{account.username}</strong><span>{revoked.includes(account.userId) ? 'Access revocation queued' : '10 Mbps · no expiry'}</span><small>Created {account.createdAt}</small>
                {canCreate && <button type="button" disabled={revoked.includes(account.userId)} onClick={async () => {
                  setMessage('');
                  try {
                    await onRevokeWifi(account.userId);
                    setRevoked((current) => [...current, account.userId]);
                  } catch (reason) {
                    setMessage(reason instanceof Error ? reason.message : 'Could not revoke Wi-Fi access.');
                    setError(true);
                  }
                }}>Revoke Wi-Fi</button>}
              </div>
            ))}
          </div>
        ) : <p className="managed-customer-empty">No managed customer accounts yet.</p>}
      </section>
    </section>
  );
}
