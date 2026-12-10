import { useEffect, useRef, useState, type FormEvent } from 'react';
import { CheckCircle2, Gift, Wifi } from 'lucide-react';
import md5 from 'blueimp-md5';
import { KshCurrency } from './KshCurrency';
import type {
  CustomerReceipt,
  WifiTierPlan,
} from '../types/aura';
import type { MpesaPaymentStart, MpesaPaymentStatus } from '../lib/mpesaPayments';

function getHotspotLoginUrl() {
  let allowedOrigin: string;
  try {
    allowedOrigin = new URL(import.meta.env.VITE_HOTSPOT_LOGIN_ORIGIN?.trim() || 'http://login.knet.test').origin;
  } catch {
    allowedOrigin = 'http://login.knet.test';
  }

  const suppliedLoginUrl = new URLSearchParams(window.location.search).get('link-login-only');
  if (suppliedLoginUrl) {
    try {
      const candidate = new URL(suppliedLoginUrl);
      if (candidate.origin === allowedOrigin && ['http:', 'https:'].includes(candidate.protocol)) return candidate;
    } catch {
      // Use the configured router address when the captive portal parameter is malformed.
    }
  }

  return new URL('/login', allowedOrigin);
}

function getHotspotLoginHandoff() {
  const params = new URLSearchParams(window.location.search);
  const loginUrl = getHotspotLoginUrl();
  const chapId = params.get('chap-id');
  const chapChallenge = params.get('chap-challenge');
  if (!params.get('link-login-only') || !chapId || !chapChallenge) return null;
  return { loginUrl, chapId, chapChallenge };
}

interface CustomerBillingViewProps {
  plans: WifiTierPlan[];
  receipt: CustomerReceipt | null;
  onStartPayment: (phone: string, planId: string) => Promise<MpesaPaymentStart>;
  onGetPaymentStatus: (receiptCode: string) => Promise<MpesaPaymentStatus>;
  onRedeemVoucher: (code: string) => Promise<CustomerReceipt | null>;
  onReconnectAccount: (account: string) => CustomerReceipt | null;
  onReconnectCode: (code: string) => CustomerReceipt | null;
  paymentStatusLookupEnabled: boolean;
  customerUsername: string | null;
  onCustomerSignIn: (username: string, password: string) => Promise<string | null>;
  onCustomerSignOut: () => Promise<void>;
  onClearReceipt: () => void;
}

