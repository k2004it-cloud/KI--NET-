import { useEffect, useRef, useState, type FormEvent } from 'react';
import { CheckCircle2, Gift, Megaphone, Wifi } from 'lucide-react';
import { KshCurrency } from './KshCurrency';
import { createRouterOsChapResponse, getRouterOsChapBytes } from '../lib/mikrotikChap';
import type {
  CustomerReceipt,
  CustomerAnnouncement,
  WifiTierPlan,
} from '../types/aura';
import type { HotspotClientContext, MpesaPaymentStart, MpesaPaymentStatus } from '../lib/mpesaPayments';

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
  const chapId = getRouterOsChapBytes('chap-id');
  const chapChallenge = getRouterOsChapBytes('chap-challenge');
  if (!params.get('link-login-only') || !chapId || !chapChallenge) return null;
  return { loginUrl, chapId, chapChallenge };
}

function getHotspotClientContext(): HotspotClientContext {
  const params = new URLSearchParams(window.location.search);
  return {
    clientMac: params.get('mac'),
    clientIp: params.get('ip'),
  };
}

function getConnectedDestination(receiptCode: string) {
  const destination = new URL('/connected', window.location.origin);
  destination.searchParams.set('receipt', receiptCode);
  destination.searchParams.set('dst', getPortalDestination());
  return destination.toString();
}

function getPortalDestination() {
  const defaultDestination = new URL('/customer', window.location.origin);
  const suppliedDestination = new URLSearchParams(window.location.search).get('dst');
  if (!suppliedDestination) return defaultDestination.toString();
  try {
    const destination = new URL(suppliedDestination, window.location.origin);
    if (!['http:', 'https:'].includes(destination.protocol)) return defaultDestination.toString();
    if (destination.origin === window.location.origin && destination.pathname.replace(/\/+$/, '') === '/connected') {
      return defaultDestination.toString();
    }
    return destination.toString();
  } catch {
    return defaultDestination.toString();
  }
}

function getManagedConnectedDestination() {
  const destination = new URL('/customer', window.location.origin);
  destination.searchParams.set('managed_wifi', 'connected');
  destination.searchParams.set('dst', getPortalDestination());
  return destination.toString();
}

function isHotspotSessionFresh(access: MpesaPaymentStatus['hotspotAccess']) {
  if (!access?.sessionActive || !access.sessionCheckedAt) return false;
  const ageMs = Date.now() - Date.parse(access.sessionCheckedAt);
  return Number.isFinite(ageMs) && ageMs >= -30_000 && ageMs <= 60_000;
}

