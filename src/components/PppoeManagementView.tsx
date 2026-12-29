import { useEffect, useState, type FormEvent } from 'react';
import { Copy, Network, Plus, RefreshCw, ShieldCheck, Trash2 } from 'lucide-react';
import type { MpesaPaymentStart, MpesaPaymentStatus } from '../lib/mpesaPayments';
import type { PppoeAccount, PppoeManualTerm, PppoePackageType, PppoeProfile, PppoeSyncStatus } from '../types/aura';

interface PppoeRenewalPrompt {
  accountId: string;
  receiptCode: string;
  amountKsh: number | null;
  planName: string;
  paymentPurpose: 'initial' | 'renewal';
  state: 'starting' | 'processing' | 'pending' | 'completed' | 'failed';
  message: string;
}

interface PppoeManagementViewProps {
  profiles: PppoeProfile[];
  accounts: PppoeAccount[];
  canManage: boolean;
  onLoad: () => Promise<unknown>;
  onCreateProfile: (name: string, uploadMbps: number, downloadMbps: number, packageType: PppoePackageType, monthlyPriceKsh: number | null) => Promise<PppoeProfile>;
  onUpdateProfile: (profileId: string, uploadMbps: number, downloadMbps: number, monthlyPriceKsh: number | null) => Promise<PppoeProfile>;
  onCreateAccount: (input: {
    customerName: string;
    username: string;
    phoneNumber: string;
    password: string;
    profileId: string;
    manualAccess: boolean;
    manualTerm: PppoeManualTerm;
  }) => Promise<PppoeAccount>;
  onUpdateAccount: (accountId: string, username: string, phoneNumber: string, profileId: string, password: string) => Promise<PppoeAccount>;
  onSetAccountEnabled: (accountId: string, enabled: boolean) => Promise<PppoeAccount>;
  onExtendManualAccount: (accountId: string, manualTerm: PppoeManualTerm) => Promise<PppoeAccount>;
  onRemoveAccount: (accountId: string) => Promise<PppoeAccount>;
  onStartPaymentPrompt: (phone: string) => Promise<MpesaPaymentStart>;
  onGetPaymentStatus: (receiptCode: string) => Promise<MpesaPaymentStatus>;
}

function isExpired(account: PppoeAccount, now: number) {
  if (account.packageType !== 'monthly' || !account.expiresAt) return false;
  const expiry = Date.parse(account.expiresAt);
  return Number.isFinite(expiry) && expiry <= now;
}

function isAwaitingInitialPayment(account: PppoeAccount) {
  return account.packageType === 'monthly' && !account.manualAccess && !account.expiresAt && !account.enabled;
}

function statusLabel(status: PppoeSyncStatus, enabled = true, expired = false, awaitingPayment = false) {
  if (expired && status === 'synced') return 'Expired';
  if (status === 'provisioning_failed') return expired ? 'Sync failed · expired' : 'Sync failed';
  if (status === 'pending' || status === 'provisioning') return expired ? 'Expired · syncing' : 'Syncing to router';
  if (awaitingPayment) return 'Awaiting payment';
  if (expired) return 'Expired';
  return enabled ? 'Ready' : 'Suspended';
}

function statusClass(status: PppoeSyncStatus, enabled = true, expired = false, awaitingPayment = false) {
  if (expired) return 'is-error';
  if (status === 'provisioning_failed') return 'is-error';
  if (status === 'pending' || status === 'provisioning') return 'is-pending';
  if (awaitingPayment) return 'is-pending';
  return enabled ? 'is-active' : 'is-suspended';
}

function isSyncDelayed(status: PppoeSyncStatus, createdAt: string, now: number) {
  const createdAtTime = Date.parse(createdAt);
  return (status === 'pending' || status === 'provisioning')
    && Number.isFinite(createdAtTime)
    && now - createdAtTime >= 2 * 60 * 1000;
}

function packageTermLabel(packageType: PppoePackageType) {
  return packageType === 'monthly' ? 'Monthly · 30 days' : 'Unlimited · no expiry';
}

function syncErrorMessage(reason: string | null) {
  if (reason === 'profile_error') return 'MikroTik could not create or update this PPP profile.';
  if (reason === 'user_error') return 'MikroTik could not create or update this PPP secret. Check for an existing username.';
  if (reason === 'routeros_error') return 'MikroTik reported a provisioning or removal error.';
  return '';
}

