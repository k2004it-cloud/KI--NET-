import React, { useRef, useState } from 'react';
import {
  CheckCircle2,
  Lock,
  Radio,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Ticket,
  Wifi,
  ArrowRight,
  RefreshCw,
  AlertCircle,
} from 'lucide-react';
import {
  MpesaTransaction,
  SSIDNetworkOption,
  SubscriberSession,
  VoucherCodeRecord,
  WifiTierPlan,
} from '../types/aura';
import { KshCurrency } from './KshCurrency';

interface CaptivePortalViewProps {
  plans: WifiTierPlan[];
  ssidOptions: SSIDNetworkOption[];
  vouchers: VoucherCodeRecord[];
  onCompletePayment: (tx: MpesaTransaction, newSession: SubscriberSession) => void;
  onRedeemVoucher: (code: string, newSession: SubscriberSession) => boolean;
}

export const CaptivePortalView: React.FC<CaptivePortalViewProps> = ({
  plans,
  ssidOptions,
  vouchers,
  onCompletePayment,
  onRedeemVoucher,
}) => {
  const [viewportMode, setViewportMode] = useState<'split' | 'mobile-480'>('split');
  const [selectedSsidId, setSelectedSsidId] = useState<string>(ssidOptions[0].id);
  const [selectedPlanId, setSelectedPlanId] = useState<string>(plans[1].id);
  const [authTab, setAuthTab] = useState<'mpesa' | 'voucher'>('mpesa');

  // M-Pesa form state
  const [phoneInput, setPhoneInput] = useState<string>('0722 841 902');
  const [clientNameInput, setClientNameInput] = useState<string>('Executive Guest');
  const [paymentState, setPaymentState] = useState<'idle' | 'stk-sent' | 'authenticated'>('idle');
  const [activeReceipt, setActiveReceipt] = useState<string>('');

  // Segmented Voucher Input state (3 segments of 4 chars: XXXX-XXXX-XXXX)
  const [voucherSegments, setVoucherSegments] = useState<[string, string, string]>(['AURA', '884K', 'VIP9']);
  const [voucherError, setVoucherError] = useState<string>('');
  const seg0Ref = useRef<HTMLInputElement>(null);
  const seg1Ref = useRef<HTMLInputElement>(null);
  const seg2Ref = useRef<HTMLInputElement>(null);
  const segRefs = [seg0Ref, seg1Ref, seg2Ref];

  const selectedPlan = plans.find((p) => p.id === selectedPlanId) || plans[1];
  const selectedSsid = ssidOptions.find((s) => s.id === selectedSsidId) || ssidOptions[0];

  const handleSegmentChange = (index: 0 | 1 | 2, rawValue: string) => {
    setVoucherError('');
    const cleaned = rawValue.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
    const updated: [string, string, string] = [...voucherSegments] as [string, string, string];
    updated[index] = cleaned;
    setVoucherSegments(updated);

    if (cleaned.length === 4 && index < 2) {
      segRefs[index + 1].current?.focus();
    }
  };

  const handleSegmentKeyDown = (index: 0 | 1 | 2, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && voucherSegments[index].length === 0 && index > 0) {
      segRefs[index - 1].current?.focus();
    }
  };

  const handlePresetVoucherFill = (fullCode: string) => {
    setVoucherError('');
    const parts = fullCode.split('-');
    if (parts.length === 3) {
      setVoucherSegments([parts[0], parts[1], parts[2]]);
      setAuthTab('voucher');
    }
  };

  const triggerMpesaStkPush = (e: React.FormEvent) => {
    e.preventDefault();
    if (!phoneInput.trim()) return;

    setPaymentState('stk-sent');
    setTimeout(() => {
      const receipt = 'SGK' + Math.random().toString(36).substring(2, 7).toUpperCase() + 'QM';
      const randomMac = `D8:3A:${Math.floor(10 + Math.random() * 89)}:${Math.floor(10 + Math.random() * 89)}:4F:19`;
      const formattedPhone = phoneInput.startsWith('+254')
        ? phoneInput
        : `+254 ${phoneInput.replace(/^0/, '')}`;

      const newTx: MpesaTransaction = {
        id: `tx-${Date.now()}`,
        receiptCode: receipt,
        phoneNumber: formattedPhone,
        subscriberName: clientNameInput || 'Executive Guest',
        planName: selectedPlan.name,
        amountKsh: selectedPlan.priceKsh,
        timestamp: new Date().toISOString().replace('T', ' ').substring(0, 19),
        apZone: 'Executive Lounge North',
        macAddress: randomMac,
        status: 'completed',
      };

      const newSession: SubscriberSession = {
        id: `sess-${Date.now()}`,
        clientAlias: `${clientNameInput || 'Executive Guest'} · Captive Portal`,
        deviceModel: 'Client Device (WPA3 Portal)',
        macAddress: randomMac,
        assignedIp: `172.20.4.${Math.floor(140 + Math.random() * 90)}`,
        apHostname: 'AURA-AP-WESTLANDS-01',
        band: selectedSsid.band,
        planName: selectedPlan.name,
        authMethod: 'M-Pesa STK',
        downlinkMbps: selectedPlan.downlinkMbps * 0.92,
        dataUsedGb: 0.1,
        remainingMinutes: selectedPlan.durationHours * 60,
        signalDbm: -47,
        status: 'active',
      };

      setActiveReceipt(receipt);
      setPaymentState('authenticated');
      onCompletePayment(newTx, newSession);
    }, 1100);
  };

  const handleVoucherSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const fullCode = `${voucherSegments[0]}-${voucherSegments[1]}-${voucherSegments[2]}`;
    if (voucherSegments.some((s) => s.length < 4)) {
      setVoucherError('Enter all 12 alphanumeric characters across the 3 segments.');
      return;
    }

    const matchedVoucher = vouchers.find((v) => v.code === fullCode && v.status === 'available');
    if (!matchedVoucher) {
      setVoucherError(`Voucher ${fullCode} is invalid or has already reached maximum device allocation.`);
      return;
    }

    const randomMac = `B4:99:${Math.floor(10 + Math.random() * 89)}:${Math.floor(10 + Math.random() * 89)}:8C:02`;
    const newSession: SubscriberSession = {
      id: `sess-${Date.now()}`,
      clientAlias: `Voucher Holder (${fullCode})`,
      deviceModel: 'Executive Workstation',
      macAddress: randomMac,
      assignedIp: `172.20.4.${Math.floor(140 + Math.random() * 90)}`,
      apHostname: 'AURA-AP-WESTLANDS-01',
      band: selectedSsid.band,
      planName: matchedVoucher.planName,
      authMethod: 'Exec Voucher',
      downlinkMbps: 245.0,
      dataUsedGb: 0.05,
      remainingMinutes: 1440,
      signalDbm: -45,
      status: 'active',
    };

    const ok = onRedeemVoucher(fullCode, newSession);
    if (ok) {
      setActiveReceipt(fullCode);
      setPaymentState('authenticated');
    }
  };

  const availableVouchers = vouchers.filter((v) => v.status === 'available');

  return (
    <div className="space-y-8">
      {/* Top Workspace Control Strip */}
      <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-[#D5AD55]/20">
        <div>
          <h2 className="font-display text-[24px] font-semibold tracking-[-0.01em] text-white">
            High-Concurrency Captive Portal Gateway
          </h2>
          <p className="text-[14px] text-[#D1C5B2] mt-1">
            Interactive subscriber onboarding portal with M-Pesa Express STK billing and segmented voucher authentication.
          </p>
        </div>

        {/* Viewport Mode Switcher */}
        <div className="flex items-center gap-1 p-1 bg-[#161616] border border-[#D5AD55]/25 rounded-lg">
          <button
            type="button"
            onClick={() => setViewportMode('split')}
            className={`px-3.5 py-1.5 text-[12px] font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
              viewportMode === 'split'
                ? 'bg-[#D5AD55] text-[#101010]'
                : 'text-[#E0E2EC] hover:text-white'
            }`}
          >
            Executive Split Layout
          </button>
          <button
            type="button"
            onClick={() => setViewportMode('mobile-480')}
            className={`px-3.5 py-1.5 text-[12px] font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
              viewportMode === 'mobile-480'
                ? 'bg-[#D5AD55] text-[#101010]'
                : 'text-[#E0E2EC] hover:text-white'
            }`}
          >
            Mobile Captive Column (480px)
          </button>
        </div>
      </div>

      {/* Main Captive Portal Container */}
      <div
        className={
          viewportMode === 'mobile-480'
            ? 'max-w-[480px] mx-auto space-y-6'
            : 'grid grid-cols-1 lg:grid-cols-12 gap-8 items-start'
        }
      >
        {/* Left Column: Radio Network Selection & Wi-Fi Tier Packages */}
        <div className={viewportMode === 'mobile-480' ? 'space-y-6' : 'lg:col-span-7 space-y-8'}>
          {/* 1. Custom Radio Network Selection */}
          <div className="aura-surface-1 rounded-2xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <span className="text-[11px] font-semibold tracking-[0.06em] text-[#E0E2EC] uppercase">
                  Step 01 · Radio Band & SSID Selection
                </span>
                <h3 className="font-display text-[18px] font-semibold text-white mt-0.5">
                  Select Carrier Wireless Mesh Interface
                </h3>
              </div>
              <span className="text-[12px] font-mono-tech text-[#D5AD55]">
                WPA3-Enterprise Ready
              </span>
            </div>

            <div className="space-y-3" role="radiogroup" aria-label="Wireless Network SSID">
              {ssidOptions.map((option) => {
                const isSelected = option.id === selectedSsidId;
                return (
                  <button
                    key={option.id}
                    type="button"
                    role="radio"
                    aria-checked={isSelected}
                    onClick={() => setSelectedSsidId(option.id)}
                    className={`w-full text-left p-4 rounded-lg transition-all flex items-center justify-between gap-4 ${
                      isSelected
                        ? 'bg-[#242424] border border-[#D5AD55]/60 shadow-[0_0_20px_rgba(213,173,85,0.12)]'
                        : 'bg-[#161616] border border-[#D5AD55]/20 hover:bg-[#201F1F] hover:border-[#D5AD55]/40'
                    }`}
                  >
                    <div className="flex items-center gap-3.5 min-w-0">
                      {/* Custom Radio Circle with 1px metallic border and inset gold pip */}
                      <div
                        className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                          isSelected
                            ? 'border border-[#D5AD55] bg-[#D5AD55]/15'
                            : 'border border-[#9A8F7E]/60 bg-[#101010]'
                        }`}
                      >
                        {isSelected && (
                          <div className="w-2.5 h-2.5 rounded-full bg-[#D5AD55]" />
                        )}
                      </div>

                      <div className="min-w-0">
                        <div className="flex items-center gap-2.5 flex-wrap">
                          <span className="font-mono-tech text-[14px] font-semibold text-white">
                            {option.ssid}
                          </span>
                          <span className="text-[12px] text-[#9A8F7E]">·</span>
                          <span className="font-mono-tech text-[12px] text-[#D5AD55]">
                            {option.band}
                          </span>
                        </div>
                        <p className="text-[12px] text-[#D1C5B2] mt-0.5 truncate">
                          {option.channelWidth} · {option.recommendedFor}
                        </p>
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <div className="font-mono-tech text-[13px] font-semibold text-[#4ADE80]">
                        {option.signalStrengthPct}% Signal
                      </div>
                      <div className="text-[11px] text-[#9A8F7E]">{option.security}</div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 2. Wi-Fi Tier Pricing Packages */}
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <span className="text-[11px] font-semibold tracking-[0.06em] text-[#E0E2EC] uppercase">
                  Step 02 · Bandwidth Tier Allocation
                </span>
                <h3 className="font-display text-[18px] font-semibold text-white mt-0.5">
                  Select Executive Throughput Package (KSh)
                </h3>
              </div>
              <span className="text-[12px] text-[#D1C5B2]">
                Instant M-Pesa STK Activation
              </span>
            </div>

            <div
              className={
                viewportMode === 'mobile-480'
                  ? 'grid grid-cols-1 gap-4'
                  : 'grid grid-cols-1 sm:grid-cols-2 gap-4'
              }
            >
              {plans.map((plan) => {
                const isSelected = plan.id === selectedPlanId;
                return (
                  <div
                    key={plan.id}
                    onClick={() => {
                      setSelectedPlanId(plan.id);
                      if (paymentState === 'authenticated') {
                        setPaymentState('idle');
                      }
                    }}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setSelectedPlanId(plan.id);
                      }
                    }}
                    className={`relative overflow-hidden rounded-2xl p-6 text-left transition-all cursor-pointer ${
                      isSelected
                        ? 'bg-[#242424] border border-[#D5AD55] shadow-[0_12px_32px_-4px_rgba(0,0,0,0.75)]'
                        : 'bg-[#1C1C1C] border border-[#D5AD55]/20 hover:bg-[#242424] hover:border-[#D5AD55]/45'
                    }`}
                  >
                    {/* Subtle gold gradient bleed across upper 15% when selected */}
                    {isSelected && (
                      <div
                        className="pointer-events-none absolute inset-x-0 top-0 h-12 bg-gradient-to-b from-[#D5AD55]/20 to-transparent"
                        aria-hidden="true"
                      />
                    )}

                    <div className="relative space-y-4">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="text-[11px] font-medium text-[#D5AD55]">
                            {plan.durationLabel} · {plan.frequencyPriority}
                          </div>
                          <h4 className="font-display text-[17px] font-semibold text-white mt-0.5">
                            {plan.name}
                          </h4>
                        </div>
                        <div
                          className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 mt-1 ${
                            isSelected ? 'border-[#D5AD55] bg-[#D5AD55]/20' : 'border-[#9A8F7E]/50'
                          }`}
                        >
                          {isSelected && <div className="w-2 h-2 rounded-full bg-[#D5AD55]" />}
                        </div>
                      </div>

                      <p className="text-[12px] text-[#D1C5B2] leading-relaxed">
                        {plan.targetAudience}
                      </p>

                      <div className="pt-2 pb-3 border-y border-white/10 flex items-baseline justify-between">
                        <KshCurrency amount={plan.priceKsh} size="lg" highlightGold={isSelected} />
                        <span className="font-mono-tech text-[12px] text-[#4ADE80]">
                          {plan.downlinkMbps} Mbps Down / {plan.uplinkMbps} Up
                        </span>
                      </div>

                      <div className="space-y-1.5 text-[12px] text-[#E0E2EC]">
                        <div className="flex items-center justify-between">
                          <span className="text-[#9A8F7E]">Concurrent Devices</span>
                          <span className="font-mono-tech font-medium">Up to {plan.deviceLimit} MACs</span>
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="text-[#9A8F7E]">Data Allocation</span>
                          <span className="font-mono-tech font-medium">{plan.dataCapLabel}</span>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Right Column: Authentication & M-Pesa / Voucher Checkout Card */}
        <div className={viewportMode === 'mobile-480' ? 'w-full' : 'lg:col-span-5'}>
          <div className="aura-surface-3 rounded-3xl p-6 sm:p-7 space-y-6">
            {/* Header Summary */}
            <div className="flex items-center justify-between pb-4 border-b border-[#D5AD55]/20">
              <div>
                <span className="text-[11px] font-semibold tracking-[0.06em] text-[#D5AD55] uppercase">
                  Gateway Checkout
                </span>
                <h3 className="font-display text-[20px] font-semibold text-white mt-0.5">
                  Session Authentication
                </h3>
              </div>

              {/* Status Pill Exception per Design System */}
              {paymentState === 'authenticated' ? (
                <span className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-[11px] font-semibold bg-[#22C55E]/12 border border-[#22C55E]/30 text-[#4ADE80]">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#4ADE80] animate-pulse" />
                  Authenticated
                </span>
              ) : paymentState === 'stk-sent' ? (
                <span className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-[11px] font-semibold bg-[#D5AD55]/12 border border-[#D5AD55]/35 text-[#D5AD55]">
                  STK Prompt Active
                </span>
              ) : (
                <span className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-[11px] font-semibold bg-white/5 border border-white/15 text-[#E0E2EC]">
                  Ready to Connect
                </span>
              )}
            </div>

            {/* Mode Switcher: M-Pesa Express vs Segmented Voucher */}
            <div className="grid grid-cols-2 gap-1.5 p-1 bg-[#161616] rounded-lg border border-white/10">
              <button
                type="button"
                onClick={() => {
                  setAuthTab('mpesa');
                  setPaymentState('idle');
                }}
                className={`py-2.5 px-3 rounded-md text-[13px] font-semibold transition-all flex items-center justify-center gap-2 whitespace-nowrap shrink-0 ${
                  authTab === 'mpesa'
                    ? 'bg-[#D5AD55] text-[#101010] shadow-sm'
                    : 'text-[#E0E2EC] hover:text-white'
                }`}
              >
                <Smartphone className="w-4 h-4" />
                M-Pesa STK Push
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuthTab('voucher');
                  setPaymentState('idle');
                }}
                className={`py-2.5 px-3 rounded-md text-[13px] font-semibold transition-all flex items-center justify-center gap-2 whitespace-nowrap shrink-0 ${
                  authTab === 'voucher'
                    ? 'bg-[#D5AD55] text-[#101010] shadow-sm'
                    : 'text-[#E0E2EC] hover:text-white'
                }`}
              >
                <Ticket className="w-4 h-4" />
                Executive Voucher
              </button>
            </div>

            {/* Selected Package Summary Box */}
            <div className="p-4 rounded-xl bg-[#161616] border border-[#D5AD55]/25 space-y-2.5">
              <div className="flex items-center justify-between text-[12px] text-[#D1C5B2]">
                <span>Selected Tier</span>
                <span className="font-mono-tech text-[#E0E2EC]">{selectedSsid.ssid}</span>
              </div>
              <div className="flex items-baseline justify-between">
                <div>
                  <div className="font-display text-[16px] font-semibold text-white">
                    {selectedPlan.name}
                  </div>
                  <div className="text-[12px] text-[#9A8F7E]">
                    {selectedPlan.durationLabel} · {selectedPlan.downlinkMbps} Mbps Guaranteed
                  </div>
                </div>
                <KshCurrency amount={selectedPlan.priceKsh} size="md" highlightGold />
              </div>
            </div>

            {/* Authenticated Confirmation State */}
            {paymentState === 'authenticated' ? (
              <div className="p-5 rounded-2xl bg-[#161616] border border-[#22C55E]/40 space-y-4">
                <div className="flex items-start gap-3">
                  <CheckCircle2 className="w-6 h-6 text-[#4ADE80] shrink-0 mt-0.5" />
                  <div>
                    <h4 className="font-display text-[16px] font-semibold text-white">
                      Uplink Tunnel Provisioned
                    </h4>
                    <p className="text-[13px] text-[#D1C5B2] mt-1">
                      Your device has been authorized on <span className="font-mono-tech text-white">{selectedSsid.ssid}</span> ({selectedSsid.band}) with dedicated QoS priority.
                    </p>
                  </div>
                </div>

                <div className="pt-3 border-t border-white/10 grid grid-cols-2 gap-3 text-[12px]">
                  <div>
                    <span className="text-[#9A8F7E] block">Authorization Ref</span>
                    <span className="font-mono-tech font-semibold text-[#D5AD55]">
                      {activeReceipt}
                    </span>
                  </div>
                  <div>
                    <span className="text-[#9A8F7E] block">Allocated Downlink</span>
                    <span className="font-mono-tech font-semibold text-[#4ADE80]">
                      {selectedPlan.downlinkMbps}.0 Mbps
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setPaymentState('idle')}
                  className="w-full py-2.5 px-4 aura-btn-secondary text-[13px] font-semibold"
                >
                  Authenticate Additional Device
                </button>
              </div>
            ) : authTab === 'mpesa' ? (
              /* M-Pesa Express Form */
              <form onSubmit={triggerMpesaStkPush} className="space-y-4">
                <div className="space-y-1.5">
                  <label className="block text-[12px] font-semibold tracking-[0.04em] text-[#E0E2EC]">
                    M-PESA MOBILE NUMBER (SAFARICOM)
                  </label>
                  <input
                    type="tel"
                    value={phoneInput}
                    onChange={(e) => setPhoneInput(e.target.value)}
                    placeholder="0722 000 000 or +254 722 000 000"
                    className="w-full aura-input font-mono-tech text-[15px]"
                    required
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="block text-[12px] font-semibold tracking-[0.04em] text-[#E0E2EC]">
                    SUBSCRIBER / DELEGATION ALIAS
                  </label>
                  <input
                    type="text"
                    value={clientNameInput}
                    onChange={(e) => setClientNameInput(e.target.value)}
                    placeholder="e.g., Kamau N. · Executive Suite"
                    className="w-full aura-input text-[14px]"
                  />
                </div>

                <button
                  type="submit"
                  disabled={paymentState === 'stk-sent'}
                  className="w-full h-12 aura-btn-primary text-[15px] flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                >
                  {paymentState === 'stk-sent' ? (
                    <>
                      <RefreshCw className="w-4 h-4 animate-spin" />
                      Awaiting M-Pesa PIN on Handset...
                    </>
                  ) : (
                    <>
                      Pay KSh {selectedPlan.priceKsh.toLocaleString('en-KE')} & Connect Wi-Fi
                      <ArrowRight className="w-4 h-4" />
                    </>
                  )}
                </button>
              </form>
            ) : (
              /* Segmented Voucher Code Form */
              <form onSubmit={handleVoucherSubmit} className="space-y-4">
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="block text-[12px] font-semibold tracking-[0.04em] text-[#E0E2EC]">
                      12-CHARACTER ACCESS VOUCHER
                    </label>
                    <span className="text-[11px] text-[#D5AD55] font-mono-tech">
                      Auto-advancing
                    </span>
                  </div>

                  {/* Segmented Monospaced Input */}
                  <div className="grid grid-cols-3 gap-2.5">
                    {[0, 1, 2].map((idx) => (
                      <input
                        key={idx}
                        ref={segRefs[idx]}
                        type="text"
                        maxLength={4}
                        value={voucherSegments[idx as 0 | 1 | 2]}
                        onChange={(e) =>
                          handleSegmentChange(idx as 0 | 1 | 2, e.target.value)
                        }
                        onKeyDown={(e) =>
                          handleSegmentKeyDown(idx as 0 | 1 | 2, e)
                        }
                        placeholder="XXXX"
                        className="w-full aura-input text-center font-mono-tech text-[16px] font-semibold tracking-[0.18em] uppercase"
                      />
                    ))}
                  </div>
                </div>

                {voucherError && (
                  <div className="p-3 rounded-lg bg-[#EF4444]/12 border border-[#EF4444]/30 flex items-center gap-2 text-[12px] text-[#F87171]">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{voucherError}</span>
                  </div>
                )}

                {/* Quick Fill Active Vouchers */}
                {availableVouchers.length > 0 && (
                  <div className="space-y-1.5">
                    <span className="text-[11px] text-[#9A8F7E] block">
                      Click an active corporate voucher below to test auto-fill:
                    </span>
                    <div className="flex flex-wrap gap-2">
                      {availableVouchers.map((v) => (
                        <button
                          key={v.code}
                          type="button"
                          onClick={() => handlePresetVoucherFill(v.code)}
                          className="px-2.5 py-1 rounded bg-[#161616] border border-[#D5AD55]/30 hover:border-[#D5AD55] text-[12px] font-mono-tech text-[#F3C86D] transition-colors"
                        >
                          {v.code}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <button
                  type="submit"
                  className="w-full h-12 aura-btn-primary text-[15px] flex items-center justify-center gap-2 cursor-pointer"
                >
                  Validate Voucher & Authenticate
                  <ArrowRight className="w-4 h-4" />
                </button>
              </form>
            )}

            {/* Security & Institutional Trust Footer */}
            <div className="pt-4 border-t border-white/10 flex items-center justify-between text-[11px] text-[#9A8F7E]">
              <span className="inline-flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5 text-[#D5AD55]" />
                TLS 1.3 · Daraja 3.0 Encrypted
              </span>
              <span className="font-mono-tech">VLAN 240 · NBO-CORE</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
