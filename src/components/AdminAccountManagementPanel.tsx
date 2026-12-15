import { useEffect, useState, type FormEvent } from 'react';
import type { AdminAccount } from '../lib/adminRepository';

interface Props {
  accounts: AdminAccount[];
  onLoad: () => Promise<void>;
  onCreate: (username: string, password: string, role: 'admin' | 'superadmin') => Promise<void>;
  onResetPassword: (userId: string, password: string) => Promise<void>;
}

export function AdminAccountManagementPanel({ accounts, onLoad, onCreate, onResetPassword }: Props) {
  const [newUsername, setNewUsername] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newRole, setNewRole] = useState<'admin' | 'superadmin'>('admin');
  const [resetPasswords, setResetPasswords] = useState<Record<string, string>>({});
  const [issuedCredential, setIssuedCredential] = useState<{ username: string; password: string } | null>(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => { void onLoad().catch((error) => setMessage(error.message)); }, [onLoad]);

  const submitCreate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setMessage('');
    try {
      await onCreate(newUsername, newPassword, newRole);
      setIssuedCredential({ username: newUsername.trim().toLowerCase(), password: newPassword });
      setNewUsername('');
      setNewPassword('');
      setMessage(`${newRole === 'superadmin' ? 'Superadmin' : 'Admin'} created. Share the temporary password securely; they must change it at first sign-in.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Admin account could not be created.');
    } finally {
      setBusy(false);
    }
  };

  const submitReset = async (account: AdminAccount) => {
    const password = resetPasswords[account.user_id] ?? '';
    if (password.length < 12) {
      setMessage('Temporary passwords must contain at least 12 characters.');
      return;
    }
    setBusy(true);
    setMessage('');
    try {
      await onResetPassword(account.user_id, password);
      setIssuedCredential({ username: account.username, password });
      setMessage(`Password reset for ${account.username}. They must change it at next sign-in.`);
      await onLoad();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Password could not be reset.');
    } finally {
      setBusy(false);
    }
  };

  return <div className="admin-account-management">
    {message && <p className="admin-maintenance-message" role="status">{message}</p>}
    {issuedCredential && <section className="issued-admin-credential" aria-label="Temporary admin credential">
      <div><strong>Temporary password for {issuedCredential.username}</strong><span>{issuedCredential.password}</span></div>
      <button type="button" onClick={() => void navigator.clipboard.writeText(issuedCredential.password)}>Copy password</button>
      <button type="button" onClick={() => setIssuedCredential(null)}>Hide password</button>
    </section>}
    <div className="managed-customers-view">
      <form className="managed-customer-form" onSubmit={submitCreate}>
        <small className="managed-customer-eyebrow">NEW STAFF ACCOUNT</small>
        <h2>Create an administrator account</h2>
        <p>Superadmins can manage administrator accounts. Admins can manage billing, packages, vouchers, and customer accounts.</p>
        <label htmlFor="new-admin-role">Access level</label>
        <select id="new-admin-role" value={newRole} onChange={(event) => setNewRole(event.target.value as 'admin' | 'superadmin')}>
          <option value="admin">Admin</option>
          <option value="superadmin">Superadmin</option>
        </select>
        <label htmlFor="new-admin-username">Username</label>
        <input id="new-admin-username" autoComplete="off" minLength={3} maxLength={30} pattern="[A-Za-z0-9][A-Za-z0-9._-]{2,29}" value={newUsername} onChange={(event) => setNewUsername(event.target.value)} required />
        <label htmlFor="new-admin-password">Temporary password</label>
        <input id="new-admin-password" type="password" autoComplete="new-password" minLength={12} maxLength={72} value={newPassword} onChange={(event) => setNewPassword(event.target.value)} required />
        <small>At least 12 characters. Give it directly to the admin; it must be changed at first sign-in.</small>
        <button disabled={busy}>{busy ? 'Creating…' : 'Create admin'}</button>
      </form>
      <section className="managed-customer-list">
        <div className="panel-heading">
          <div><h2>Admin accounts</h2><p>{accounts.length} account{accounts.length === 1 ? '' : 's'}</p></div>
          <button type="button" disabled={busy} onClick={() => void onLoad().catch((error) => setMessage(error.message))}>Refresh</button>
        </div>
        <div className="managed-admin-rows">
          {accounts.map((account) => <article className="managed-admin-row" key={account.user_id}>
            <div><strong>{account.username}</strong><small>{account.role === 'superadmin' ? 'Superadmin' : 'Admin'} · {account.must_change_password ? 'Password change required' : `Created ${new Date(account.created_at).toLocaleDateString()}`}</small></div>
            <input aria-label={`Temporary password for ${account.username}`} type="password" autoComplete="new-password" minLength={12} maxLength={72} placeholder="New temporary password" value={resetPasswords[account.user_id] ?? ''} onChange={(event) => setResetPasswords((current) => ({ ...current, [account.user_id]: event.target.value }))} />
            <button type="button" disabled={busy} onClick={() => void submitReset(account)}>{busy ? 'Working…' : 'Reset password'}</button>
          </article>)}
          {!accounts.length && <p className="managed-customer-empty">No admin accounts are listed yet.</p>}
        </div>
      </section>
    </div>
  </div>;
}