export function PppoeManagementView({
  profiles,
  accounts,
  canManage,
  onLoad,
  onCreateProfile,
  onUpdateProfile,
  onCreateAccount,
  onUpdateAccount,
  onSetAccountEnabled,
  onExtendManualAccount,
  onRemoveAccount,
  onStartPaymentPrompt,
  onGetPaymentStatus,
}: PppoeManagementViewProps) {
  const [profileName, setProfileName] = useState('');
  const [uploadMbps, setUploadMbps] = useState(10);
  const [downloadMbps, setDownloadMbps] = useState(20);
  const [packageType, setPackageType] = useState<PppoePackageType>('monthly');
  const [monthlyPriceKsh, setMonthlyPriceKsh] = useState(0);
  const [customerName, setCustomerName] = useState('');
  const [username, setUsername] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [password, setPassword] = useState('');
  const [profileId, setProfileId] = useState('');
  const [manualAccess, setManualAccess] = useState(false);
  const [manualTerm, setManualTerm] = useState<PppoeManualTerm>('30_days');
  const [manualExtensionTerms, setManualExtensionTerms] = useState<Record<string, PppoeManualTerm>>({});
  const [editingId, setEditingId] = useState('');
  const [editingUsername, setEditingUsername] = useState('');
  const [editingPhoneNumber, setEditingPhoneNumber] = useState('');
  const [editingProfileId, setEditingProfileId] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [profileDrafts, setProfileDrafts] = useState<Record<string, { uploadMbps: string; downloadMbps: string; monthlyPriceKsh: string }>>({});
  const [message, setMessage] = useState('');
  const [isError, setIsError] = useState(false);
  const [saving, setSaving] = useState(false);
  const [busyAccountId, setBusyAccountId] = useState('');
  const [issuedCredential, setIssuedCredential] = useState<{ accountId: string; username: string; password: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [currentTime, setCurrentTime] = useState(Date.now());
  const [renewalPrompt, setRenewalPrompt] = useState<PppoeRenewalPrompt | null>(null);
  const accountProfile = profiles.find((profile) => profile.id === profileId);

  useEffect(() => {
    const timer = window.setInterval(() => setCurrentTime(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!profileId || !profiles.some((profile) => profile.id === profileId && profile.syncStatus === 'synced')) {
      setProfileId(profiles.find((profile) => profile.syncStatus === 'synced')?.id ?? '');
    }
  }, [profileId, profiles]);

  const pendingPromptReceipt = renewalPrompt?.state === 'processing' ? renewalPrompt.receiptCode : null;
  const pendingPromptIsInitialPayment = renewalPrompt?.state === 'processing'
    && renewalPrompt.paymentPurpose === 'initial';
  const issuedCredentialAccount = issuedCredential
    ? accounts.find((account) => account.id === issuedCredential.accountId)
    : undefined;
  const issuedCredentialExpiry = issuedCredentialAccount?.expiresAt
    ? Date.parse(issuedCredentialAccount.expiresAt)
    : Number.NaN;
  const canShareIssuedCredential = Boolean(
    issuedCredentialAccount?.enabled
      && issuedCredentialAccount.syncStatus === 'synced'
      && (issuedCredentialAccount.packageType === 'unlimited'
        || (issuedCredentialAccount.manualAccess && !issuedCredentialAccount.expiresAt)
        || issuedCredentialExpiry > currentTime),
  );

  useEffect(() => {
    if (!pendingPromptReceipt) return;
    let active = true;
    let attempts = 0;
    let timer = 0;
    const poll = async () => {
      if (!active) return;
      attempts += 1;
      try {
        const result = await onGetPaymentStatus(pendingPromptReceipt);
        if (!active) return;
        if (result.status === 'completed') {
          active = false;
          window.clearInterval(timer);
          const confirmation = result.pppoeRenewalStatus === 'renewed'
            ? pendingPromptIsInitialPayment
              ? 'Initial payment confirmed. Account activation is queued for router sync.'
              : 'Payment confirmed. The PPPoE account was renewed and queued for router sync.'
            : result.pppoeRenewalStatus === 'account_unavailable'
              ? 'Payment was confirmed, but the account could not be activated. Contact support with this reference; do not pay again.'
              : 'Payment was confirmed, but the account update could not be verified. Contact support with this reference; do not pay again.';
          setRenewalPrompt((current) => current?.receiptCode === pendingPromptReceipt
            ? { ...current, state: 'completed', amountKsh: result.amountKsh, planName: result.planName, message: confirmation }
            : current);
          try {
            await onLoad();
          } catch (error) {
            const detail = error instanceof Error ? error.message : 'Account data could not be refreshed.';
            setRenewalPrompt((current) => current?.receiptCode === pendingPromptReceipt
              ? { ...current, message: `${confirmation} Refresh the account list: ${detail}` }
              : current);
          }
          return;
        }
        if (result.status === 'failed') {
          active = false;
          window.clearInterval(timer);
          setRenewalPrompt((current) => current?.receiptCode === pendingPromptReceipt
            ? { ...current, state: 'failed', message: 'M-Pesa did not confirm the payment. Check the customer’s M-Pesa message before trying again.' }
            : current);
          return;
        }
        if (attempts >= 60) {
          active = false;
          window.clearInterval(timer);
          setRenewalPrompt((current) => current?.receiptCode === pendingPromptReceipt
            ? { ...current, state: 'pending', message: 'The payment is still pending. Do not send another prompt; check this reference again shortly.' }
            : current);
        }
      } catch (error) {
        if (!active) return;
        const detail = error instanceof Error ? error.message : 'Payment status could not be checked.';
        if (attempts >= 60) {
          active = false;
          window.clearInterval(timer);
          setRenewalPrompt((current) => current?.receiptCode === pendingPromptReceipt
            ? { ...current, state: 'pending', message: `${detail} Do not send another prompt; check this reference again shortly.` }
            : current);
        } else {
          setRenewalPrompt((current) => current?.receiptCode === pendingPromptReceipt
            ? { ...current, message: `${detail} Retrying payment status check.` }
            : current);
        }
      }
    };

    void poll();
    timer = window.setInterval(() => { void poll(); }, 5000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [onGetPaymentStatus, onLoad, pendingPromptIsInitialPayment, pendingPromptReceipt]);

  const hasPendingSync = profiles.some((profile) => profile.syncStatus !== 'synced')
    || accounts.some((account) => account.deletionRequestedAt || account.syncStatus !== 'synced');
  const renewalPromptInFlight = renewalPrompt
    ? ['starting', 'processing', 'pending'].includes(renewalPrompt.state)
    : false;

  useEffect(() => {
    let active = true;
    const refresh = async () => {
      try {
        await onLoad();
      } catch (error) {
        if (active) {
          setIsError(true);
          setMessage(error instanceof Error ? error.message : 'PPPoE records could not be refreshed.');
        }
      }
    };
    void refresh();
    if (hasPendingSync) {
      const timer = window.setInterval(() => { void refresh(); }, 12_000);
      return () => {
        active = false;
        window.clearInterval(timer);
      };
    }
    return () => { active = false; };
  }, [hasPendingSync, onLoad]);

  const submitProfile = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaving(true);
    setIsError(false);
    setMessage('');
    try {
      await onCreateProfile(
        profileName.trim(),
        uploadMbps,
        downloadMbps,
        packageType,
        packageType === 'monthly' ? monthlyPriceKsh : null,
      );
      setProfileName('');
      setMonthlyPriceKsh(0);
      setMessage('PPPoE profile created. It will be available for account assignment after MikroTik sync completes.');
    } catch (reason) {
      setIsError(true);
      setMessage(reason instanceof Error ? reason.message : 'PPPoE profile could not be created.');
    } finally {
      setSaving(false);
    }
  };

  const submitAccount = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaving(true);
    setIsError(false);
    setMessage('');
    setIssuedCredential(null);
    try {
      const account = await onCreateAccount({
        customerName: customerName.trim(),
        username: username.trim(),
        phoneNumber: phoneNumber.trim(),
        password,
        profileId,
        manualAccess: accountProfile?.packageType === 'monthly' && manualAccess,
        manualTerm,
      });
      setIssuedCredential({
        accountId: account.id,
        username: username.trim().toLowerCase(),
        password,
      });
      setCustomerName('');
      setUsername('');
      setPhoneNumber('');
      setPassword('');
      setManualAccess(false);
      setManualTerm('30_days');
      setMessage(account.manualAccess
        ? `Manual account created without M-Pesa. ${account.expiresAt ? 'Thirty days of access are queued.' : 'Access has no expiry.'} Wait for router sync before sharing credentials.`
        : isAwaitingInitialPayment(account)
        ? 'Monthly account created disabled. Request the initial M-Pesa payment; access activates only after payment and router sync.'
        : 'Account created. Give the credentials to the customer after the status shows Ready.');
    } catch (reason) {
      setIsError(true);
      setMessage(reason instanceof Error ? reason.message : 'PPPoE account could not be created.');
    } finally {
      setSaving(false);
    }
  };

  const saveAccount = async (account: PppoeAccount) => {
    const updatedUsername = editingUsername.trim().toLowerCase();
    if (updatedUsername !== account.username && !newPassword) {
      setIsError(true);
      setMessage('Set a new password when changing the PPPoE username so you can give the customer the updated credentials.');
      return;
    }
    setBusyAccountId(account.id);
    setIsError(false);
    setMessage('');
    setIssuedCredential(null);
    try {
      const updatedAccount = await onUpdateAccount(account.id, updatedUsername, editingPhoneNumber.trim(), editingProfileId, newPassword);
      if (newPassword) {
        setIssuedCredential({
          accountId: updatedAccount.id,
          username: updatedUsername,
          password: newPassword,
        });
      }
      setMessage(`PPPoE account "${updatedUsername}" queued for update.`);
      setEditingId('');
      setNewPassword('');
    } catch (reason) {
      setIsError(true);
      setMessage(reason instanceof Error ? reason.message : 'PPPoE account could not be updated.');
    } finally {
      setBusyAccountId('');
    }
  };

  const saveProfile = async (profile: PppoeProfile) => {
    const draft = profileDrafts[profile.id];
    const upload = Number(draft?.uploadMbps ?? profile.uploadMbps);
    const download = Number(draft?.downloadMbps ?? profile.downloadMbps);
    const speedsChanged = upload !== profile.uploadMbps || download !== profile.downloadMbps;
    const price = profile.packageType === 'monthly'
      ? Number(draft?.monthlyPriceKsh ?? profile.monthlyPriceKsh ?? '')
      : null;
    if (!Number.isInteger(upload) || upload < 1 || upload > 1000
      || !Number.isInteger(download) || download < 1 || download > 1000) {
      setIsError(true);
      setMessage('Upload and download speeds must be whole numbers from 1 to 1000 Mbps.');
      return;
    }
    if (profile.packageType === 'monthly' && (!Number.isInteger(price) || !price || price < 1 || price > 250_000)) {
      setIsError(true);
      setMessage('Enter a Monthly price from KSh 1 to KSh 250,000.');
      return;
    }
    setBusyAccountId(profile.id);
    setIsError(false);
    setMessage('');
    try {
      await onUpdateProfile(profile.id, upload, download, price);
      setProfileDrafts((current) => {
        const updated = { ...current };
        delete updated[profile.id];
        return updated;
      });
      setMessage(speedsChanged
        ? `Profile "${profile.name}" saved. Speed changes are queued for router sync.`
        : `Profile "${profile.name}" saved.`);
    } catch (reason) {
      setIsError(true);
      setMessage(reason instanceof Error ? reason.message : 'PPPoE profile could not be saved.');
    } finally {
      setBusyAccountId('');
    }
  };

  const toggleAccount = async (account: PppoeAccount) => {
    setBusyAccountId(account.id);
    setIsError(false);
    setMessage('');
    try {
      await onSetAccountEnabled(account.id, !account.enabled);
      setMessage(`PPPoE account "${account.username}" queued to ${account.enabled ? 'suspend' : 'enable'}.`);
    } catch (reason) {
      setIsError(true);
      setMessage(reason instanceof Error ? reason.message : 'PPPoE account status could not be changed.');
    } finally {
      setBusyAccountId('');
    }
  };

  const sendPaymentPrompt = async (account: PppoeAccount) => {
    if (!account.phoneNumber || !canManage) return;
    const paymentPurpose = account.expiresAt ? 'renewal' : 'initial';
    const planName = `${account.profileName} PPPoE ${paymentPurpose === 'initial' ? 'initial payment' : 'monthly renewal'}`;
    setBusyAccountId(account.id);
    setIsError(false);
    setMessage('');
    setRenewalPrompt({
      accountId: account.id,
      receiptCode: '',
      amountKsh: null,
      planName,
      paymentPurpose,
      state: 'starting',
      message: `Sending an M-Pesa ${paymentPurpose === 'initial' ? 'payment' : 'renewal'} prompt to ${account.phoneNumber}…`,
    });
    try {
      const result = await onStartPaymentPrompt(account.phoneNumber);
      setRenewalPrompt({
        accountId: account.id,
        receiptCode: result.receiptCode,
        amountKsh: result.amountKsh ?? null,
        planName: result.planName ?? planName,
        paymentPurpose,
        state: 'processing',
        message: `M-Pesa prompt sent to ${account.phoneNumber}. Ask the customer to approve it.`,
      });
    } catch (error) {
      const detail = error instanceof Error ? error.message : 'M-Pesa payment prompt could not be sent.';
      setRenewalPrompt({
        accountId: account.id,
        receiptCode: '',
        amountKsh: null,
        planName,
        paymentPurpose,
        state: 'failed',
        message: detail,
      });
    } finally {
      setBusyAccountId('');
    }
  };

  const extendManualAccess = async (account: PppoeAccount) => {
    const term = manualExtensionTerms[account.id] ?? '30_days';
    setBusyAccountId(account.id);
    setIsError(false);
    setMessage('');
    try {
      await onExtendManualAccount(account.id, term);
      setMessage(`Manual access for "${account.username}" was granted without M-Pesa and queued for router sync.`);
    } catch (reason) {
      setIsError(true);
      setMessage(reason instanceof Error ? reason.message : 'Manual PPPoE access could not be extended.');
    } finally {
      setBusyAccountId('');
    }
  };

  const removeAccount = async (account: PppoeAccount) => {
    if (!account.deletionRequestedAt && !window.confirm(
      `Remove ${account.username} from PPPoE access? Confirm the K NET PPPoE removal worker and its scheduler are installed on the router. It will disconnect the account and remove its saved secret; billing history will be retained.`,
    )) return;
    setBusyAccountId(account.id);
    setIsError(false);
    setMessage('');
    try {
      await onRemoveAccount(account.id);
      setMessage(`Removal for "${account.username}" is queued. The account will disappear after the router confirms the secret was removed.`);
    } catch (reason) {
      setIsError(true);
      setMessage(reason instanceof Error ? reason.message : 'PPPoE account removal could not be queued.');
    } finally {
      setBusyAccountId('');
    }
  };

  const retryRenewalPromptCheck = () => {
    setRenewalPrompt((current) => current?.state === 'pending'
      ? { ...current, state: 'processing', message: 'Checking payment status…' }
      : current);
  };

  const copyCredentials = async () => {
    if (!issuedCredential) return;
    try {
      await navigator.clipboard.writeText(`Username: ${issuedCredential.username}\nPassword: ${issuedCredential.password}`);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      setIsError(true);
      setMessage('Clipboard unavailable. Select and copy the displayed credentials.');
    }
  };

  return (
    <section className="pppoe-admin-view">
      {!canManage && <p className="pppoe-admin-message is-error" role="alert">PPPoE management requires a connected production or staging Supabase project and admin access.</p>}
      {message && <p className={`pppoe-admin-message${isError ? ' is-error' : ''}`} role={isError ? 'alert' : 'status'}>{message}</p>}

      {issuedCredential && (
        <section className="dashboard-panel pppoe-issued-credentials" aria-label="New PPPoE credentials">
          <div>
            <strong>{canShareIssuedCredential ? 'Account is Ready; credentials can be shared' : 'Hold these credentials until the account is Ready'}</strong>
            <span>Username: <b>{issuedCredential.username}</b></span>
            <span>Password: <b>{issuedCredential.password}</b></span>
            <small>{canShareIssuedCredential
              ? 'They enter these in the PPPoE settings on their own router. This password is not shown again.'
              : 'Share only after any required Monthly payment is confirmed, the account is enabled, and its status shows Ready. This password is not shown again.'}</small>
          </div>
          <button type="button" className="quick-action-button" onClick={() => { void copyCredentials(); }}>
            <Copy size={14} /> {copied ? 'Copied' : 'Copy credentials'}
          </button>
        </section>
      )}

      <div className="pppoe-forms-grid">
        <form className="dashboard-panel pppoe-form" onSubmit={submitProfile}>
          <div className="panel-heading">
            <div><h2>Create a PPPoE profile</h2><p>Create a MikroTik speed profile for assigning to accounts.</p></div>
            <Network size={18} />
          </div>
          <label htmlFor="pppoe-profile-name">Profile name</label>
          <input id="pppoe-profile-name" value={profileName} onChange={(event) => setProfileName(event.target.value)} maxLength={40} required disabled={!canManage || saving} />
          <div className="pppoe-speed-fields">
            <label>Upload (Mbps)<input type="number" min="1" max="1000" step="1" value={uploadMbps} onChange={(event) => setUploadMbps(Number(event.target.value))} required disabled={!canManage || saving} /></label>
            <label>Download (Mbps)<input type="number" min="1" max="1000" step="1" value={downloadMbps} onChange={(event) => setDownloadMbps(Number(event.target.value))} required disabled={!canManage || saving} /></label>
          </div>
          <label htmlFor="pppoe-package-term">Package term</label>
          <select id="pppoe-package-term" value={packageType} onChange={(event) => {
            const value = event.currentTarget.value;
            if (value === 'monthly' || value === 'unlimited') setPackageType(value);
          }} disabled={!canManage || saving}>
            <option value="monthly">Monthly · 30 days</option>
            <option value="unlimited">Unlimited · no expiry</option>
          </select>
          {packageType === 'monthly' && (
            <>
              <label htmlFor="pppoe-monthly-price">Monthly price (KSh)</label>
              <input
                id="pppoe-monthly-price"
                type="number"
                min="1"
                max="250000"
                step="1"
                value={monthlyPriceKsh || ''}
                onChange={(event) => setMonthlyPriceKsh(Number(event.target.value))}
                required
                disabled={!canManage || saving}
              />
            </>
          )}
          <small>MikroTik profile rate limit uses upload/download order.</small>
          <button className="quick-action-button" type="submit" disabled={!canManage || saving}>
            <Plus size={14} /> {saving ? 'Saving…' : 'Create profile'}
          </button>
        </form>

        <form className="dashboard-panel pppoe-form" onSubmit={submitAccount}>
          <div className="panel-heading">
            <div><h2>Create PPPoE account manually</h2><p>Issue credentials and assign the speed/validity limits from a profile.</p></div>
            <ShieldCheck size={18} />
          </div>
          <label htmlFor="pppoe-customer-name">Customer name</label>
          <input id="pppoe-customer-name" value={customerName} onChange={(event) => setCustomerName(event.target.value)} maxLength={80} required disabled={!canManage || saving} />
          <label htmlFor="pppoe-username">PPPoE username</label>
          <input id="pppoe-username" value={username} onChange={(event) => setUsername(event.target.value)} autoComplete="off" minLength={3} maxLength={32} pattern="[A-Za-z0-9][A-Za-z0-9._-]{2,31}" required disabled={!canManage || saving} />
          <label htmlFor="pppoe-account-phone">{manualAccess && accountProfile?.packageType === 'monthly' ? 'M-Pesa phone (optional for manual access)' : 'Registered M-Pesa phone'}</label>
          <input id="pppoe-account-phone" type="tel" inputMode="tel" autoComplete="tel" placeholder="07XX XXX XXX" value={phoneNumber} onChange={(event) => setPhoneNumber(event.target.value)} required={!manualAccess || accountProfile?.packageType !== 'monthly'} disabled={!canManage || saving} />
          <label htmlFor="pppoe-password">PPPoE password</label>
          <input id="pppoe-password" type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="new-password" minLength={8} maxLength={64} pattern={'[A-Za-z0-9!#$%&*+,.?@^_-]{8,64}'} required disabled={!canManage || saving} />
          <label htmlFor="pppoe-profile-select">Assigned profile</label>
          <select id="pppoe-profile-select" value={profileId} onChange={(event) => setProfileId(event.target.value)} required disabled={!canManage || saving || profiles.every((profile) => profile.syncStatus !== 'synced')}>
            <option value="">Select a synced profile</option>
            {profiles.filter((profile) => profile.syncStatus === 'synced').map((profile) => (
              <option key={profile.id} value={profile.id}>
                {profile.name} · {profile.uploadMbps}/{profile.downloadMbps} Mbps · {packageTermLabel(profile.packageType)}
                {profile.packageType === 'monthly'
                  ? profile.monthlyPriceKsh === null ? ' · price not set' : ` · KSh ${profile.monthlyPriceKsh.toLocaleString('en-KE')}`
                  : ''}
              </option>
            ))}
          </select>
          {accountProfile?.packageType === 'monthly' && (
            <>
              <label htmlFor="pppoe-account-payment-mode">Monthly account access</label>
              <select id="pppoe-account-payment-mode" value={manualAccess ? 'manual' : 'mpesa'} onChange={(event) => setManualAccess(event.target.value === 'manual')} disabled={!canManage || saving}>
                <option value="mpesa">Require M-Pesa payment before access</option>
                <option value="manual">Manual access — no M-Pesa required</option>
              </select>
              {manualAccess ? (
                <>
                  <label htmlFor="pppoe-account-manual-term">Manual access term</label>
                  <select id="pppoe-account-manual-term" value={manualTerm} onChange={(event) => {
                    if (event.currentTarget.value === '30_days' || event.currentTarget.value === 'no_expiry') {
                      setManualTerm(event.currentTarget.value);
                    }
                  }} disabled={!canManage || saving}>
                    <option value="30_days">30 days from creation</option>
                    <option value="no_expiry">No expiry</option>
                  </select>
                  <small>Manual access does not send an M-Pesa prompt. Expired manual accounts can be granted another term without payment.</small>
                </>
              ) : (
                <small>The customer must approve the initial M-Pesa prompt after the disabled account syncs to the router.</small>
              )}
            </>
          )}
          <small>The assigned profile enforces upload/download speed limits and its Monthly or Unlimited validity. Wait for router status Ready before sharing credentials.</small>
          <small>Share credentials with the customer only after the account status becomes Ready.</small>
          <button className="quick-action-button" type="submit" disabled={!canManage || saving || !profileId}>
            <Plus size={14} /> {saving ? 'Saving…' : 'Create PPPoE account'}
          </button>
        </form>
      </div>

      <section className="dashboard-panel pppoe-profiles-panel">
        <div className="panel-heading">
          <div><h2>PPPoE profiles</h2><p>{profiles.length} profile{profiles.length === 1 ? '' : 's'} configured</p></div>
          <button type="button" className="panel-link" onClick={() => { void onLoad().catch((error) => {
            setIsError(true);
            setMessage(error instanceof Error ? error.message : 'PPPoE records could not be refreshed.');
          }); }}><RefreshCw size={13} /> Refresh</button>
        </div>
        <div className="pppoe-profile-list">
          {profiles.map((profile) => (
            <article className="pppoe-profile-row" key={profile.id}>
              <div><strong>{profile.name}</strong><small>{profile.uploadMbps} Mbps upload · {profile.downloadMbps} Mbps download · {packageTermLabel(profile.packageType)}{profile.packageType === 'monthly' ? profile.monthlyPriceKsh === null ? ' · Price not set' : ` · KSh ${profile.monthlyPriceKsh.toLocaleString('en-KE')}` : ''}</small></div>
              <div className="pppoe-price-editor">
                <label htmlFor={`pppoe-upload-${profile.id}`}>
                  Upload speed (Mbps)
                  <input
                    id={`pppoe-upload-${profile.id}`}
                    type="number"
                    min="1"
                    max="1000"
                    step="1"
                    value={profileDrafts[profile.id]?.uploadMbps ?? String(profile.uploadMbps)}
                    onChange={(event) => setProfileDrafts((current) => ({
                      ...current,
                      [profile.id]: {
                        uploadMbps: event.target.value,
                        downloadMbps: current[profile.id]?.downloadMbps ?? String(profile.downloadMbps),
                        monthlyPriceKsh: current[profile.id]?.monthlyPriceKsh ?? String(profile.monthlyPriceKsh ?? ''),
                      },
                    }))}
                    aria-label={`Upload speed for ${profile.name}`}
                    disabled={!canManage || busyAccountId === profile.id || !['synced', 'provisioning_failed'].includes(profile.syncStatus)}
                  />
                </label>
                <label htmlFor={`pppoe-download-${profile.id}`}>
                  Download speed (Mbps)
                  <input
                    id={`pppoe-download-${profile.id}`}
                    type="number"
                    min="1"
                    max="1000"
                    step="1"
                    value={profileDrafts[profile.id]?.downloadMbps ?? String(profile.downloadMbps)}
                    onChange={(event) => setProfileDrafts((current) => ({
                      ...current,
                      [profile.id]: {
                        uploadMbps: current[profile.id]?.uploadMbps ?? String(profile.uploadMbps),
                        downloadMbps: event.target.value,
                        monthlyPriceKsh: current[profile.id]?.monthlyPriceKsh ?? String(profile.monthlyPriceKsh ?? ''),
                      },
                    }))}
                    aria-label={`Download speed for ${profile.name}`}
                    disabled={!canManage || busyAccountId === profile.id || !['synced', 'provisioning_failed'].includes(profile.syncStatus)}
                  />
                </label>
                {profile.packageType === 'monthly' && (
                  <label htmlFor={`pppoe-price-${profile.id}`}>
                    Monthly price (KSh)
                    <input
                      id={`pppoe-price-${profile.id}`}
                      type="number"
                      min="1"
                      max="250000"
                      step="1"
                      value={profileDrafts[profile.id]?.monthlyPriceKsh ?? String(profile.monthlyPriceKsh ?? '')}
                      onChange={(event) => setProfileDrafts((current) => ({
                        ...current,
                        [profile.id]: {
                          uploadMbps: current[profile.id]?.uploadMbps ?? String(profile.uploadMbps),
                          downloadMbps: current[profile.id]?.downloadMbps ?? String(profile.downloadMbps),
                          monthlyPriceKsh: event.target.value,
                        },
                      }))}
                      aria-label={`Monthly price for ${profile.name}`}
                      disabled={!canManage || busyAccountId === profile.id || !['synced', 'provisioning_failed'].includes(profile.syncStatus)}
                    />
                  </label>
                )}
                <button type="button" disabled={!canManage || busyAccountId === profile.id || !['synced', 'provisioning_failed'].includes(profile.syncStatus)} onClick={() => { void saveProfile(profile); }}>
                  {busyAccountId === profile.id ? 'Saving…' : 'Save profile'}
                </button>
              </div>
              <span className={`pppoe-status ${statusClass(profile.syncStatus)}`}>{statusLabel(profile.syncStatus)}</span>
              {profile.lastError && <small className="pppoe-row-error">{syncErrorMessage(profile.lastError)}</small>}
              {isSyncDelayed(profile.syncStatus, profile.createdAt, currentTime) && (
                <small className="pppoe-row-error">No router confirmation after 2 minutes. Check the sync scheduler and WinBox logs for K NET PPPoE messages.</small>
              )}
            </article>
          ))}
          {!profiles.length && <p className="empty-table">Create a profile to begin configuring PPPoE access.</p>}
        </div>
      </section>

      <section className="dashboard-panel pppoe-accounts-panel">
        <div className="panel-heading">
          <div><h2>PPPoE customer accounts</h2><p>{accounts.length} account{accounts.length === 1 ? '' : 's'}</p></div>
        </div>
        <div className="pppoe-account-list">
          {accounts.map((account) => {
            const expired = isExpired(account, currentTime);
            const awaitingPayment = isAwaitingInitialPayment(account);
            const canPromptPayment = !account.deletionRequestedAt
              && !account.manualAccess
              && (account.syncStatus === 'synced'
                || (!awaitingPayment && account.syncStatus === 'provisioning_failed'));
            return (
              <article className="pppoe-account-row" key={account.id}>
                <div className="pppoe-account-summary">
                  <strong>{account.customerName}</strong>
                  <span>Username: <b>{account.username}</b></span>
                  <small>Profile: {account.profileName} · {packageTermLabel(account.packageType)}</small>
                  <small>M-Pesa phone: {account.phoneNumber ?? 'Not set'}</small>
                  <small>{account.manualAccess
                    ? account.expiresAt
                      ? `Manual access · expires ${new Date(account.expiresAt).toLocaleDateString('en-KE')}`
                      : 'Manual access · no expiry'
                    : awaitingPayment
                    ? 'Initial payment required before access is enabled'
                    : account.expiresAt
                      ? `Expires ${new Date(account.expiresAt).toLocaleDateString('en-KE')}`
                      : account.packageType === 'unlimited' ? 'No expiry' : 'Expiry not set'}</small>
                </div>
                <span className={`pppoe-status ${account.deletionRequestedAt
                  ? account.syncStatus === 'provisioning_failed' ? 'is-error' : 'is-pending'
                  : statusClass(account.syncStatus, account.enabled, expired, awaitingPayment)}`}>
                  {account.deletionRequestedAt
                    ? account.syncStatus === 'provisioning_failed' ? 'Removal sync failed' : 'Removing from router'
                    : statusLabel(account.syncStatus, account.enabled, expired, awaitingPayment)}
                </span>
                {account.deletionRequestedAt && <small className="pppoe-row-error">Access removal is in progress. Router confirmation is required before this account is hidden; billing history is retained.</small>}
                {account.lastError && <small className="pppoe-row-error">{syncErrorMessage(account.lastError)}</small>}
                {isSyncDelayed(account.syncStatus, account.deletionRequestedAt ?? account.createdAt, currentTime) && (
                  <small className="pppoe-row-error">
                    {account.deletionRequestedAt
                      ? 'No router removal confirmation after 2 minutes. Check the PPPoE removal worker and WinBox logs for K NET PPPoE removal messages.'
                      : 'No router confirmation after 2 minutes. Check the sync scheduler and WinBox logs for K NET PPPoE messages.'}
                  </small>
                )}
                {renewalPrompt?.accountId === account.id && (
                  <div className="pppoe-renewal-status" role="status" aria-live="polite">
                    <strong>{renewalPrompt.state === 'completed'
                      ? renewalPrompt.paymentPurpose === 'initial' ? 'Initial payment confirmed' : 'Renewal payment confirmed'
                      : renewalPrompt.state === 'failed'
                        ? 'M-Pesa prompt failed'
                        : renewalPrompt.state === 'starting'
                          ? 'Sending M-Pesa prompt'
                          : 'Waiting for M-Pesa approval'}</strong>
                    {renewalPrompt.amountKsh !== null && <p>{renewalPrompt.planName} · KSh {renewalPrompt.amountKsh.toLocaleString('en-KE')}</p>}
                    <p>{renewalPrompt.message}</p>
                    {renewalPrompt.receiptCode && <small>Payment reference: <b>{renewalPrompt.receiptCode}</b></small>}
                    {renewalPrompt.state === 'pending' && (
                      <button type="button" onClick={retryRenewalPromptCheck}>Check payment status</button>
                    )}
                  </div>
                )}
                <div className="pppoe-account-actions">
                  {editingId === account.id ? (
                    <>
                      <select aria-label={`Profile for ${account.username}`} value={editingProfileId} onChange={(event) => setEditingProfileId(event.target.value)} disabled={busyAccountId === account.id}>
                        {profiles.filter((profile) => profile.syncStatus === 'synced').map((profile) => <option key={profile.id} value={profile.id}>{profile.name}</option>)}
                      </select>
                      <input aria-label={`Username for ${account.username}`} value={editingUsername} onChange={(event) => setEditingUsername(event.target.value)} autoComplete="off" minLength={3} maxLength={32} pattern="[A-Za-z0-9][A-Za-z0-9._-]{2,31}" required disabled={busyAccountId === account.id} />
                      <input aria-label={`M-Pesa phone for ${account.username}`} type="tel" inputMode="tel" autoComplete="tel" value={editingPhoneNumber} onChange={(event) => setEditingPhoneNumber(event.target.value)} placeholder="M-Pesa phone" required={!account.manualAccess} disabled={busyAccountId === account.id} />
                      <input aria-label={`New password for ${account.username}`} type="password" autoComplete="new-password" minLength={8} maxLength={64} placeholder="New password (optional)" value={newPassword} onChange={(event) => setNewPassword(event.target.value)} disabled={busyAccountId === account.id} />
                      <button type="button" disabled={busyAccountId === account.id || !editingProfileId || !editingUsername.trim()} onClick={() => { void saveAccount(account); }}>{busyAccountId === account.id ? 'Saving…' : 'Save update'}</button>
                      <button type="button" onClick={() => { setEditingId(''); setNewPassword(''); }}>Cancel</button>
                    </>
                  ) : account.deletionRequestedAt ? (
                    <>
                      <small>Router removal is pending.</small>
                      {account.syncStatus === 'provisioning_failed' && (
                        <button type="button" disabled={!canManage || busyAccountId === account.id} onClick={() => { void removeAccount(account); }}>
                          {busyAccountId === account.id ? 'Queueing…' : 'Retry removal'}
                        </button>
                      )}
                    </>
                  ) : (
                    <>
                      <button type="button" disabled={!canManage || !['synced', 'provisioning_failed'].includes(account.syncStatus) || busyAccountId === account.id} onClick={() => {
                        setEditingId(account.id);
                        setEditingUsername(account.username);
                        setEditingPhoneNumber(account.phoneNumber ?? '');
                        setEditingProfileId(account.profileId);
                        setNewPassword('');
                      }}>Edit profile / password</button>
                      {account.packageType === 'monthly' && !account.manualAccess && (
                        <button
                          type="button"
                          disabled={!canManage || !account.phoneNumber || !canPromptPayment || busyAccountId === account.id || renewalPromptInFlight}
                          onClick={() => { void sendPaymentPrompt(account); }}
                        >
                          {busyAccountId === account.id
                            ? 'Sending…'
                            : awaitingPayment
                              ? 'Request initial M-Pesa payment'
                              : expired ? 'Request renewal payment' : 'Send M-Pesa prompt'}
                        </button>
                      )}
                      {expired && account.manualAccess ? (
                        <>
                          <label htmlFor={`manual-term-${account.id}`}>Grant term</label>
                          <select
                            id={`manual-term-${account.id}`}
                            value={manualExtensionTerms[account.id] ?? '30_days'}
                            onChange={(event) => {
                              const value = event.currentTarget.value;
                              if (value === '30_days' || value === 'no_expiry') {
                                setManualExtensionTerms((current) => ({ ...current, [account.id]: value }));
                              }
                            }}
                            disabled={!canManage || busyAccountId === account.id}
                          >
                            <option value="30_days">30 days from today</option>
                            <option value="no_expiry">No expiry</option>
                          </select>
                          <button
                            type="button"
                            disabled={!canManage || !['synced', 'provisioning_failed'].includes(account.syncStatus) || busyAccountId === account.id}
                            onClick={() => { void extendManualAccess(account); }}
                          >
                            {busyAccountId === account.id ? 'Granting…' : 'Grant manual access'}
                          </button>
                          <small>Expired manual access can be restored without M-Pesa.</small>
                        </>
                      ) : awaitingPayment || expired ? (
                        <small className="pppoe-row-error">A confirmed M-Pesa payment is required before this Monthly account can be enabled.</small>
                      ) : (
                        <button type="button" disabled={!canManage || !['synced', 'provisioning_failed'].includes(account.syncStatus) || busyAccountId === account.id} onClick={() => { void toggleAccount(account); }}>
                          {busyAccountId === account.id ? 'Updating…' : account.enabled ? 'Suspend' : 'Enable'}
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={!canManage || !['synced', 'provisioning_failed'].includes(account.syncStatus) || busyAccountId === account.id}
                        onClick={() => { void removeAccount(account); }}
                      >
                        <Trash2 size={13} /> Remove account
                      </button>
                    </>
                  )}
                </div>
              </article>
            );
          })}
          {!accounts.length && <p className="empty-table">No PPPoE customer accounts yet.</p>}
        </div>
      </section>
    </section>
  );
}