function submitHotspotChapForm(
  handoff: { loginUrl: URL; chapId: Uint8Array; chapChallenge: Uint8Array },
  username: string,
  password: string,
  destination: string,
) {
  const form = document.createElement('form');
  form.method = 'post';
  form.action = handoff.loginUrl.toString();
  form.style.display = 'none';
  const fields: Record<string, string> = {
    username,
    password: createRouterOsChapResponse(password, handoff.chapId, handoff.chapChallenge),
    dst: destination,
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
}

interface CustomerBillingViewProps {
  plans: WifiTierPlan[];
  announcements: CustomerAnnouncement[];
  receipt: CustomerReceipt | null;
  onStartPayment: (phone: string, planId: string, context: HotspotClientContext) => Promise<MpesaPaymentStart>;
  onGetPaymentStatus: (receiptCode: string) => Promise<MpesaPaymentStatus>;
  onReconnectAccount: (phone: string, context: HotspotClientContext) => Promise<MpesaPaymentStatus>;
  onRedeemVoucher: (code: string) => Promise<CustomerReceipt | null>;
  onReconnectCode: (code: string) => CustomerReceipt | null;
  paymentStatusLookupEnabled: boolean;
  customerUsername: string | null;
  onCustomerSignIn: (username: string, password: string) => Promise<string | null>;
  onGetManagedWifiCredentials: () => Promise<{ username: string; password: string }>;
  onCustomerSignOut: () => Promise<void>;
  onClearReceipt: () => void;
}

export function CustomerBillingView({
  plans,
  announcements,
  receipt,
  onStartPayment,
  onGetPaymentStatus,
  onReconnectAccount,
  onRedeemVoucher,
  onReconnectCode,
  paymentStatusLookupEnabled,
  customerUsername,
  onCustomerSignIn,
  onGetManagedWifiCredentials,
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
  const [hotspotUsername, setHotspotUsername] = useState('');
  const [hotspotPassword, setHotspotPassword] = useState('');
  const [hotspotLoginMessage, setHotspotLoginMessage] = useState('');
  const [phoneEntryOpen, setPhoneEntryOpen] = useState(false);
  const [paymentPromptOpen, setPaymentPromptOpen] = useState(false);
  const [paymentState, setPaymentState] = useState<'idle' | 'starting' | 'processing' | 'completed' | 'failed'>('idle');
  const [paymentCheckBusy, setPaymentCheckBusy] = useState(false);
  const [paymentReference, setPaymentReference] = useState('');
  const [paymentReceipt, setPaymentReceipt] = useState('');
  const [hotspotAccess, setHotspotAccess] = useState<MpesaPaymentStatus['hotspotAccess']>(null);
  const [connectionVerification, setConnectionVerification] = useState<
    'checking' | 'activated' | 'pending' | 'provisioning_failed' | 'payment_failed' | 'not_found'
  >('checking');
  const [connectionDetails, setConnectionDetails] = useState<MpesaPaymentStatus | null>(null);
  const [connectionNow, setConnectionNow] = useState(Date.now());
  const [connectionRetryCount, setConnectionRetryCount] = useState(0);
  const phoneInputRef = useRef<HTMLInputElement>(null);
  const routerLoginSubmitted = useRef<string | null>(null);
  const managedWifiLoginSubmitted = useRef<string | null>(null);
  const paymentStartInFlight = useRef(false);

  const isConnectedPage = window.location.pathname.replace(/\/+$/, '') === '/connected';
  const connectedReceiptCode = new URLSearchParams(window.location.search).get('receipt')?.trim().toUpperCase() ?? '';
  const managedWifiConnected = new URLSearchParams(window.location.search).get('managed_wifi') === 'connected';
  const hasManagedHotspotHandoff = Boolean(getHotspotLoginHandoff());
  const selectedPlan = plans.find((plan) => plan.id === selectedPlanId);
  const hotspotLoginHandoff = paymentState === 'completed' ? getHotspotLoginHandoff() : null;
  const routerSessionActive = isHotspotSessionFresh(hotspotAccess);

  const submitPayment = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (paymentStartInFlight.current) return;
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

    paymentStartInFlight.current = true;
    setMessage('');
    setPaymentPromptOpen(true);
    setPhoneEntryOpen(false);
    setPaymentState('starting');
    setPaymentReference('');
    setPaymentReceipt('');
    setHotspotAccess(null);
    try {
      const result = await onStartPayment(phone, selectedPlan.id, getHotspotClientContext());
      setPaymentReference(result.receiptCode);
      setPaymentState('processing');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'M-Pesa request could not be started.');
      setPaymentState('failed');
    } finally {
      paymentStartInFlight.current = false;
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
        } else if (attempts >= 80) {
          setMessage('We have not received payment confirmation yet. If you approved the M-Pesa prompt, tap “Check payment status”. Do not pay again while this reference is pending.');
        }
      } catch {
        if (active && attempts >= 80) {
          setMessage('Payment status is delayed. If you approved the M-Pesa prompt, tap “Check payment status”. Do not pay again while this reference is pending.');
        }
      }
    };
    void poll();
    const timer = window.setInterval(() => { void poll(); }, 5000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [onGetPaymentStatus, paymentPromptOpen, paymentReference, paymentState]);

  useEffect(() => {
    if (!paymentPromptOpen || paymentState !== 'completed' || !paymentReference) return;
    let active = true;
    let attempts = 0;
    let finished = false;
    let timer = 0;
    const pollForActivation = async () => {
      if (!active || finished) return;
      attempts += 1;
      try {
        const result = await onGetPaymentStatus(paymentReference);
        if (!active) return;
        if (result.status === 'completed') {
          setHotspotAccess(result.hotspotAccess);
          if (result.hotspotAccess?.status === 'activated' && isHotspotSessionFresh(result.hotspotAccess)) {
            finished = true;
            window.clearInterval(timer);
            return;
          }
        }
      } catch (error) {
        setMessage(error instanceof Error
          ? `Payment is confirmed; router activation status could not be checked: ${error.message}`
          : 'Payment is confirmed; router activation status could not be checked. Retrying.');
      }
      if (attempts >= 60) {
        finished = true;
        window.clearInterval(timer);
        setMessage('Payment is confirmed, but the router has not confirmed access yet. Do not pay again; use your payment reference to check again or contact support.');
      }
    };
    void pollForActivation();
    timer = window.setInterval(() => { void pollForActivation(); }, 5000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [onGetPaymentStatus, paymentPromptOpen, paymentReference, paymentState]);

  useEffect(() => {
    if (!isConnectedPage) return;
    if (!connectedReceiptCode) {
      setConnectionVerification('not_found');
      return;
    }

    let active = true;
    let finished = false;
    let attempts = 0;
    let timer = 0;
    const verifyConnection = async () => {
      if (!active || finished) return;
      attempts += 1;
      try {
        const result = await onGetPaymentStatus(connectedReceiptCode);
        if (!active) return;
        if (result.status === 'failed') {
          setConnectionDetails(result);
          setConnectionVerification('payment_failed');
          finished = true;
        } else if (
          result.status === 'completed'
          && result.hotspotAccess?.status === 'activated'
          && isHotspotSessionFresh(result.hotspotAccess)
        ) {
          setConnectionDetails(result);
          setConnectionVerification('activated');
          finished = true;
        } else {
          setConnectionDetails(result);
          setConnectionVerification(result.hotspotAccess?.status === 'provisioning_failed' ? 'provisioning_failed' : 'checking');
        }
      } catch {
        if (active) setConnectionVerification('checking');
      }

      if (attempts >= 40 && !finished) {
        setConnectionVerification('pending');
        finished = true;
      }
      if (finished) window.clearInterval(timer);
    };

    setConnectionVerification('checking');
    void verifyConnection();
    timer = window.setInterval(() => { void verifyConnection(); }, 5000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [connectedReceiptCode, connectionRetryCount, isConnectedPage, onGetPaymentStatus]);

  useEffect(() => {
    if (!isConnectedPage || connectionVerification !== 'activated') return;
    const timer = window.setInterval(() => setConnectionNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, [connectionVerification, isConnectedPage]);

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

  const submitAccount = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setReconnectMessage('Checking this number and device…');
    try {
      const result = await onReconnectAccount(account.trim(), getHotspotClientContext());
      const plan = plans.find((item) => item.name === result.planName);
      if (!plan) {
        setReconnectMessage(result.status === 'processing'
          ? `Payment ${result.receiptCode} is still processing. Do not pay again; check the M-Pesa prompt or use the reference below.`
          : 'Purchase found, but package details are unavailable. Use the payment reference and contact support.');
        return;
      }
      setSelectedPlanId(plan.id);
      setPaymentReference(result.receiptCode);
      setPaymentReceipt(result.mpesaReceipt ?? '');
      setHotspotAccess(result.hotspotAccess);
      setPhone(account.trim());
      setPaymentState(result.status === 'completed' ? 'completed' : 'processing');
      setPaymentPromptOpen(true);
      setPhoneEntryOpen(false);
      setReconnectMessage('');
    } catch (error) {
      setReconnectMessage(error instanceof Error ? error.message : 'Could not find a purchase. Check the number and try again.');
    }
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
    } catch (error) {
      setCodeMessage(error instanceof Error ? error.message : 'Could not retrieve this payment. Try again.');
    }
  };

  const checkPaymentNow = async () => {
    if (!paymentReference || paymentCheckBusy) return;
    setPaymentCheckBusy(true);
    setMessage('Checking M-Pesa confirmation…');
    try {
      const result = await onGetPaymentStatus(paymentReference);
      if (result.status === 'completed') {
        setPaymentReceipt(result.mpesaReceipt ?? '');
        setHotspotAccess(result.hotspotAccess);
        setPaymentState('completed');
        setMessage('Payment confirmed. Preparing your Wi-Fi connection…');
      } else if (result.status === 'failed') {
        setPaymentState('failed');
        setMessage('M-Pesa reports this request was not completed. Check your M-Pesa message before starting another payment.');
      } else if (result.paymentConfirmation === 'unavailable') {
        setPaymentState('processing');
        setMessage('We could not verify this request with M-Pesa right now. Keep this reference and do not pay again; try checking again shortly.');
      } else {
        setPaymentState('processing');
        setMessage('M-Pesa has not confirmed this request yet. Approve the prompt on your phone, then check again. Do not pay again while this reference is pending.');
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not check payment yet. Please try again.');
    } finally {
      setPaymentCheckBusy(false);
    }
  };

  const submitCustomerLogin = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setCustomerLoginMessage('');
    const signInError = await onCustomerSignIn(customerLoginName, customerLoginPassword);
    if (signInError) {
      setCustomerLoginMessage(signInError);
      return;
    }
    const handoff = getHotspotLoginHandoff();
    if (!handoff) {
      try {
        const wifi = await onGetManagedWifiCredentials();
        setHotspotUsername(wifi.username);
        setHotspotPassword(wifi.password);
        setCustomerLoginMessage('Your 10 Mbps access is ready. Join K NET Wi-Fi and sign in using the Wi-Fi details below.');
      } catch (error) {
        setCustomerLoginMessage(error instanceof Error ? error.message : 'Could not prepare Wi-Fi sign-in.');
      }
    } else {
      setCustomerLoginMessage('Account verified. Connecting this device to K NET Wi-Fi…');
    }
  };

  const submitHotspotCredentials = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const handoff = getHotspotLoginHandoff();
    if (!handoff) {
      setHotspotLoginMessage('Join the K NET Wi-Fi network and open its sign-in page first. The router provides secure CHAP sign-in details there.');
      return;
    }
    setHotspotLoginMessage('Sending your Wi-Fi sign-in to the router…');
    submitHotspotChapForm(
      handoff,
      hotspotUsername.trim(),
      hotspotPassword,
      customerUsername ? getManagedConnectedDestination() : getPortalDestination(),
    );
  };

  const continueToHotspotLogin = () => {
    if (!hotspotAccess?.username) return;
    const loginUrl = getHotspotLoginUrl();
    loginUrl.searchParams.set('dst', getConnectedDestination(paymentReference));
    loginUrl.searchParams.set('username', hotspotAccess.username);
    window.location.assign(loginUrl.toString());
  };

  const submitHotspotChapLogin = () => {
    if (!hotspotAccess?.username || !hotspotAccess.password) return;
    const handoff = getHotspotLoginHandoff();
    if (!handoff) return;
    submitHotspotChapForm(
      handoff,
      hotspotAccess.username,
      hotspotAccess.password,
      getConnectedDestination(paymentReference),
    );
  };

  useEffect(() => {
    if (!customerUsername) return;
    const handoff = getHotspotLoginHandoff();
    if (!handoff) return;
    const params = new URLSearchParams(window.location.search);
    const attemptKey = `${customerUsername}:${params.get('chap-id')}:${params.get('chap-challenge')}`;
    if (managedWifiLoginSubmitted.current === attemptKey) return;
    managedWifiLoginSubmitted.current = attemptKey;
    setCustomerLoginMessage('Account verified. Preparing this device’s Wi-Fi sign-in…');
    void onGetManagedWifiCredentials().then((wifi) => {
      setCustomerLoginMessage('Account verified. Connecting this device to K NET Wi-Fi…');
      submitHotspotChapForm(handoff, wifi.username, wifi.password, getManagedConnectedDestination());
    }).catch((error: unknown) => {
      setCustomerLoginMessage(error instanceof Error ? error.message : 'Could not prepare Wi-Fi sign-in.');
    });
  }, [customerUsername, onGetManagedWifiCredentials]);

  useEffect(() => {
    if (
      !paymentPromptOpen
      || paymentState !== 'completed'
      || !(
        (hotspotAccess?.status === 'provisioning' && hotspotAccess.routerUserReady)
        || (hotspotAccess?.status === 'activated' && !isHotspotSessionFresh(hotspotAccess))
      )
      || !hotspotAccess.username
      || !hotspotAccess.password
    ) return;
    const handoff = getHotspotLoginHandoff();
    if (!handoff) return;
    const attemptKey = `${paymentReference}:${hotspotAccess.username}`;
    if (routerLoginSubmitted.current === attemptKey) return;
    routerLoginSubmitted.current = attemptKey;
    submitHotspotChapForm(
      handoff,
      hotspotAccess.username,
      hotspotAccess.password,
      getConnectedDestination(paymentReference),
    );
  }, [hotspotAccess, paymentPromptOpen, paymentReference, paymentState]);

  if (isConnectedPage) {
    const access = connectionDetails?.hotspotAccess;
    const expiresAt = access?.activatedAt && access.durationHours
      ? new Date(Date.parse(access.activatedAt) + access.durationHours * 60 * 60 * 1000)
      : null;
    const remainingMs = expiresAt ? Math.max(0, expiresAt.getTime() - connectionNow) : null;
    const remainingText = remainingMs === null
      ? null
      : remainingMs <= 0
        ? 'Expired'
        : `${Math.floor(remainingMs / 3_600_000)}h ${Math.floor((remainingMs % 3_600_000) / 60_000)}m`;
    const connectedCopy = {
      checking: {
        title: 'Checking your connection',
        body: 'Payment is being checked against the router. This page will update only after MikroTik confirms an active HotSpot session.',
      },
      activated: {
        title: 'You’re connected',
        body: 'MikroTik confirmed an active HotSpot session for this payment.',
      },
      pending: {
        title: 'Connection still pending',
        body: 'Payment may be confirmed, but the router has not confirmed an active session yet. Do not pay again.',
      },
      provisioning_failed: {
        title: 'Connection delayed',
        body: 'Payment is confirmed, but router provisioning has not completed. It will be retried; do not pay again.',
      },
      payment_failed: {
        title: 'Payment not completed',
        body: 'This payment was not confirmed. Check the M-Pesa message before trying another payment.',
      },
      not_found: {
        title: 'Payment reference required',
        body: 'This page needs the payment reference to verify router authorization.',
      },
    }[connectionVerification];

    return (
      <div className="customer-page">
        <main className="connected-page">
          <section className="connected-card" role="status" aria-live="polite">
            {connectionVerification === 'activated' && <span className="connected-icon"><CheckCircle2 size={34} aria-hidden="true" /></span>}
            <span className="checkout-step-label">K NET HOTSPOT</span>
            <h1>{connectedCopy.title}</h1>
            <p>{connectedCopy.body}</p>
            {connectionVerification === 'activated' && connectionDetails && (
              <>
                <p className="connected-celebration">YOU ARE NOW CONNECTED TO K-NET WIFI. ENJOY YOUR INTERNET!</p>
                <dl className="connected-details">
                  <div><dt>Package</dt><dd>{connectionDetails.planName}</dd></div>
                  <div><dt>Amount paid</dt><dd><KshCurrency amount={connectionDetails.amountKsh} /></dd></div>
                  <div><dt>M-Pesa receipt</dt><dd>{connectionDetails.mpesaReceipt || 'Confirmed'}</dd></div>
                  {expiresAt && <div><dt>Subscription expires</dt><dd>{expiresAt.toLocaleString('en-KE')}</dd></div>}
                  {remainingText && <div><dt>Time remaining</dt><dd>{remainingText}</dd></div>}
                </dl>
                <a className="mpesa-confirm-button connected-return" href="/customer">Buy another package</a>
                <a className="connected-support" href="tel:0720462048">Need help? Contact K NET support</a>
              </>
            )}
            {connectionVerification === 'pending' || connectionVerification === 'provisioning_failed' ? (
              <button
                type="button"
                className="mpesa-confirm-button connected-return"
                onClick={() => setConnectionRetryCount((count) => count + 1)}
              >
                Check again
              </button>
            ) : null}
            {connectionVerification === 'activated' && (
              <a className="mpesa-confirm-button connected-return" href={getPortalDestination()}>Continue browsing</a>
            )}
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
              <small>Keep this page open on the device you want to connect. Approve the request on your phone. Never share your M-Pesa PIN.</small>
            </form>
          ) : (
            <section className="checkout-card mpesa-checkout-prompt" role="dialog" aria-modal="true" aria-labelledby="mpesa-prompt-title">
              <span className="mpesa-prompt-mark" aria-hidden="true">M</span>
              <span className="checkout-step-label">PAYMENT REQUEST</span>
              <h1 id="mpesa-prompt-title">{paymentState === 'completed' ? 'Payment received — connecting you' : paymentState === 'failed' ? 'Payment not completed' : paymentState === 'starting' ? 'Sending M-Pesa prompt…' : 'Waiting for payment'}</h1>
              <p>{paymentState === 'completed'
                ? <>M-Pesa confirmed your payment to <strong>{phone}</strong>. We are connecting your device now. Do not pay again.</>
                : paymentState === 'failed'
                  ? <>M-Pesa did not confirm this payment request to <strong>{phone}</strong>. Check your M-Pesa message before trying again.</>
                  : paymentState === 'starting'
                    ? <>We are sending the request to <strong>{phone}</strong>. Keep this page open; do not send another request.</>
                    : <>Approve the M-Pesa prompt on <strong>{phone}</strong> using your PIN. We are checking this payment automatically. Keep this page open and do not request or pay again.</>}
              </p>
              <div className="checkout-plan-summary">
                <span>{selectedPlan.durationLabel} package</span>
                <strong>KSh {selectedPlan.priceKsh.toLocaleString('en-KE')}</strong>
              </div>
              {paymentReference && <p className="mpesa-service-note">Reference: <strong>{paymentReference}</strong>{paymentReceipt ? ` · M-Pesa code: ${paymentReceipt}` : ''}</p>}
              {message && <p className="hotspot-error" role="status">{message}</p>}
              {paymentState === 'processing' && paymentReference && (
                <button
                  type="button"
                  className="mpesa-confirm-button"
                  onClick={() => { void checkPaymentNow(); }}
                  disabled={paymentCheckBusy}
                >
                  {paymentCheckBusy ? 'Checking M-Pesa…' : 'I approved — check payment status'}
                </button>
              )}
              {paymentState === 'completed' && (hotspotAccess?.status === 'pending' || hotspotAccess?.status === 'payment_confirmed') && (
                <p className="mpesa-service-note">Payment is confirmed. The router is preparing your HotSpot account; keep this page open and do not pay again.</p>
              )}
              {paymentState === 'completed' && hotspotAccess?.status === 'provisioning' && !hotspotAccess.routerUserReady && (
                <p className="mpesa-service-note">Payment is confirmed. The router is provisioning your package; this page will continue checking.</p>
              )}
              {paymentState === 'completed' && hotspotAccess?.status === 'provisioning_failed' && (
                <p className="mpesa-service-note">Payment is confirmed, but the router reported a provisioning issue. Automatic retry is in progress; do not pay again.</p>
              )}
              {paymentState === 'completed' && hotspotAccess?.status === 'activated' && routerSessionActive && (
                <p className="mpesa-service-note" role="status">MikroTik confirmed an active HotSpot session. Your package is connected.</p>
              )}
              {paymentState === 'completed' && hotspotAccess?.status === 'activated' && !routerSessionActive && (
                <p className="mpesa-service-note">This package was activated previously, but MikroTik has not recently confirmed an active session. Reconnect using the sign-in option below; do not pay again.</p>
              )}
              {paymentState === 'completed' && (
                (hotspotAccess?.status === 'provisioning' && hotspotAccess.routerUserReady)
                || (hotspotAccess?.status === 'activated' && !routerSessionActive)
              ) && (
                <div className="mpesa-service-note">
                  {hotspotLoginHandoff ? (
                    hotspotLoginHandoff.loginUrl.protocol === 'https:' ? (
                      <>
                        <p role="status">Secure Wi-Fi sign-in is starting. The page will confirm the connection after MikroTik authorizes it.</p>
                        <button type="button" className="mpesa-confirm-button hotspot-connect-button" onClick={submitHotspotChapLogin}>Sign in to Wi-Fi</button>
                      </>
                    ) : (
                      <>
                        <p role="status">Payment is confirmed. Wi-Fi sign-in is starting; this page will confirm the connection after MikroTik authorizes it.</p>
                        <p className="hotspot-http-warning" role="note">This router uses unencrypted HTTP for sign-in. Your M-Pesa PIN is not sent. Your browser may show a security warning.</p>
                        <button type="button" className="mpesa-confirm-button hotspot-connect-button" onClick={submitHotspotChapLogin}>Sign in to Wi-Fi</button>
                      </>
                    )
                  ) : (
                    <>
                      <p>Your HotSpot account is ready, but the router has not confirmed an active session yet. This page was not opened by the K NET captive portal, so sign in to Wi-Fi with these details:</p>
                      <p>Username: <strong>{hotspotAccess.username}</strong></p>
                      <p>Password: <strong>{hotspotAccess.password}</strong></p>
                      <button type="button" className="mpesa-confirm-button hotspot-connect-button" onClick={continueToHotspotLogin}>Continue to Wi‑Fi sign in</button>
                    </>
                  )}
                </div>
              )}
              {paymentState === 'completed' && !hotspotAccess && <p className="mpesa-service-note">Payment is confirmed, but the router access record is not available yet. Do not pay again; use your payment reference to check again or contact support.</p>}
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
          <p>Choose a Wi-Fi package and pay with M-Pesa. We will guide you through connecting after payment is confirmed.</p>
          <p className="hotspot-safety">Never enter your M-Pesa PIN on this page.</p>
          <div className="customer-care">Customer Care <a href="tel:0720462048">0720462048</a></div>
        </section>

        {announcements.length > 0 && (
          <section className="customer-announcements" aria-label="K NET customer announcements">
            <h2><Megaphone size={16} /> K NET updates</h2>
            {announcements.slice(0, 3).map((announcement) => (
              <article key={announcement.id}>
                <strong>{announcement.title}</strong>
                <p>{announcement.body}</p>
                <small>{announcement.createdAt}</small>
              </article>
            ))}
          </section>
        )}

        {customerUsername ? (
          <section className="reconnect-card customer-account-card" aria-live="polite">
            <h2>{managedWifiConnected ? `Welcome, ${customerUsername}` : `Connecting ${customerUsername} to K NET Wi-Fi…`}</h2>
            <p>{managedWifiConnected
              ? 'Your device is connected. Your managed account includes 10 Mbps Wi-Fi access until an administrator revokes it.'
              : hasManagedHotspotHandoff
                ? 'Your account is verified. We’re signing this device into Wi-Fi now; keep this page open.'
                : 'Your portal account is signed in. Open the K NET captive portal from this Wi-Fi network to connect this device.'}</p>
            {customerLoginMessage && <p role="status">{customerLoginMessage}</p>}
            {managedWifiConnected
              ? <button type="button" onClick={() => window.location.assign(getPortalDestination())}>Continue browsing</button>
              : <button type="button" onClick={() => { void onCustomerSignOut(); }}>Sign out</button>}
          </section>
        ) : (
          <form className="reconnect-card customer-account-card" onSubmit={submitCustomerLogin}>
            <h2>Customer Portal Account</h2>
            <p>Sign in to a K NET portal account created by your network administrator. For Wi-Fi access, use the Wi-Fi username and password form below.</p>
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
          <h2>Reconnect with your phone number</h2>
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

        <form className="reconnect-card" onSubmit={submitHotspotCredentials}>
          <h2>Wi-Fi username and password</h2>
          <p>Enter the Wi-Fi credentials from your K NET receipt or account. Open this page from the Wi-Fi sign-in portal to connect.</p>
          <label htmlFor="hotspot-username">Wi-Fi username</label>
          <input
            id="hotspot-username"
            type="text"
            autoComplete="username"
            value={hotspotUsername}
            onChange={(event) => setHotspotUsername(event.target.value)}
            required
          />
          <label htmlFor="hotspot-password">Wi-Fi password</label>
          <input
            id="hotspot-password"
            type="password"
            autoComplete="current-password"
            value={hotspotPassword}
            onChange={(event) => setHotspotPassword(event.target.value)}
            required
          />
          {hotspotLoginMessage && <p className={hotspotLoginMessage.startsWith('Sending') ? 'mpesa-service-note' : 'hotspot-error'} role="status">{hotspotLoginMessage}</p>}
          <button type="submit">Connect to Wi-Fi</button>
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
          <small>Use the reference shown after payment. Reconnect on the device you want to use.</small>
          <button type="submit">Check payment &amp; connect</button>
        </form>

        <footer className="hotspot-footer">© {new Date().getFullYear()} · K NET Hotspot</footer>
      </main>
    </div>
  );
}