export function CustomerBillingView({
  plans,
  receipt,
  onStartPayment,
  onGetPaymentStatus,
  onRedeemVoucher,
  onReconnectAccount,
  onReconnectCode,
  paymentStatusLookupEnabled,
  customerUsername,
  onCustomerSignIn,
  onCustomerSignOut,
  onClearReceipt,
}: CustomerBillingViewProps) {
  const [selectedPlanId, setSelectedPlanId] = useState('');
  const [phone, setPhone] = useState('');
  const [voucherCode, setVoucherCode] = useState('');
  const [showVoucher, setShowVoucher] = useState(false);
  const [account, setAccount] = useState('');
  const [paymentCode, setPaymentCode] = useState('');
  const [message, setMessage] = useState('');
  const [reconnectMessage, setReconnectMessage] = useState('');
  const [codeMessage, setCodeMessage] = useState('');
  const [customerLoginName, setCustomerLoginName] = useState('');
  const [customerLoginPassword, setCustomerLoginPassword] = useState('');
  const [customerLoginMessage, setCustomerLoginMessage] = useState('');
  const [phoneEntryOpen, setPhoneEntryOpen] = useState(false);
  const [paymentPromptOpen, setPaymentPromptOpen] = useState(false);
  const [paymentState, setPaymentState] = useState<'idle' | 'starting' | 'processing' | 'completed' | 'failed'>('idle');
  const [paymentReference, setPaymentReference] = useState('');
  const [paymentReceipt, setPaymentReceipt] = useState('');
  const [hotspotAccess, setHotspotAccess] = useState<MpesaPaymentStatus['hotspotAccess']>(null);
  const phoneInputRef = useRef<HTMLInputElement>(null);
  const routerLoginSubmitted = useRef<string | null>(null);

  const isConnectedPage = window.location.pathname.replace(/\/+$/, '') === '/connected';
  const selectedPlan = plans.find((plan) => plan.id === selectedPlanId);

  const submitPayment = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selectedPlan) {
      setMessage('Select a package first.');
      return;
    }

    let digits = phone.replace(/\D/g, '');
    if (digits.startsWith('254')) digits = digits.slice(3);
    if (digits.startsWith('0')) digits = digits.slice(1);
    if (!/^[17]\d{8}$/.test(digits)) {
      setMessage('Enter a valid M-Pesa number.');
      return;
    }

    setMessage('');
    setPhoneEntryOpen(false);
    setPaymentPromptOpen(true);
    setPaymentState('starting');
    setPaymentReference('');
    setPaymentReceipt('');
    setHotspotAccess(null);
    try {
      const result = await onStartPayment(phone, selectedPlan.id);
      setPaymentReference(result.receiptCode);
      setPaymentState('processing');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'M-Pesa request could not be started.');
      setPaymentState('failed');
    }
  };

  useEffect(() => {
    if (!paymentPromptOpen || paymentState !== 'processing' || !paymentReference) return;
    let active = true;
    let attempts = 0;
    const poll = async () => {
      attempts += 1;
      try {
        const result = await onGetPaymentStatus(paymentReference);
        if (!active) return;
        if (result.status === 'completed') {
          setPaymentReceipt(result.mpesaReceipt ?? '');
          setHotspotAccess(result.hotspotAccess);
          setPaymentState('completed');
        } else if (result.status === 'failed') {
          setPaymentState('failed');
          setMessage('The M-Pesa request was not completed. You can try again.');
        } else if (attempts >= 40) {
          setMessage('Still waiting for M-Pesa confirmation. Check your phone before starting another request.');
          setPaymentState('idle');
        }
      } catch {
        if (active && attempts >= 40) {
          setMessage('Payment status is delayed. Check your phone and enter the M-Pesa code below after paying.');
          setPaymentState('idle');
        }
      }
    };
    void poll();
    const timer = window.setInterval(() => { void poll(); }, 3000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [onGetPaymentStatus, paymentPromptOpen, paymentReference, paymentState]);

  useEffect(() => {
    if (!paymentPromptOpen || paymentState !== 'completed' || hotspotAccess?.status !== 'pending' || !paymentReference) return;
    let active = true;
    let attempts = 0;
    let timer = 0;
    const pollForHotspotAccess = async () => {
      attempts += 1;
      try {
        const result = await onGetPaymentStatus(paymentReference);
        if (!active) return;
        if (result.status === 'completed' && result.hotspotAccess) setHotspotAccess(result.hotspotAccess);
      } catch {
        // Retry on the next interval; payment is already confirmed.
      }
      if (attempts >= 60) {
        window.clearInterval(timer);
        setMessage('Payment is confirmed, but router access is still being prepared. Do not pay again; contact the administrator with your reference.');
      }
    };
    void pollForHotspotAccess();
    timer = window.setInterval(() => { void pollForHotspotAccess(); }, 5000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [hotspotAccess?.status, onGetPaymentStatus, paymentPromptOpen, paymentReference, paymentState]);

  const selectPlan = (planId: string) => {
    setSelectedPlanId(planId);
    setMessage('');
    onClearReceipt();
    setPhoneEntryOpen(true);
    window.setTimeout(() => {
      phoneInputRef.current?.focus({ preventScroll: true });
    }, 0);
  };

  const submitVoucher = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    let result: CustomerReceipt | null;
    try {
      result = await onRedeemVoucher(voucherCode.trim().toUpperCase());
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Voucher could not be redeemed.');
      return;
    }
    if (!result) {
      setMessage('Voucher is invalid, expired, or fully redeemed.');
      return;
    }
    setMessage('');
    setShowVoucher(false);
  };

  const submitAccount = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const result = onReconnectAccount(account.trim());
    if (!result) {
      setReconnectMessage('Account not found. Check the number and try again.');
      return;
    }
    setReconnectMessage('');
  };

  const submitPaymentCode = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const reference = paymentCode.trim().toUpperCase();
    setCodeMessage('');

    if (!paymentStatusLookupEnabled) {
      const result = onReconnectCode(reference);
      if (!result) setCodeMessage('Payment reference not found or not settled.');
      return;
    }

    try {
      const result = await onGetPaymentStatus(reference);
      if (result.status === 'processing') {
        setCodeMessage('Payment is still processing. Do not pay again; try this reference again shortly.');
        return;
      }
      if (result.status === 'failed') {
        setCodeMessage('This payment was not completed. Check the reference and payment status.');
        return;
      }
      if (!result.hotspotAccess) {
        setCodeMessage('Payment is confirmed, but HotSpot access is not available yet. Do not pay again; contact the administrator with your reference.');
        return;
      }

      const plan = plans.find((item) => item.name === result.planName);
      if (!plan) {
        setCodeMessage('Payment is confirmed, but the package details could not be loaded. Contact the administrator with your reference.');
        return;
      }

      setSelectedPlanId(plan.id);
      setPaymentReference(result.receiptCode);
      setPaymentReceipt(result.mpesaReceipt ?? '');
      setHotspotAccess(result.hotspotAccess);
      setPaymentState('completed');
      setPhoneEntryOpen(false);
      setPaymentPromptOpen(true);
      setMessage('');
      routerLoginSubmitted.current = null;
    } catch (error) {
      setCodeMessage(error instanceof Error ? error.message : 'Could not retrieve this payment. Try again.');
    }
  };

  const submitCustomerLogin = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setCustomerLoginMessage(await onCustomerSignIn(customerLoginName, customerLoginPassword) ?? '');
  };

  const continueToHotspotLogin = () => {
    if (!hotspotAccess?.username) return;
    const loginUrl = getHotspotLoginUrl();
    loginUrl.searchParams.set('dst', new URL('/connected', window.location.origin).toString());
    loginUrl.searchParams.set('username', hotspotAccess.username);
    window.location.assign(loginUrl.toString());
  };

  useEffect(() => {
    if (!paymentPromptOpen || paymentState !== 'completed' || hotspotAccess?.status !== 'active' || !hotspotAccess.username || !hotspotAccess.password) return;
    const handoff = getHotspotLoginHandoff();
    if (!handoff) return;
    const attemptKey = `${paymentReference}:${hotspotAccess.username}`;
    if (routerLoginSubmitted.current === attemptKey) return;
    routerLoginSubmitted.current = attemptKey;

    const form = document.createElement('form');
    form.method = 'post';
    form.action = handoff.loginUrl.toString();
    form.style.display = 'none';
    const fields: Record<string, string> = {
      username: hotspotAccess.username,
      password: md5(`${handoff.chapId}${hotspotAccess.password}${handoff.chapChallenge}`),
      dst: new URL('/connected', window.location.origin).toString(),
    };
    Object.entries(fields).forEach(([name, value]) => {
      const input = document.createElement('input');
      input.type = 'hidden';
      input.name = name;
      input.value = value;
      form.append(input);
    });
    document.body.append(form);
    form.submit();
  }, [hotspotAccess, paymentPromptOpen, paymentReference, paymentState]);

  if (isConnectedPage) {
    return (
      <div className="customer-page">
        <main className="connected-page">
          <section className="connected-card" role="status" aria-live="polite">
            <span className="connected-icon"><CheckCircle2 size={34} aria-hidden="true" /></span>
            <span className="checkout-step-label">K NET HOTSPOT</span>
            <h1>You’re connected</h1>
            <p>The MikroTik accepted your HotSpot login. Your internet package is active on this device.</p>
            <a className="mpesa-confirm-button connected-return" href="/customer">Continue browsing</a>
          </section>
        </main>
      </div>
    );
  }

  if (selectedPlan && (phoneEntryOpen || paymentPromptOpen)) {
    return (
      <div className="customer-page">
        <header className="hotspot-header">
          <a href="/customer" className="hotspot-brand" aria-label="K NET hotspot">
            <Wifi size={16} /> K NET
          </a>
          <span className="checkout-step-count">{phoneEntryOpen ? 'Step 2 of 3' : 'Step 3 of 3'}</span>
        </header>
        <main className="checkout-page">
          <button
            type="button"
            className="checkout-back-button"
            onClick={() => {
              if (paymentPromptOpen) {
                if (paymentState === 'starting' || paymentState === 'processing') return;
                setPaymentPromptOpen(false);
                setPhoneEntryOpen(true);
              } else {
                setPhoneEntryOpen(false);
                setSelectedPlanId('');
              }
            }}
          >
            ← {phoneEntryOpen ? 'Back to packages' : 'Edit phone number'}
          </button>
          {phoneEntryOpen ? (
            <form className="checkout-card" onSubmit={submitPayment}>
              <span className="checkout-step-label">SECURE CHECKOUT</span>
              <h1>Enter your phone number</h1>
              <p>We will send the M-Pesa payment request to this number.</p>
              <div className="checkout-plan-summary">
                <span>{selectedPlan.durationLabel} package</span>
                <strong>KSh {selectedPlan.priceKsh.toLocaleString('en-KE')}</strong>
              </div>
              <label htmlFor="hotspot-phone">Safaricom M-Pesa Number</label>
              <input
                ref={phoneInputRef}
                id="hotspot-phone"
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                placeholder="07XX XXX XXX"
                value={phone}
                onChange={(event) => setPhone(event.target.value)}
                required
                autoFocus
              />
              {message && <p className="hotspot-error" role="alert">{message}</p>}
              <button type="submit" className="mpesa-confirm-button">Send M-Pesa request</button>
              <small>Approve the request on your phone. Never share your M-Pesa PIN.</small>
            </form>
          ) : (
            <section className="checkout-card mpesa-checkout-prompt" role="dialog" aria-modal="true" aria-labelledby="mpesa-prompt-title">
              <span className="mpesa-prompt-mark" aria-hidden="true">M</span>
              <span className="checkout-step-label">PAYMENT REQUEST</span>
              <h1 id="mpesa-prompt-title">{paymentState === 'completed' ? 'Payment confirmed' : paymentState === 'failed' ? 'Payment not completed' : paymentState === 'starting' ? 'Sending request…' : 'Check your phone'}</h1>
              <p>{paymentState === 'completed'
                ? <>M-Pesa confirmed your payment to <strong>{phone}</strong>.</>
                : paymentState === 'failed'
                  ? <>The request to <strong>{phone}</strong> was not completed.</>
                  : <>Approve the M-Pesa prompt on <strong>{phone}</strong> using your PIN. We are waiting for confirmation.</>}
              </p>
              <div className="checkout-plan-summary">
                <span>{selectedPlan.durationLabel} package</span>
                <strong>KSh {selectedPlan.priceKsh.toLocaleString('en-KE')}</strong>
              </div>
              {paymentReference && <p className="mpesa-service-note">Reference: <strong>{paymentReference}</strong>{paymentReceipt ? ` · M-Pesa code: ${paymentReceipt}` : ''}</p>}
              {message && <p className="hotspot-error" role="status">{message}</p>}
              {paymentState === 'completed' && hotspotAccess?.status === 'pending' && <p className="mpesa-service-note">Payment is confirmed. The router is preparing your HotSpot login; keep this page open for a moment.</p>}
              {paymentState === 'completed' && hotspotAccess?.status === 'active' && (
                <div className="mpesa-service-note">
                  {getHotspotLoginHandoff() ? (
                    <p role="status">Payment confirmed. Your package is ready; we’re connecting this device to the K NET Wi‑Fi now.</p>
                  ) : (
                    <>
                      <p>Your package is ready. This page was not opened by the K NET captive portal, so sign in to Wi‑Fi with these details:</p>
                      <p>Username: <strong>{hotspotAccess.username}</strong></p>
                      <p>Password: <strong>{hotspotAccess.password}</strong></p>
                      <button type="button" className="mpesa-confirm-button hotspot-connect-button" onClick={continueToHotspotLogin}>Continue to Wi‑Fi sign in</button>
                    </>
                  )}
                </div>
              )}
              {paymentState === 'completed' && !hotspotAccess && <p className="mpesa-service-note">Payment is confirmed, but HotSpot access has not been issued yet. Do not pay again; contact the administrator with your reference.</p>}
              {paymentState !== 'starting' && paymentState !== 'processing' && (
                <button type="button" className="mpesa-confirm-button" onClick={() => {
                  setPaymentPromptOpen(false);
                  setPhoneEntryOpen(true);
                  setPaymentState('idle');
                  setMessage('');
                }}>{paymentState === 'completed' ? 'Done' : 'Return to phone number'}</button>
              )}
            </section>
          )}
        </main>
      </div>
    );
  }

  return (
    <div className="customer-page">
      <header className="hotspot-header">
        <a href="/customer" className="hotspot-brand" aria-label="K NET hotspot">
          <Wifi size={16} /> K NET
        </a>
      </header>

      <main className="hotspot-main">
        <section className="hotspot-intro">
          <h1>WELCOME TO <span>K NET</span></h1>
          <p>Reliable internet. Connect your way.</p>
          <p>Choose a package and preview your secure checkout.</p>
          <p className="hotspot-safety">Never enter your M-Pesa PIN on this page.</p>
          <div className="customer-care">Customer Care <a href="tel:0720462048">0720462048</a></div>
        </section>

        {customerUsername ? (
          <section className="reconnect-card customer-account-card" aria-live="polite">
            <h2>Welcome, {customerUsername}</h2>
            <p>Your customer account is signed in.</p>
            <button type="button" onClick={() => { void onCustomerSignOut(); }}>Sign out</button>
          </section>
        ) : (
          <form className="reconnect-card customer-account-card" onSubmit={submitCustomerLogin}>
            <h2>Customer Account Sign In</h2>
            <p>For customer accounts created by your network administrator.</p>
            <label htmlFor="customer-username">Username</label>
            <input
              id="customer-username"
              type="text"
              autoComplete="username"
              value={customerLoginName}
              onChange={(event) => setCustomerLoginName(event.target.value)}
              required
            />
            <label htmlFor="customer-password">Password</label>
            <input
              id="customer-password"
              type="password"
              autoComplete="current-password"
              value={customerLoginPassword}
              onChange={(event) => setCustomerLoginPassword(event.target.value)}
              required
            />
            {customerLoginMessage && <p className="hotspot-error" role="alert">{customerLoginMessage}</p>}
            <button type="submit">Sign in</button>
          </form>
        )}

        {receipt && (
          <section className="hotspot-receipt" aria-live="polite">
            <strong>Voucher access activated</strong>
            <span>{receipt.reference} · {receipt.paymentMethod === 'Voucher' ? 'Voucher' : <KshCurrency amount={receipt.amountKsh} />}</span>
            <button type="button" onClick={onClearReceipt}>Dismiss</button>
          </section>
        )}

        <button
          type="button"
          className="voucher-toggle"
          aria-expanded={showVoucher}
          onClick={() => {
            setShowVoucher((current) => !current);
            setMessage('');
            onClearReceipt();
          }}
        >
          <Gift size={14} /> {showVoucher ? 'Cancel voucher redemption' : 'Click here to Redeem Voucher'}
        </button>

        {showVoucher && (
          <form className="voucher-inline" onSubmit={submitVoucher}>
            <label htmlFor="voucher-code">Voucher code</label>
            <div className="voucher-inline-controls">
              <input
                id="voucher-code"
                type="text"
                placeholder="WIFI-XXXX-XXXX"
                autoCapitalize="characters"
                value={voucherCode}
                onChange={(event) => setVoucherCode(event.target.value)}
                required
              />
              <button type="submit">Redeem</button>
            </div>
            {message && <p className="hotspot-error" role="alert">{message}</p>}
            <small>Voucher codes are issued by your network operator.</small>
          </form>
        )}

        <form className="hotspot-purchase" onSubmit={submitPayment}>
          <div className="hotspot-section-heading">
            <Wifi size={25} aria-hidden="true" />
            <span><strong>Choose Your Internet Package</strong><small>{plans.length} flexible packages for everyone.</small></span>
            <b>★ Best Value</b>
          </div>
          <fieldset className="hotspot-plans">
            <legend className="sr-only">Choose your package</legend>
            {plans.map((plan) => (
              <label
                key={plan.id}
                className={selectedPlanId === plan.id ? 'hotspot-plan is-selected' : 'hotspot-plan'}
              >
                <input
                  type="radio"
                  name="plan"
                  value={plan.id}
                  checked={selectedPlanId === plan.id}
                  onChange={() => selectPlan(plan.id)}
                />
                <span className="hotspot-plan-name">{plan.name}</span>
                <strong>Ksh. {plan.priceKsh.toLocaleString('en-KE')}</strong>
                <small>Valid for {plan.durationLabel}</small>
                <small>{plan.downlinkMbps} Mbps · {plan.deviceLimit} device{plan.deviceLimit === 1 ? '' : 's'}</small>
              </label>
            ))}
          </fieldset>

        </form>

        <form className="reconnect-card" onSubmit={submitAccount}>
          <h2>Already Have an Active<br />Package/Account?</h2>
          <label htmlFor="account-number">Registered M-Pesa Number</label>
          <input
            id="account-number"
            type="tel"
            inputMode="tel"
            placeholder="07XX XXX XXX"
            value={account}
            onChange={(event) => setAccount(event.target.value)}
            required
          />
          {reconnectMessage && <p className="hotspot-error" role="alert">{reconnectMessage}</p>}
          <button type="submit">Reconnect</button>
        </form>

        <form className="reconnect-card code-card" onSubmit={submitPaymentCode}>
          <h2>Already paid? Reconnect to Wi-Fi</h2>
          <label htmlFor="payment-code">K NET payment reference</label>
          <input
            id="payment-code"
            type="text"
            placeholder="e.g. H437SPUTSS"
            autoCapitalize="characters"
            value={paymentCode}
            onChange={(event) => setPaymentCode(event.target.value)}
            required
          />
          {codeMessage && <p className="hotspot-error" role="alert">{codeMessage}</p>}
          <button type="submit">Check payment &amp; connect</button>
        </form>

        <footer className="hotspot-footer">© {new Date().getFullYear()} · K NET Hotspot</footer>
      </main>
    </div>
  );
}
