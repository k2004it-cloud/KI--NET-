import { useState, type FormEvent } from 'react';
import { SystemFooter } from './SystemFooter';

export type StaffRole = 'admin' | 'superadmin';

interface AdminAccessViewProps {
  role: StaffRole;
  onSignIn: (username: string, password: string, role: StaffRole) => Promise<string | null>;
}

export function AdminAccessView({ role, onSignIn }: AdminAccessViewProps) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const superadmin = role === 'superadmin';

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      setError(await onSignIn(username, password, role) ?? '');
    } catch {
      setError('Sign-in could not be completed. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="admin-access-page">
      <header className="admin-access-header">
        <span className="admin-access-brand">K-NET BILLING</span>
      </header>
      <form className="admin-access-card" onSubmit={submit}>
        <small className="managed-customer-eyebrow">{superadmin ? 'SYSTEM MAINTENANCE' : 'STAFF ACCESS'}</small>
        <h1>{superadmin ? 'Superadmin sign in' : 'Admin sign in'}</h1>
        <p>{superadmin ? 'Maintain administrator accounts and recover access.' : 'Sign in to manage billing, packages, vouchers, and customer accounts.'}</p>
        <label htmlFor="staff-username">Username</label>
        <input id="staff-username" autoComplete="username" value={username} onChange={(event) => setUsername(event.target.value)} required />
        <label htmlFor="staff-password">Password</label>
        <input id="staff-password" type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} required />
        {error && <p className="admin-access-error" role="alert">{error}</p>}
        <button disabled={busy}>{busy ? 'Signing in…' : `Sign in as ${superadmin ? 'superadmin' : 'admin'}`}</button>
      </form>
      <SystemFooter />
    </main>
  );
}
