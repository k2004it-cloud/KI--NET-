import { useState, type FormEvent } from 'react';
import type { StaffRole } from './AdminAccessView';
import { SystemFooter } from './SystemFooter';

export function AdminPasswordChangeView({ role, onChangePassword, onSignOut }: {
  role: StaffRole;
  onChangePassword: (password: string) => Promise<string | null>;
  onSignOut: () => void;
}) {
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (password !== confirm) return setError('Passwords do not match.');
    if (password.length < 12) return setError('Use at least 12 characters.');
    setBusy(true);
    setError('');
    try { setError(await onChangePassword(password) ?? ''); }
    catch { setError('Password could not be changed. Try again.'); }
    finally { setBusy(false); }
  };
  return <main className="admin-access-page"><form className="admin-access-card" onSubmit={submit}>
    <small className="managed-customer-eyebrow">{role.toUpperCase()} ACCOUNT</small>
    <h1>Set a new password</h1>
    <p>Your temporary password must be replaced before you can use the console. Choose at least 12 characters.</p>
    <label htmlFor="new-staff-password">New password</label>
    <input id="new-staff-password" type="password" autoComplete="new-password" minLength={12} value={password} onChange={(event) => setPassword(event.target.value)} required />
    <label htmlFor="confirm-staff-password">Confirm new password</label>
    <input id="confirm-staff-password" type="password" autoComplete="new-password" minLength={12} value={confirm} onChange={(event) => setConfirm(event.target.value)} required />
    {error && <p className="admin-access-error" role="alert">{error}</p>}
    <button disabled={busy}>{busy ? 'Saving…' : 'Change password'}</button>
    <button type="button" className="admin-access-secondary" onClick={onSignOut}>Sign out</button>
  </form><SystemFooter /></main>;
}
