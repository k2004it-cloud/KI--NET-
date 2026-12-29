import { useEffect, useRef, useState, type FormEvent } from 'react';
import { CheckCircle2, Gift, Megaphone, Network, PhoneCall, Tv, Wifi } from 'lucide-react';
import { KshCurrency } from './KshCurrency';
import { SystemFooter } from './SystemFooter';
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

function normalizeDeviceMac(value: string) {
  const normalized = value.trim().replace(/-/g, ':').toUpperCase();
  return /^[0-9A-F]{2}(:[0-9A-F]{2}){5}$/.test(normalized) ? normalized : null;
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

function getBoundDevice(access: MpesaPaymentStatus['hotspotAccess']) {
  return access?.bindMac && access.deviceMac
    ? { mac: access.deviceMac, name: access.deviceName ?? null }
    : null;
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
  const [devicePlanId, setDevicePlanId] = useState('');
  const [deviceMac, setDeviceMac] = useState('');
  const [deviceName, setDeviceName] = useState('');
  const [devicePhone, setDevicePhone] = useState('');
  const [deviceMessage, setDeviceMessage] = useState('');
  const [showDeviceForm, setShowDeviceForm] = useState(false);
  const [deviceCheckoutStep, setDeviceCheckoutStep] = useState<'packages' | 'binding'>('packages');
  const [devicePurchase, setDevicePurchase] = useState<{ mac: string; name: string | null } | null>(null);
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
  const [browserOnline, setBrowserOnline] = useState(() => typeof navigator === 'undefined' || navigator.onLine);
  const phoneInputRef = useRef<HTMLInputElement>(null);
  const routerLoginSubmitted = useRef<string | null>(null);
  const managedWifiLoginSubmitted = useRef<string | null>(null);
  const paymentStartInFlight = useRef(false);

  const isConnectedPage = window.location.pathname.replace(/\/+$/, '') === '/connected';
  const connectedReceiptCode = new URLSearchParams(window.location.search).get('receipt')?.trim().toUpperCase() ?? '';
  const managedWifiConnected = new URLSearchParams(window.location.search).get('managed_wifi') === 'connected';
  const hasManagedHotspotHandoff = Boolean(getHotspotLoginHandoff());
  const selectedPlan = plans.find((plan) => plan.id === selectedPlanId);
  const selectedDevicePlan = plans.find((plan) => plan.id === devicePlanId);
  const hotspotLoginHandoff = paymentState === 'completed' ? getHotspotLoginHandoff() : null;
  const routerSessionActive = isHotspotSessionFresh(hotspotAccess);

  useEffect(() => {
    const updateBrowserOnline = () => setBrowserOnline(navigator.onLine);
    window.addEventListener('online', updateBrowserOnline);
    window.addEventListener('offline', updateBrowserOnline);
    return () => {
      window.removeEventListener('online', updateBrowserOnline);
      window.removeEventListener('offline', updateBrowserOnline);
    };
  }, []);

  useEffect(() => {
    if (!showDeviceForm) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setShowDeviceForm(false);
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', closeOnEscape);
    };
  }, [showDeviceForm]);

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
      const context = devicePurchase
        ? { clientMac: devicePurchase.mac, clientIp: null, bindMac: true, deviceName: devicePurchase.name }
        : getHotspotClientContext();
      const result = await onStartPayment(phone, selectedPlan.id, context);
      setPaymentReference(result.receiptCode);
      setPaymentState('processing');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'M-Pesa request could not be started.');
      setPaymentState('failed');
    } finally {
      paymentStartInFlight.current = false;
    }
  };

  const submitDevicePayment = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (paymentStartInFlight.current) return;
    const plan = plans.find((item) => item.id === devicePlanId);
    if (!plan) {
      setDeviceMessage('Choose an internet package.');
      return;
    }

    const normalizedMac = normalizeDeviceMac(deviceMac);
    if (!normalizedMac) {
      setDeviceMessage('Enter the TV or device MAC address in the format 00:11:22:AA:BB:CC.');
      return;
    }
    const trimmedName = deviceName.trim();
    if (trimmedName.length > 40 || /[\u0000-\u001f|]/.test(trimmedName)) {
      setDeviceMessage('Device name must be 1-40 characters and cannot contain control characters or |.');
      return;
    }

    let digits = devicePhone.replace(/\D/g, '');
    if (digits.startsWith('254')) digits = digits.slice(3);
    if (digits.startsWith('0')) digits = digits.slice(1);
    if (!/^[17]\d{8}$/.test(digits)) {
      setDeviceMessage('Enter a valid M-Pesa number.');
      return;
    }

    const boundDevice = { mac: normalizedMac, name: trimmedName || null };
    const paymentPhone = devicePhone.trim();
    paymentStartInFlight.current = true;
    setDeviceMessage('');
    setDevicePurchase(boundDevice);
    setShowDeviceForm(false);
    setSelectedPlanId(plan.id);
    setPhone(paymentPhone);
    setMessage('');
    setPaymentPromptOpen(true);
    setPhoneEntryOpen(false);
    setPaymentState('starting');
    setPaymentReference('');
    setPaymentReceipt('');
    setHotspotAccess(null);
    try {
      const result = await onStartPayment(paymentPhone, plan.id, {
        clientMac: boundDevice.mac,
        clientIp: null,
        bindMac: true,
        deviceName: boundDevice.name,
      });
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
          setDevicePurchase(getBoundDevice(result.hotspotAccess));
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
    let boundDeviceReady = false;
    let timer = 0;
    const pollForActivation = async () => {
      if (!active || finished) return;
      attempts += 1;
      try {
        const result = await onGetPaymentStatus(paymentReference);
        if (!active) return;
        if (result.status === 'completed') {
          setHotspotAccess(result.hotspotAccess);
          setDevicePurchase(getBoundDevice(result.hotspotAccess));
          boundDeviceReady = Boolean(result.hotspotAccess?.bindMac && result.hotspotAccess.routerUserReady);
          if (result.hotspotAccess?.status === 'activated' && isHotspotSessionFresh(result.hotspotAccess)) {
            finished = true;
            window.clearInterval(timer);
            if (!result.hotspotAccess.bindMac) {
              window.location.replace(getConnectedDestination(paymentReference));
            }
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
        setMessage(boundDeviceReady
          ? 'Payment is confirmed and the router has prepared access for your TV/device. Connect it to K-NET Wi-Fi; do not pay again.'
          : 'Payment is confirmed, but the router has not confirmed access yet. Do not pay again; use your payment reference to check again or contact support.');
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
    setDevicePurchase(null);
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
      setDevicePurchase(getBoundDevice(result.hotspotAccess));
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
      setDevicePurchase(getBoundDevice(result.hotspotAccess));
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
        setDevicePurchase(getBoundDevice(result.hotspotAccess));
        setPaymentState('completed');
        setMessage(result.hotspotAccess?.bindMac
          ? 'Payment confirmed. Preparing access for your TV or device…'
          : 'Payment confirmed. Preparing your Wi-Fi connection…');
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
        await onGetManagedWifiCredentials();
        setCustomerLoginMessage('Your 10 Mbps access is ready. Join the K NET Wi-Fi network and open its sign-in page to connect.');
      } catch (error) {
        setCustomerLoginMessage(error instanceof Error ? error.message : 'Could not prepare Wi-Fi sign-in.');
      }
    } else {
      setCustomerLoginMessage('Account verified. Connecting this device to K NET Wi-Fi…');
    }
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
      || hotspotAccess?.bindMac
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
        <SystemFooter />
      </div>
    );
  }

  if (selectedPlan && (phoneEntryOpen || paymentPromptOpen)) {
    return (
      <div className="customer-page">
        <header className="hotspot-header">
          <a href="/customer" className="hotspot-brand" aria-label="K NET hotspot">
            <span className="hotspot-brand-mark"><Wifi size={25} aria-hidden="true" /></span>
            <span className="hotspot-brand-copy"><strong>K-NET</strong><small>Fast, Reliable Internet</small></span>
          </a>
          <div className="hotspot-header-meta">
            <span className={`hotspot-online-status${browserOnline ? '' : ' is-offline'}`} role="status" aria-live="polite" title="Based on your browser's network status">
              <i className={`hotspot-status-dot${browserOnline ? '' : ' is-offline'}`} aria-hidden="true" />
              {browserOnline ? 'Online' : 'Offline'}
            </span>
            <span className="checkout-step-count">{phoneEntryOpen ? 'Step 2 of 3' : 'Step 3 of 3'}</span>
          </div>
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
              <p>{devicePurchase
                ? `We will bind this package to ${devicePurchase.name || devicePurchase.mac}.`
                : 'We will send the M-Pesa payment request to this number.'}</p>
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
              <small>{devicePurchase
                ? 'Keep this page open while the router prepares the TV/device access. Approve the request on your phone; never share your M-Pesa PIN.'
                : 'Keep this page open on the device you want to connect. Approve the request on your phone. Never share your M-Pesa PIN.'}</small>
            </form>
          ) : (
            <section className="checkout-card mpesa-checkout-prompt" role="dialog" aria-modal="true" aria-labelledby="mpesa-prompt-title">
              <span className="mpesa-prompt-mark" aria-hidden="true">M</span>
              <span className="checkout-step-label">PAYMENT REQUEST</span>
              <h1 id="mpesa-prompt-title">{paymentState === 'completed' ? devicePurchase ? 'Payment received — setting up your TV' : 'Payment received — connecting you' : paymentState === 'failed' ? 'Payment not completed' : paymentState === 'starting' ? 'Sending M-Pesa prompt…' : 'Waiting for payment'}</h1>
              <p>{paymentState === 'completed'
                ? devicePurchase
                  ? <>M-Pesa confirmed your payment to <strong>{phone}</strong>. We are preparing access for <strong>{devicePurchase.name || devicePurchase.mac}</strong>. Do not pay again.</>
                  : <>M-Pesa confirmed your payment to <strong>{phone}</strong>. We are connecting your device now. Do not pay again.</>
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
                <p className="mpesa-service-note">Payment is confirmed. The router is preparing {hotspotAccess.bindMac ? 'your TV/device access' : 'your HotSpot account'}; keep this page open and do not pay again.</p>
              )}
              {paymentState === 'completed' && hotspotAccess?.status === 'provisioning' && !hotspotAccess.routerUserReady && (
                <p className="mpesa-service-note">Payment is confirmed. The router is provisioning {hotspotAccess.bindMac ? 'your TV/device access' : 'your package'}; this page will continue checking.</p>
              )}
              {paymentState === 'completed' && hotspotAccess?.bindMac && hotspotAccess.status === 'provisioning' && hotspotAccess.routerUserReady && (
                <p className="mpesa-service-note">Access is ready for {hotspotAccess.deviceName || hotspotAccess.deviceMac || 'your TV/device'}. Connect that device to K-NET Wi-Fi; it will authenticate using its bound MAC address.</p>
              )}
              {paymentState === 'completed' && hotspotAccess?.status === 'provisioning_failed' && (
                <p className="mpesa-service-note">Payment is confirmed, but the router reported a provisioning issue. Automatic retry is in progress; do not pay again.</p>
              )}
              {paymentState === 'completed' && hotspotAccess?.status === 'activated' && routerSessionActive && (
                <p className="mpesa-service-note" role="status">MikroTik confirmed an active HotSpot session. Your package is connected.</p>
              )}
              {paymentState === 'completed' && hotspotAccess?.status === 'activated' && !routerSessionActive && (
                <p className="mpesa-service-note">{hotspotAccess.bindMac
                  ? `Access is ready for ${hotspotAccess.deviceName || hotspotAccess.deviceMac || 'your TV/device'}. Connect that device to K-NET Wi-Fi; do not pay again.`
                  : 'This package was activated previously, but MikroTik has not recently confirmed an active session. Reconnect using the sign-in option below; do not pay again.'}</p>
              )}
              {paymentState === 'completed'
                && !hotspotAccess?.bindMac
                && (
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
              {paymentState === 'failed' && (
                <button type="button" className="mpesa-confirm-button" onClick={() => {
                  setPaymentPromptOpen(false);
                  setPhoneEntryOpen(true);
                  setPaymentState('idle');
                  setMessage('');
                }}>Return to phone number</button>
              )}
              {paymentState === 'completed' && hotspotAccess?.bindMac && (
                <button type="button" className="mpesa-confirm-button" onClick={() => {
                  setPaymentPromptOpen(false);
                  setSelectedPlanId('');
                  setPaymentState('idle');
                  setMessage('');
                }}>Return to packages</button>
              )}
            </section>
          )}
        </main>
        <SystemFooter />
      </div>
    );
  }

  return (
    <div className="customer-page">
      <header className="hotspot-header">
        <a href="/customer" className="hotspot-brand" aria-label="K NET hotspot">
          <span className="hotspot-brand-mark"><Wifi size={25} aria-hidden="true" /></span>
          <span className="hotspot-brand-copy"><strong>K-NET</strong><small>Fast, Reliable Internet</small></span>
        </a>
        <span className={`hotspot-online-status${browserOnline ? '' : ' is-offline'}`} role="status" aria-live="polite" title="Based on your browser's network status">
          <i className={`hotspot-status-dot${browserOnline ? '' : ' is-offline'}`} aria-hidden="true" />
          {browserOnline ? 'Online' : 'Offline'}
        </span>
      </header>

      <main className="hotspot-main">
        <section className="hotspot-intro">
          <div className="hotspot-intro-copy">
            <h1>Welcome to <span>K-NET</span></h1>
            <p className="hotspot-intro-lead">Fast, reliable internet for your day.</p>
            <p>Select a package, enter your M-Pesa number, and approve the prompt. We’ll confirm your payment and guide you through connecting.</p>
            <div className="customer-care">
              <PhoneCall size={16} aria-hidden="true" />
              <span>Need help? Call customer support</span>
              <a href="tel:0720462048">0720462048</a>
            </div>
          </div>
          <div className="hotspot-intro-graphic" aria-hidden="true">
            <span><Network size={82} strokeWidth={1.2} /></span>
          </div>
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
                <span
                  className={`hotspot-plan-selected${selectedPlanId === plan.id ? ' is-visible' : ''}`}
                  aria-hidden="true"
                >
                  {selectedPlanId === plan.id && <CheckCircle2 size={15} />}
                </span>
              </label>
            ))}
          </fieldset>

        </form>

        <section className="reconnect-card tv-device-payment-card" aria-labelledby="tv-device-payment-title">
          <div className="tv-device-payment-heading">
            <Tv size={21} aria-hidden="true" />
            <div>
              <h2 id="tv-device-payment-title">Pay for TV / Device</h2>
              <p>Buy an internet package for your TV or another device.</p>
            </div>
          </div>
          <button
            type="button"
            disabled={plans.length === 0}
            onClick={() => {
              setDeviceMessage('');
              setDeviceCheckoutStep('packages');
              setShowDeviceForm(true);
            }}
          >
            Pay for TV
          </button>
          {plans.length === 0 && <p className="tv-device-no-packages">There are no internet packages available right now.</p>}
        </section>

        {showDeviceForm && (
          <div className="tv-device-modal-overlay">
            <button
              type="button"
              className="tv-device-modal-backdrop"
              aria-label="Close TV/device payment"
              onClick={() => setShowDeviceForm(false)}
            />
            <section className="tv-device-modal" role="dialog" aria-modal="true" aria-labelledby="tv-device-modal-title">
              <button
                type="button"
                className="tv-device-modal-close"
                aria-label="Close"
                onClick={() => setShowDeviceForm(false)}
              >
                ×
              </button>
              <div className="tv-device-modal-title">
                <Tv size={22} aria-hidden="true" />
                <div>
                  <span className="checkout-step-label">{deviceCheckoutStep === 'packages' ? 'STEP 1 · CHOOSE A PACKAGE' : 'STEP 2 · DEVICE DETAILS'}</span>
                  <h2 id="tv-device-modal-title">{deviceCheckoutStep === 'packages' ? 'Choose a package' : selectedDevicePlan?.name}</h2>
                </div>
              </div>
              {deviceCheckoutStep === 'packages' ? (
                plans.length > 0 ? (
                  <div className="tv-device-package-grid">
                    {plans.map((plan) => (
                      <button
                        type="button"
                        className="tv-device-package-card"
                        key={plan.id}
                        onClick={() => {
                          setDevicePlanId(plan.id);
                          setDeviceMessage('');
                          setDeviceCheckoutStep('binding');
                        }}
                        aria-label={`Choose ${plan.name}, KSh ${plan.priceKsh}, valid for ${plan.durationLabel}`}
                      >
                        <strong>{plan.name}</strong>
                        <span>KSh {plan.priceKsh.toLocaleString('en-KE')}</span>
                        <small>{plan.durationLabel} · {plan.downlinkMbps} Mbps</small>
                        <b>Select package</b>
                      </button>
                    ))}
                  </div>
                ) : (
                  <p className="tv-device-no-packages">There are no internet packages available right now.</p>
                )
              ) : selectedDevicePlan ? (
                <>
                  <button
                    type="button"
                    className="tv-device-step-back"
                    onClick={() => setDeviceCheckoutStep('packages')}
                  >
                    ← Choose a different package
                  </button>
                  <div className="tv-device-plan-summary">
                    <span>{selectedDevicePlan.durationLabel} · {selectedDevicePlan.downlinkMbps} Mbps download</span>
                    <strong>KSh {selectedDevicePlan.priceKsh.toLocaleString('en-KE')}</strong>
                  </div>
                  <form className="tv-device-payment-form" onSubmit={submitDevicePayment}>
                    <label htmlFor="tv-device-mac">TV / Device Wi-Fi MAC address</label>
                    <input
                      id="tv-device-mac"
                      type="text"
                      inputMode="text"
                      autoCapitalize="characters"
                      autoCorrect="off"
                      maxLength={17}
                      placeholder="00:11:22:AA:BB:CC"
                      value={deviceMac}
                      onChange={(event) => setDeviceMac(event.target.value)}
                      required
                    />
                    <small>Find this in the TV’s Network or Wi-Fi settings. This page cannot scan your local network.</small>
                    <label htmlFor="tv-device-name">Device name <span>(optional)</span></label>
                    <input
                      id="tv-device-name"
                      type="text"
                      maxLength={40}
                      placeholder="Living room TV"
                      value={deviceName}
                      onChange={(event) => setDeviceName(event.target.value)}
                    />
                    <label htmlFor="tv-device-phone">Safaricom M-Pesa number</label>
                    <input
                      id="tv-device-phone"
                      type="tel"
                      inputMode="tel"
                      autoComplete="tel"
                      placeholder="07XX XXX XXX"
                      value={devicePhone}
                      onChange={(event) => setDevicePhone(event.target.value)}
                      required
                    />
                    {deviceMessage && <p className="hotspot-error" role="alert">{deviceMessage}</p>}
                    <div className="tv-device-form-actions">
                      <button type="button" className="checkout-back-button" onClick={() => setShowDeviceForm(false)}>Cancel</button>
                      <button type="submit" disabled={paymentState === 'starting' || paymentState === 'processing'}>
                        Pay KSh {selectedDevicePlan.priceKsh.toLocaleString('en-KE')}
                      </button>
                    </div>
                    <small>After payment, the router binds access to this MAC address. It must have HotSpot MAC authentication enabled.</small>
                  </form>
                </>
              ) : (
                <p className="tv-device-no-packages">Choose a package to continue.</p>
              )}
            </section>
          </div>
        )}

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
          <small className="reconnect-help">Use the M-Pesa number from your purchase on the same device, opened from the Wi-Fi portal.</small>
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
          <small>Use the reference shown after payment. Reconnect on the device you want to use.</small>
          <button type="submit">Check payment &amp; connect</button>
        </form>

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
            <h2>Username and Password</h2>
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

        <SystemFooter />
      </main>
    </div>
  );
}
