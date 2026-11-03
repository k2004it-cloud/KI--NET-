/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import {
  Activity,
  CreditCard,
  Layers,
  Radio,
  Search,
  Shield,
  Smartphone,
  Users,
  Wifi,
  Zap,
  ArrowUpRight,
  XCircle,
} from 'lucide-react';
import {
  AccessPointNode,
  MpesaTransaction,
  NodeStatus,
  RadioBand,
  SubscriberSession,
  VoucherCodeRecord,
  WorkspaceTab,
} from './types/aura';
import {
  INITIAL_ACCESS_POINTS,
  INITIAL_MPESA_TRANSACTIONS,
  INITIAL_SUBSCRIBER_SESSIONS,
  INITIAL_VOUCHER_CODES,
  SPECTRUM_TELEMETRY_SERIES,
  SSID_NETWORK_OPTIONS,
  WIFI_TIER_PLANS,
} from './data/mockNetworkData';
import { KshCurrency } from './components/KshCurrency';
import { CaptivePortalView } from './components/CaptivePortalView';
import { MeshNodesView } from './components/MeshNodesView';
import { BillingVouchersView } from './components/BillingVouchersView';
import { DesignSystemShowcase } from './components/DesignSystemShowcase';

export default function App() {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('operations');
  const [nodes, setNodes] = useState<AccessPointNode[]>(INITIAL_ACCESS_POINTS);
  const [sessions, setSessions] = useState<SubscriberSession[]>(INITIAL_SUBSCRIBER_SESSIONS);
  const [transactions, setTransactions] = useState<MpesaTransaction[]>(INITIAL_MPESA_TRANSACTIONS);
  const [vouchers, setVouchers] = useState<VoucherCodeRecord[]>(INITIAL_VOUCHER_CODES);

  // Operations Console interactive filter state
  const [sessionSearch, setSessionSearch] = useState('');
  const [sessionBandFilter, setSessionBandFilter] = useState<'ALL' | RadioBand>('ALL');
  const [hoveredPointIndex, setHoveredPointIndex] = useState<number>(
    SPECTRUM_TELEMETRY_SERIES.length - 1
  );

  // Live aggregated metrics
  const onlineNodesCount = nodes.filter((n) => n.status === 'online').length;
  const totalDownlinkMbps = nodes.reduce((sum, n) => sum + n.throughputMbps, 0);
  const totalRevenueKsh =
    142800 +
    transactions
      .filter((t) => t.status === 'completed')
      .reduce((sum, t) => sum + t.amountKsh, 0);

  const filteredSessions = sessions.filter((s) => {
    const matchesBand = sessionBandFilter === 'ALL' || s.band === sessionBandFilter;
    const matchesQuery =
      s.clientAlias.toLowerCase().includes(sessionSearch.toLowerCase()) ||
      s.macAddress.toLowerCase().includes(sessionSearch.toLowerCase()) ||
      s.assignedIp.includes(sessionSearch) ||
      s.planName.toLowerCase().includes(sessionSearch.toLowerCase());
    return matchesBand && matchesQuery;
  });

  const handleCompleteCaptivePayment = (
    newTx: MpesaTransaction,
    newSession: SubscriberSession
  ) => {
    setTransactions((prev) => [newTx, ...prev]);
    setSessions((prev) => [newSession, ...prev]);
  };

  const handleRedeemVoucher = (
    code: string,
    newSession: SubscriberSession
  ): boolean => {
    setVouchers((prev) =>
      prev.map((v) =>
        v.code === code
          ? {
              ...v,
              usedDevices: v.usedDevices + 1,
              status: v.usedDevices + 1 >= v.maxDevices ? 'redeemed' : 'available',
            }
          : v
      )
    );
    setSessions((prev) => [newSession, ...prev]);
    return true;
  };

  const handleUpdateNodeStatus = (id: string, status: NodeStatus) => {
    setNodes((prev) =>
      prev.map((n) =>
        n.id === id
          ? {
              ...n,
              status,
              throughputMbps: status === 'online' ? 342.0 : 0.0,
              packetLossPct: status === 'online' ? 0.01 : 100.0,
            }
          : n
      )
    );
  };

  const handleUpdateNodePower = (
    id: string,
    txPowerDbm: number,
    band: RadioBand
  ) => {
    setNodes((prev) =>
      prev.map((n) => (n.id === id ? { ...n, txPowerDbm, band } : n))
    );
  };

  const handleProvisionNode = (newNode: AccessPointNode) => {
    setNodes((prev) => [newNode, ...prev]);
  };

  const handleTerminateSession = (sessionId: string) => {
    setSessions((prev) => prev.filter((s) => s.id !== sessionId));
  };

  const handleBoostSessionQos = (sessionId: string) => {
    setSessions((prev) =>
      prev.map((s) =>
        s.id === sessionId
          ? {
              ...s,
              downlinkMbps: Number((s.downlinkMbps * 1.25).toFixed(1)),
              status: 'active',
            }
          : s
      )
    );
  };

  const activePoint =
    SPECTRUM_TELEMETRY_SERIES[hoveredPointIndex] ||
    SPECTRUM_TELEMETRY_SERIES[SPECTRUM_TELEMETRY_SERIES.length - 1];

  return (
    <div className="min-h-screen flex flex-col bg-[#101010] text-[#E5E2E1]">
      {/* Top Bar Contract: 3-Zone Header */}
      <header className="sticky top-0 z-40 h-16 bg-[#101010]/95 backdrop-blur-md border-b border-[#D5AD55]/20 px-4 sm:px-8 flex items-center justify-between gap-8">
        {/* Zone 1: Single Text Wordmark */}
        <a
          href="#top"
          onClick={(e) => {
            e.preventDefault();
            setActiveTab('operations');
          }}
          className="font-display text-[18px] font-bold tracking-[-0.02em] text-[#D5AD55] whitespace-nowrap shrink-0"
        >
          Aura Executive Network
        </a>

        {/* Zone 2: 5 Single-Line Navigation Links */}
        <nav className="hidden md:flex items-center gap-6 text-[13px] font-medium text-[#E0E2EC]">
          <button
            type="button"
            onClick={() => setActiveTab('operations')}
            className={`py-1 transition-colors whitespace-nowrap shrink-0 border-b-2 ${
              activeTab === 'operations'
                ? 'border-[#D5AD55] text-white font-semibold'
                : 'border-transparent hover:text-white'
            }`}
          >
            Operations Console
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('captive-portal')}
            className={`py-1 transition-colors whitespace-nowrap shrink-0 border-b-2 ${
              activeTab === 'captive-portal'
                ? 'border-[#D5AD55] text-white font-semibold'
                : 'border-transparent hover:text-white'
            }`}
          >
            Captive Portal
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('mesh-nodes')}
            className={`py-1 transition-colors whitespace-nowrap shrink-0 border-b-2 ${
              activeTab === 'mesh-nodes'
                ? 'border-[#D5AD55] text-white font-semibold'
                : 'border-transparent hover:text-white'
            }`}
          >
            Mesh Nodes
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('billing-vouchers')}
            className={`py-1 transition-colors whitespace-nowrap shrink-0 border-b-2 ${
              activeTab === 'billing-vouchers'
                ? 'border-[#D5AD55] text-white font-semibold'
                : 'border-transparent hover:text-white'
            }`}
          >
            M-Pesa Ledger
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('design-system')}
            className={`py-1 transition-colors whitespace-nowrap shrink-0 border-b-2 ${
              activeTab === 'design-system'
                ? 'border-[#D5AD55] text-white font-semibold'
                : 'border-transparent hover:text-white'
            }`}
          >
            Design System
          </button>
        </nav>

        {/* Zone 3: 1 Primary Action */}
        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={() =>
              setActiveTab(
                activeTab === 'captive-portal' ? 'operations' : 'captive-portal'
              )
            }
            className="px-4 py-2 text-[12px] aura-btn-primary whitespace-nowrap shrink-0 cursor-pointer"
          >
            {activeTab === 'captive-portal'
              ? 'Return to NOC Console'
              : 'Launch Captive Portal'}
          </button>
        </div>
      </header>

      {/* Main Architectural Body: Fixed 280px Left Navigation on Desktop + Fluid Workspace */}
      <div className="flex-1 flex">
        {/* Left-Hand 280px Architectural Panel */}
        <aside className="hidden xl:flex w-[280px] shrink-0 flex-col justify-between bg-[#161616] border-r border-[#D5AD55]/20 p-6">
          <div className="space-y-8">
            {/* Cluster Identity */}
            <div className="p-4 rounded-xl bg-[#1C1C1C] border border-[#D5AD55]/20 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-semibold tracking-[0.06em] text-[#9A8F7E] uppercase">
                  CORE GATEWAY CLUSTER
                </span>
                <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[#22C55E]/12 border border-[#22C55E]/30 text-[#4ADE80]">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#4ADE80] animate-pulse" />
                  Mesh Online
                </span>
              </div>
              <div className="font-mono-tech text-[14px] font-semibold text-white">
                NBO-WESTLANDS-CORE
              </div>
              <div className="text-[12px] text-[#D1C5B2] font-mono-tech">
                10 Gbps Safaricom Fiber · BGP Active
              </div>
            </div>

            {/* Architectural Navigation */}
            <div className="space-y-1.5">
              <div className="px-3 pb-2 text-[10px] font-semibold tracking-[0.06em] text-[#9A8F7E] uppercase">
                NETWORK ARCHITECTURE
              </div>
              {[
                {
                  id: 'operations' as WorkspaceTab,
                  label: 'Live Telemetry & Sessions',
                  icon: Activity,
                  badge: `${sessions.length}`,
                },
                {
                  id: 'captive-portal' as WorkspaceTab,
                  label: 'Captive Portal Gateway',
                  icon: Smartphone,
                  badge: 'STK 3.0',
                },
                {
                  id: 'mesh-nodes' as WorkspaceTab,
                  label: 'Access Points & RF Mesh',
                  icon: Radio,
                  badge: `${onlineNodesCount}/${nodes.length}`,
                },
                {
                  id: 'billing-vouchers' as WorkspaceTab,
                  label: 'M-Pesa & Voucher Mint',
                  icon: CreditCard,
                  badge: 'KSh',
                },
                {
                  id: 'design-system' as WorkspaceTab,
                  label: 'Aura Design Specification',
                  icon: Layers,
                  badge: 'v2.4',
                },
              ].map((item) => {
                const Icon = item.icon;
                const isActive = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveTab(item.id)}
                    className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-lg text-[13px] font-medium transition-all cursor-pointer ${
                      isActive
                        ? 'bg-[#242424] text-[#D5AD55] border border-[#D5AD55]/45 shadow-sm'
                        : 'text-[#E0E2EC] hover:bg-[#1C1C1C] hover:text-white border border-transparent'
                    }`}
                  >
                    <span className="flex items-center gap-3 truncate">
                      <Icon
                        className={`w-4 h-4 shrink-0 ${
                          isActive ? 'text-[#D5AD55]' : 'text-[#9A8F7E]'
                        }`}
                      />
                      <span className="truncate">{item.label}</span>
                    </span>
                    <span className="font-mono-tech text-[11px] text-[#9A8F7E] ml-2">
                      {item.badge}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Spectrum Distribution Summary */}
            <div className="space-y-3 pt-4 border-t border-white/10">
              <span className="text-[10px] font-semibold tracking-[0.06em] text-[#9A8F7E] uppercase block">
                RF SPECTRUM UTILIZATION
              </span>
              <div className="space-y-2.5 text-[12px]">
                <div>
                  <div className="flex justify-between font-mono-tech mb-1">
                    <span className="text-[#E0E2EC]">6.0 GHz (160 MHz)</span>
                    <span className="text-[#D5AD55]">68%</span>
                  </div>
                  <div className="h-1.5 rounded-full bg-[#101010] overflow-hidden">
                    <div className="h-full w-[68%] bg-[#D5AD55] rounded-full" />
                  </div>
                </div>
                <div>
                  <div className="flex justify-between font-mono-tech mb-1">
                    <span className="text-[#E0E2EC]">5.8 GHz (80 MHz)</span>
                    <span className="text-[#4ADE80]">54%</span>
                  </div>
                  <div className="h-1.5 rounded-full bg-[#101010] overflow-hidden">
                    <div className="h-full w-[54%] bg-[#4ADE80] rounded-full" />
                  </div>
                </div>
                <div>
                  <div className="flex justify-between font-mono-tech mb-1">
                    <span className="text-[#E0E2EC]">2.4 GHz (40 MHz)</span>
                    <span className="text-[#E0E2EC]">29%</span>
                  </div>
                  <div className="h-1.5 rounded-full bg-[#101010] overflow-hidden">
                    <div className="h-full w-[29%] bg-[#9A8F7E] rounded-full" />
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Institutional Footer Info */}
          <div className="pt-6 border-t border-white/10 text-[11px] text-[#9A8F7E] space-y-1">
            <div className="font-semibold text-[#E0E2EC]">Aura Executive Network</div>
            <div>Carrier-Grade Captive & Mesh OS</div>
          </div>
        </aside>

        {/* Mobile Tab Switcher (<768px) */}
        <div className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-[#161616]/95 backdrop-blur-md border-t border-[#D5AD55]/25 px-2 py-1.5 flex items-center justify-around">
          {[
            { id: 'operations' as WorkspaceTab, label: 'NOC' },
            { id: 'captive-portal' as WorkspaceTab, label: 'Portal' },
            { id: 'mesh-nodes' as WorkspaceTab, label: 'Nodes' },
            { id: 'billing-vouchers' as WorkspaceTab, label: 'M-Pesa' },
            { id: 'design-system' as WorkspaceTab, label: 'Spec' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold whitespace-nowrap ${
                activeTab === t.id
                  ? 'bg-[#D5AD55] text-[#101010]'
                  : 'text-[#E0E2EC]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Primary Workspace Viewport */}
        <main className="flex-1 min-w-0 p-4 sm:p-8 lg:p-10 pb-20 md:pb-12 max-w-[1600px] mx-auto w-full">
          {activeTab === 'operations' && (
            <div className="space-y-10">
              {/* Top Executive Banner */}
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div>
                  <div className="text-[12px] font-medium text-[#D5AD55]">
                    Nairobi Westlands Executive Concourse · Carrier SLA 99.98%
                  </div>
                  <h1 className="font-display text-[28px] sm:text-[34px] font-bold tracking-[-0.02em] text-white mt-0.5">
                    Executive Network Operations Center
                  </h1>
                </div>

                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setActiveTab('billing-vouchers')}
                    className="px-4 py-2.5 aura-btn-secondary text-[13px] font-medium cursor-pointer"
                  >
                    Mint Access Voucher
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('captive-portal')}
                    className="px-4 py-2.5 aura-btn-primary text-[13px] flex items-center gap-1.5 cursor-pointer"
                  >
                    Test Captive Portal
                    <ArrowUpRight className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* 4 Telemetry Metric Widgets */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
                {/* Widget 1: Aggregate Downlink Throughput */}
                <div className="aura-surface-1 rounded-2xl p-6 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-semibold tracking-[0.06em] text-[#E0E2EC] uppercase">
                      AGGREGATE THROUGHPUT
                    </span>
                    <span className="font-mono-tech text-[11px] text-[#4ADE80]">
                      +14.2% vs 1h avg
                    </span>
                  </div>
                  <div className="font-display text-[28px] font-bold tracking-[-0.02em] tabular-nums text-white">
                    {totalDownlinkMbps.toFixed(1)}{' '}
                    <span className="text-[16px] font-semibold text-[#E0E2EC]">Mbps</span>
                  </div>
                  <div className="pt-2 border-t border-white/10 flex items-center justify-between text-[12px] text-[#D1C5B2]">
                    <span>Uplink Telemetry</span>
                    <span className="font-mono-tech text-[#4ADE80]">184.2 Mbps</span>
                  </div>
                </div>

                {/* Widget 2: 24h M-Pesa Captive Revenue */}
                <div className="aura-surface-1 rounded-2xl p-6 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-semibold tracking-[0.06em] text-[#E0E2EC] uppercase">
                      24H M-PESA SETTLEMENT
                    </span>
                    <span className="font-mono-tech text-[11px] text-[#D5AD55]">
                      Daraja 3.0 Live
                    </span>
                  </div>
                  <div>
                    <KshCurrency amount={totalRevenueKsh} size="lg" highlightGold />
                  </div>
                  <div className="pt-2 border-t border-white/10 flex items-center justify-between text-[12px] text-[#D1C5B2]">
                    <span>Confirmed STK Receipts</span>
                    <span className="font-mono-tech text-white">
                      {transactions.filter((t) => t.status === 'completed').length} Settled
                    </span>
                  </div>
                </div>

                {/* Widget 3: Active Concurrent Subscribers */}
                <div className="aura-surface-1 rounded-2xl p-6 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-semibold tracking-[0.06em] text-[#E0E2EC] uppercase">
                      AUTHENTICATED SESSIONS
                    </span>
                    <span className="font-mono-tech text-[11px] text-[#E0E2EC]">
                      WPA3 / OWE
                    </span>
                  </div>
                  <div className="font-display text-[28px] font-bold tracking-[-0.02em] tabular-nums text-white">
                    446{' '}
                    <span className="text-[15px] font-normal text-[#9A8F7E]">/ 820 cap</span>
                  </div>
                  <div className="pt-2 border-t border-white/10 flex items-center justify-between text-[12px] text-[#D1C5B2]">
                    <span>VIP Sovereign Suites</span>
                    <span className="font-mono-tech text-[#F3C86D]">68 Priority MACs</span>
                  </div>
                </div>

                {/* Widget 4: Mesh Radio Health */}
                <div className="aura-surface-1 rounded-2xl p-6 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-semibold tracking-[0.06em] text-[#E0E2EC] uppercase">
                      MESH RADIO HEALTH
                    </span>
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-[#22C55E]/12 border border-[#22C55E]/30 text-[#4ADE80]">
                      <span className="w-1.5 h-1.5 rounded-full bg-[#4ADE80] animate-pulse" />
                      Nominal
                    </span>
                  </div>
                  <div className="font-display text-[28px] font-bold tracking-[-0.02em] tabular-nums text-white">
                    {onlineNodesCount}{' '}
                    <span className="text-[16px] font-normal text-[#9A8F7E]">
                      of {nodes.length} APs Online
                    </span>
                  </div>
                  <div className="pt-2 border-t border-white/10 flex items-center justify-between text-[12px] text-[#D1C5B2]">
                    <span>Mean Jitter / Latency</span>
                    <span className="font-mono-tech text-[#4ADE80]">1.2 ms · 0.01% Loss</span>
                  </div>
                </div>
              </div>

              {/* Interactive Bandwidth & Spectrum Telemetry Chart + Quick Pricing Overview */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
                {/* 8-Column Real-Time Throughput Chart */}
                <div className="lg:col-span-8 aura-surface-1 rounded-2xl p-6 space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <span className="text-[10px] font-semibold tracking-[0.06em] text-[#9A8F7E] uppercase">
                        CARRIER UPLINK & DOWNLINK TELEMETRY (5.8 GHZ + 6.0 GHZ)
                      </span>
                      <h3 className="font-display text-[18px] font-semibold text-white mt-0.5">
                        Real-Time Multi-Band Throughput Curve
                      </h3>
                    </div>

                    {/* Hovered Data Readout */}
                    <div className="flex items-center gap-5 px-3.5 py-2 rounded-xl bg-[#161616] border border-[#D5AD55]/25 font-mono-tech text-[12px]">
                      <div>
                        <span className="text-[#9A8F7E] mr-1.5">Window:</span>
                        <span className="text-white">{activePoint.time} EAT</span>
                      </div>
                      <div>
                        <span className="text-[#9A8F7E] mr-1.5">Down:</span>
                        <span className="text-[#D5AD55] font-semibold">
                          {activePoint.downMbps} Mbps
                        </span>
                      </div>
                      <div>
                        <span className="text-[#9A8F7E] mr-1.5">Up:</span>
                        <span className="text-[#4ADE80] font-semibold">
                          {activePoint.upMbps} Mbps
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Interactive SVG Area Chart */}
                  <div className="relative h-56 w-full pt-4">
                    <svg
                      viewBox="0 0 720 200"
                      className="w-full h-full overflow-visible"
                      aria-label="Network Throughput Telemetry Chart"
                    >
                      <defs>
                        <linearGradient id="goldAreaGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#D5AD55" stopOpacity="0.32" />
                          <stop offset="100%" stopColor="#D5AD55" stopOpacity="0.0" />
                        </linearGradient>
                        <linearGradient id="greenAreaGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#22C55E" stopOpacity="0.22" />
                          <stop offset="100%" stopColor="#22C55E" stopOpacity="0.0" />
                        </linearGradient>
                      </defs>

                      {/* Horizontal Grid Lines */}
                      {[30, 80, 130, 180].map((y, idx) => (
                        <g key={y}>
                          <line
                            x1="0"
                            y1={y}
                            x2="720"
                            y2={y}
                            stroke="rgba(255,255,255,0.06)"
                            strokeDasharray="4 4"
                          />
                          <text
                            x="0"
                            y={y - 6}
                            fill="#9A8F7E"
                            fontSize="10"
                            fontFamily="JetBrains Mono, monospace"
                          >
                            {500 - idx * 125} Mbps
                          </text>
                        </g>
                      ))}

                      {/* Downlink Gold Polygon & Polyline */}
                      <polygon
                        fill="url(#goldAreaGrad)"
                        points={`0,180 ${SPECTRUM_TELEMETRY_SERIES.map((pt, i) => {
                          const x = (i / (SPECTRUM_TELEMETRY_SERIES.length - 1)) * 700 + 10;
                          const y = 180 - (pt.downMbps / 550) * 150;
                          return `${x},${y}`;
                        }).join(' ')} 710,180`}
                      />
                      <polyline
                        fill="none"
                        stroke="#D5AD55"
                        strokeWidth="2.5"
                        points={SPECTRUM_TELEMETRY_SERIES.map((pt, i) => {
                          const x = (i / (SPECTRUM_TELEMETRY_SERIES.length - 1)) * 700 + 10;
                          const y = 180 - (pt.downMbps / 550) * 150;
                          return `${x},${y}`;
                        }).join(' ')}
                      />

                      {/* Uplink Emerald Polygon & Polyline */}
                      <polygon
                        fill="url(#greenAreaGrad)"
                        points={`0,180 ${SPECTRUM_TELEMETRY_SERIES.map((pt, i) => {
                          const x = (i / (SPECTRUM_TELEMETRY_SERIES.length - 1)) * 700 + 10;
                          const y = 180 - (pt.upMbps / 550) * 150;
                          return `${x},${y}`;
                        }).join(' ')} 710,180`}
                      />
                      <polyline
                        fill="none"
                        stroke="#22C55E"
                        strokeWidth="2"
                        points={SPECTRUM_TELEMETRY_SERIES.map((pt, i) => {
                          const x = (i / (SPECTRUM_TELEMETRY_SERIES.length - 1)) * 700 + 10;
                          const y = 180 - (pt.upMbps / 550) * 150;
                          return `${x},${y}`;
                        }).join(' ')}
                      />

                      {/* Interactive Hover Nodes */}
                      {SPECTRUM_TELEMETRY_SERIES.map((pt, i) => {
                        const x = (i / (SPECTRUM_TELEMETRY_SERIES.length - 1)) * 700 + 10;
                        const yDown = 180 - (pt.downMbps / 550) * 150;
                        const isHovered = i === hoveredPointIndex;
                        return (
                          <g
                            key={pt.time}
                            className="cursor-pointer"
                            onMouseEnter={() => setHoveredPointIndex(i)}
                            onClick={() => setHoveredPointIndex(i)}
                          >
                            <rect
                              x={x - 25}
                              y="0"
                              width="50"
                              height="195"
                              fill="transparent"
                            />
                            {isHovered && (
                              <line
                                x1={x}
                                y1="15"
                                x2={x}
                                y2="180"
                                stroke="rgba(213, 173, 85, 0.5)"
                                strokeWidth="1"
                              />
                            )}
                            <circle
                              cx={x}
                              cy={yDown}
                              r={isHovered ? 5 : 3}
                              fill={isHovered ? '#F3C86D' : '#101010'}
                              stroke="#D5AD55"
                              strokeWidth="2"
                            />
                            <text
                              x={x}
                              y="196"
                              textAnchor="middle"
                              fill={isHovered ? '#D5AD55' : '#9A8F7E'}
                              fontSize="10"
                              fontFamily="JetBrains Mono, monospace"
                            >
                              {pt.time}
                            </text>
                          </g>
                        );
                      })}
                    </svg>
                  </div>
                </div>

                {/* 4-Column Captive Tier Rate Summary */}
                <div className="lg:col-span-4 aura-surface-1 rounded-2xl p-6 flex flex-col justify-between space-y-5">
                  <div className="space-y-4">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-semibold tracking-[0.06em] text-[#D5AD55] uppercase">
                        CAPTIVE PORTAL TARIFFS
                      </span>
                      <span className="text-[11px] font-mono-tech text-[#9A8F7E]">
                        KSh / M-Pesa
                      </span>
                    </div>
                    <h3 className="font-display text-[18px] font-semibold text-white">
                      Active Bandwidth Tiers
                    </h3>

                    <div className="space-y-2.5">
                      {WIFI_TIER_PLANS.map((tier) => (
                        <div
                          key={tier.id}
                          onClick={() => setActiveTab('captive-portal')}
                          className="p-3 rounded-xl bg-[#161616] border border-[#D5AD55]/20 hover:border-[#D5AD55]/50 transition-all cursor-pointer flex items-center justify-between"
                        >
                          <div>
                            <div className="font-display text-[14px] font-semibold text-white">
                              {tier.name}
                            </div>
                            <div className="font-mono-tech text-[11px] text-[#9A8F7E]">
                              {tier.durationLabel} · {tier.downlinkMbps} Mbps · {tier.frequencyPriority}
                            </div>
                          </div>
                          <KshCurrency amount={tier.priceKsh} size="sm" highlightGold={tier.isVip} />
                        </div>
                      ))}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => setActiveTab('captive-portal')}
                    className="w-full py-2.5 px-4 aura-btn-secondary text-[13px] font-semibold cursor-pointer"
                  >
                    Open Interactive Captive Portal
                  </button>
                </div>
              </div>

              {/* Active Subscriber Sessions Data Grid */}
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <h3 className="font-display text-[20px] font-semibold text-white">
                      Authenticated Subscriber Sessions
                    </h3>
                    <p className="text-[13px] text-[#D1C5B2]">
                      Live RADIUS & M-Pesa captive leases with per-MAC throughput and signal telemetry.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    <div className="relative min-w-[240px]">
                      <Search className="w-4 h-4 text-[#9A8F7E] absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={sessionSearch}
                        onChange={(e) => setSessionSearch(e.target.value)}
                        placeholder="Search client alias, MAC, or IP..."
                        className="w-full aura-input pl-10 text-[13px] h-10"
                      />
                    </div>

                    <div className="flex items-center gap-1 p-1 bg-[#161616] border border-[#D5AD55]/20 rounded-lg">
                      {(['ALL', '6.0 GHz', '5.8 GHz'] as const).map((band) => (
                        <button
                          key={band}
                          type="button"
                          onClick={() => setSessionBandFilter(band)}
                          className={`px-3 py-1 rounded-md text-[12px] font-mono-tech font-semibold transition-colors whitespace-nowrap shrink-0 ${
                            sessionBandFilter === band
                              ? 'bg-[#D5AD55] text-[#101010]'
                              : 'text-[#E0E2EC] hover:text-white'
                          }`}
                        >
                          {band}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="aura-surface-1 rounded-2xl overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-[#D5AD55]/20 bg-[#161616] text-[11px] font-semibold tracking-[0.06em] text-[#9A8F7E] uppercase">
                          <th className="py-3.5 px-4">Subscriber / Device</th>
                          <th className="py-3.5 px-4">MAC & Assigned IP</th>
                          <th className="py-3.5 px-4">AP Radio & Band</th>
                          <th className="py-3.5 px-4">Tier & Auth</th>
                          <th className="py-3.5 px-4 text-right">Downlink</th>
                          <th className="py-3.5 px-4 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/8 text-[13px]">
                        {filteredSessions.map((sess) => (
                          <tr key={sess.id} className="hover:bg-[#201F1F] transition-colors">
                            <td className="py-3.5 px-4">
                              <div className="font-medium text-white">{sess.clientAlias}</div>
                              <div className="text-[12px] text-[#9A8F7E]">{sess.deviceModel}</div>
                            </td>
                            <td className="py-3.5 px-4 font-mono-tech text-[12px]">
                              <div className="text-[#E0E2EC]">{sess.macAddress}</div>
                              <div className="text-[#9A8F7E]">{sess.assignedIp}</div>
                            </td>
                            <td className="py-3.5 px-4 font-mono-tech text-[12px]">
                              <div className="text-white">{sess.apHostname}</div>
                              <div className="text-[#D5AD55]">
                                {sess.band} · {sess.signalDbm} dBm
                              </div>
                            </td>
                            <td className="py-3.5 px-4">
                              <div className="text-[#E0E2EC] font-medium">{sess.planName}</div>
                              <div className="text-[11px] text-[#9A8F7E]">
                                {sess.authMethod} · {sess.dataUsedGb} GB used
                              </div>
                            </td>
                            <td className="py-3.5 px-4 text-right font-mono-tech font-semibold text-[#4ADE80]">
                              {sess.downlinkMbps.toFixed(1)} Mbps
                            </td>
                            <td className="py-3.5 px-4 text-right">
                              <div className="inline-flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => handleBoostSessionQos(sess.id)}
                                  className="px-2.5 py-1 rounded bg-[#161616] border border-[#D5AD55]/30 hover:border-[#D5AD55] text-[11px] font-medium text-[#F3C86D] transition-colors cursor-pointer"
                                  title="Allocate +25% burst QoS bandwidth"
                                >
                                  Boost QoS
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleTerminateSession(sess.id)}
                                  className="px-2.5 py-1 rounded bg-[#EF4444]/10 border border-[#EF4444]/30 hover:bg-[#EF4444]/20 text-[11px] font-medium text-[#F87171] transition-colors cursor-pointer"
                                  title="Deauthenticate MAC session"
                                >
                                  Disconnect
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'captive-portal' && (
            <CaptivePortalView
              plans={WIFI_TIER_PLANS}
              ssidOptions={SSID_NETWORK_OPTIONS}
              vouchers={vouchers}
              onCompletePayment={handleCompleteCaptivePayment}
              onRedeemVoucher={handleRedeemVoucher}
            />
          )}

          {activeTab === 'mesh-nodes' && (
            <MeshNodesView
              nodes={nodes}
              onUpdateNodeStatus={handleUpdateNodeStatus}
              onUpdateNodePower={handleUpdateNodePower}
              onProvisionNode={handleProvisionNode}
            />
          )}

          {activeTab === 'billing-vouchers' && (
            <BillingVouchersView
              transactions={transactions}
              vouchers={vouchers}
              plans={WIFI_TIER_PLANS}
              onCreateVoucher={(v) => setVouchers((prev) => [v, ...prev])}
            />
          )}

          {activeTab === 'design-system' && <DesignSystemShowcase />}
        </main>
      </div>
    </div>
  );
}
