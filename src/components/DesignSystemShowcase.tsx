import React, { useState } from 'react';
import { Check, Copy, Layers, Palette, Type, ShieldCheck } from 'lucide-react';
import { KshCurrency } from './KshCurrency';

interface ColorTokenItem {
  name: string;
  token: string;
  hex: string;
  role: string;
}

const COLOR_TOKENS: ColorTokenItem[] = [
  {
    name: 'Primary Bullion Gold',
    token: 'primary-container / #D5AD55',
    hex: '#D5AD55',
    role: 'High-intent CTAs, active gateway connections, VIP plan selections, major financial totals',
  },
  {
    name: 'Primary Fixed Bright',
    token: 'primary / #F3C86D',
    hex: '#F3C86D',
    role: 'Ambient highlights, active token accents, hover luminance',
  },
  {
    name: 'Secondary Sterling Silver',
    token: 'secondary-fixed / #E0E2EC',
    hex: '#E0E2EC',
    role: 'Secondary structural typography, neutral telemetry indicators, hardware specs',
  },
  {
    name: 'Tertiary Operational Emerald',
    token: 'tertiary / #22C55E',
    hex: '#22C55E',
    role: 'Live node health, active uplink bandwidth, completed M-Pesa payment confirmations',
  },
  {
    name: 'Critical Alert Red',
    token: 'error / #EF4444',
    hex: '#EF4444',
    role: 'Node dropouts, unauthorized rogue APs, packet degradation, overdue billing notices',
  },
  {
    name: 'Ground Floor Canvas',
    token: 'base-canvas / #101010',
    hex: '#101010',
    role: 'Pure matte obsidian base canvas with 6x6px tactile carbon micro-grid',
  },
  {
    name: 'Recessed Input Track',
    token: 'surface-recessed / #161616',
    hex: '#161616',
    role: 'Form inputs, segmented voucher slots, recessed control tracks',
  },
  {
    name: 'Surface Level 1',
    token: 'surface-tier-1 / #1C1C1C',
    hex: '#1C1C1C',
    role: 'Base container for data grids, operational summaries, and pricing tier cards',
  },
  {
    name: 'Surface Level 2',
    token: 'surface-tier-2 / #242424',
    hex: '#242424',
    role: 'Activated cards, hover-state items, contextual sub-menus',
  },
  {
    name: 'Surface Level 3 Overlay',
    token: 'surface-tier-3 / #2A2A2A',
    hex: '#2A2A2A',
    role: 'Modals, captive portal payment confirmation sheets, floating popovers',
  },
];

export const DesignSystemShowcase: React.FC = () => {
  const [copiedHex, setCopiedHex] = useState<string | null>(null);
  const [demoRadio, setDemoRadio] = useState<'6g' | '5g'>('6g');

  const handleCopy = (hex: string) => {
    navigator.clipboard?.writeText(hex);
    setCopiedHex(hex);
    setTimeout(() => setCopiedHex(null), 1600);
  };

  return (
    <div className="space-y-10">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-[#D5AD55]/20">
        <div>
          <h2 className="font-display text-[24px] font-semibold tracking-[-0.01em] text-white">
            Aura Executive Network Design System
          </h2>
          <p className="text-[14px] text-[#D1C5B2] mt-1">
            Interactive token specification, tonal obsidian surface architecture, and executive telecommunications component library.
          </p>
        </div>
        <div className="text-[12px] font-mono-tech text-[#D5AD55]">
          Token Roundness: 2 (0.5rem / 1rem / 1.5rem)
        </div>
      </div>

      {/* 1. Color Palette Architecture */}
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="font-display text-[18px] font-semibold text-white flex items-center gap-2">
            <Palette className="w-4 h-4 text-[#D5AD55]" />
            01. Palette Architecture & Surface Tokens
          </h3>
          <span className="text-[12px] text-[#9A8F7E]">Click any swatch to copy HEX</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
          {COLOR_TOKENS.map((item) => (
            <button
              key={item.name}
              type="button"
              onClick={() => handleCopy(item.hex)}
              className="aura-surface-1 rounded-xl p-4 text-left hover:border-[#D5AD55]/50 transition-all group flex flex-col justify-between"
            >
              <div>
                <div
                  className="w-full h-14 rounded-lg border border-white/15 mb-3 flex items-end justify-end p-2"
                  style={{ backgroundColor: item.hex }}
                >
                  <span className="px-2 py-0.5 rounded text-[10px] font-mono-tech bg-black/70 text-white backdrop-blur-xs">
                    {copiedHex === item.hex ? 'COPIED' : item.hex}
                  </span>
                </div>
                <div className="font-display text-[14px] font-semibold text-white">
                  {item.name}
                </div>
                <div className="font-mono-tech text-[11px] text-[#D5AD55] mt-0.5">
                  {item.token}
                </div>
              </div>
              <p className="text-[12px] text-[#D1C5B2] mt-2.5 leading-snug">
                {item.role}
              </p>
            </button>
          ))}
        </div>
      </section>

      {/* 2. Surface Elevation Hierarchy */}
      <section className="space-y-4">
        <h3 className="font-display text-[18px] font-semibold text-white flex items-center gap-2">
          <Layers className="w-4 h-4 text-[#D5AD55]" />
          02. Tonal Surface Elevation & Hairline Gold Depth
        </h3>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-5">
          <div className="p-6 rounded-2xl bg-[#101010] border border-white/10 space-y-2">
            <span className="font-mono-tech text-[11px] text-[#9A8F7E]">GROUND FLOOR · #101010</span>
            <h4 className="font-display text-[16px] font-semibold text-white">
              Base Carbon Mesh
            </h4>
            <p className="text-[12px] text-[#D1C5B2]">
              Underpinned with a 6px × 6px radial micro-grid tactile carbon overlay.
            </p>
          </div>

          <div className="p-6 rounded-2xl aura-surface-1 space-y-2">
            <span className="font-mono-tech text-[11px] text-[#D5AD55]">LEVEL 1 · #1C1C1C</span>
            <h4 className="font-display text-[16px] font-semibold text-white">
              Card / Container Tier 1
            </h4>
            <p className="text-[12px] text-[#D1C5B2]">
              Continuous 1px stroke of rgba(213, 173, 85, 0.20) with diffuse shadow.
            </p>
          </div>

          <div className="p-6 rounded-2xl aura-surface-2 space-y-2">
            <span className="font-mono-tech text-[11px] text-[#D5AD55]">LEVEL 2 · #242424</span>
            <h4 className="font-display text-[16px] font-semibold text-white">
              Interactive / Activated
            </h4>
            <p className="text-[12px] text-[#D1C5B2]">
              Border elevates to rgba(213, 173, 85, 0.40) for active selection cards.
            </p>
          </div>

          <div className="p-6 rounded-2xl aura-surface-3 space-y-2">
            <span className="font-mono-tech text-[11px] text-[#F3C86D]">LEVEL 3 · #2A2A2A</span>
            <h4 className="font-display text-[16px] font-semibold text-white">
              High-Order Overlay
            </h4>
            <p className="text-[12px] text-[#D1C5B2]">
              Outlined with rgba(213, 173, 85, 0.50) plus subtle back-surface gold halo.
            </p>
          </div>
        </div>
      </section>

      {/* 3. Typography & Financial Formatting */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        <div className="lg:col-span-7 aura-surface-1 rounded-2xl p-6 space-y-5">
          <h3 className="font-display text-[18px] font-semibold text-white flex items-center gap-2">
            <Type className="w-4 h-4 text-[#D5AD55]" />
            03. Typographic Scale (Plus Jakarta Sans & Inter)
          </h3>

          <div className="space-y-4 divide-y divide-white/10">
            <div className="pt-2 flex flex-wrap items-baseline justify-between gap-4">
              <span className="font-mono-tech text-[11px] text-[#9A8F7E] w-36 shrink-0">
                display-lg (48px/700)
              </span>
              <span className="font-display text-[34px] sm:text-[42px] font-bold tracking-[-0.02em] text-white">
                Executive Mesh
              </span>
            </div>

            <div className="pt-4 flex flex-wrap items-baseline justify-between gap-4">
              <span className="font-mono-tech text-[11px] text-[#9A8F7E] w-36 shrink-0">
                headline-lg (32px/600)
              </span>
              <span className="font-display text-[26px] sm:text-[32px] font-semibold tracking-[-0.015em] text-white">
                Carrier Telemetry
              </span>
            </div>

            <div className="pt-4 flex flex-wrap items-baseline justify-between gap-4">
              <span className="font-mono-tech text-[11px] text-[#9A8F7E] w-36 shrink-0">
                metric-display (28px/700)
              </span>
              <div className="flex items-center gap-6">
                <KshCurrency amount={148500} size="lg" highlightGold />
                <span className="font-display text-[28px] font-bold tracking-[-0.02em] tabular-nums text-[#4ADE80]">
                  452.8 Mbps
                </span>
              </div>
            </div>

            <div className="pt-4 flex flex-wrap items-baseline justify-between gap-4">
              <span className="font-mono-tech text-[11px] text-[#9A8F7E] w-36 shrink-0">
                body-md / technical
              </span>
              <span className="text-[14px] text-[#E5E2E1] font-mono-tech">
                5.8 GHz · BSSID D4:6A:91:8E:10:A1 · 10.240.12.101/24
              </span>
            </div>
          </div>
        </div>

        {/* 4. Interactive Component Primitives */}
        <div className="lg:col-span-5 aura-surface-1 rounded-2xl p-6 space-y-5">
          <h3 className="font-display text-[18px] font-semibold text-white flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[#D5AD55]" />
            04. Component Primitives & Status Pills
          </h3>

          {/* Buttons */}
          <div className="space-y-2">
            <span className="text-[11px] font-semibold tracking-[0.06em] text-[#9A8F7E] uppercase">
              Action Hierarchy
            </span>
            <div className="flex flex-wrap items-center gap-3">
              <button type="button" className="px-4 py-2.5 aura-btn-primary text-[13px]">
                Connect Wi-Fi
              </button>
              <button type="button" className="px-4 py-2.5 aura-btn-secondary text-[13px] font-medium">
                Manage Router
              </button>
              <button type="button" className="px-4 py-2.5 aura-btn-ghost text-[13px] font-medium">
                Plan Details
              </button>
            </div>
          </div>

          {/* Status Indicator Pills (Pill Exception 9999px) */}
          <div className="space-y-2 pt-2">
            <span className="text-[11px] font-semibold tracking-[0.06em] text-[#9A8F7E] uppercase">
              Status Pill Exceptions (9999px)
            </span>
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-[12px] font-semibold bg-[#22C55E]/12 border border-[#22C55E]/30 text-[#4ADE80]">
                <span className="w-1.5 h-1.5 rounded-full bg-[#4ADE80] animate-pulse" />
                Mesh Online
              </span>
              <span className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-[12px] font-semibold bg-[#D5AD55]/12 border border-[#D5AD55]/35 text-[#D5AD55]">
                Pending Payment
              </span>
              <span className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-[12px] font-semibold bg-[#EF4444]/12 border border-[#EF4444]/30 text-[#F87171]">
                Rogue AP Alert
              </span>
            </div>
          </div>

          {/* Custom Radio Group Demo */}
          <div className="space-y-2 pt-2">
            <span className="text-[11px] font-semibold tracking-[0.06em] text-[#9A8F7E] uppercase">
              Hardware Radio Selector
            </span>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setDemoRadio('6g')}
                className={`p-3 rounded-lg flex items-center gap-2.5 text-left transition-all ${
                  demoRadio === '6g'
                    ? 'bg-[#242424] border border-[#D5AD55]'
                    : 'bg-[#161616] border border-white/10'
                }`}
              >
                <span className="w-4 h-4 rounded-full border border-[#D5AD55] flex items-center justify-center">
                  {demoRadio === '6g' && <span className="w-2 h-2 rounded-full bg-[#D5AD55]" />}
                </span>
                <span className="font-mono-tech text-[12px] text-white">6.0 GHz Band</span>
              </button>
              <button
                type="button"
                onClick={() => setDemoRadio('5g')}
                className={`p-3 rounded-lg flex items-center gap-2.5 text-left transition-all ${
                  demoRadio === '5g'
                    ? 'bg-[#242424] border border-[#D5AD55]'
                    : 'bg-[#161616] border border-white/10'
                }`}
              >
                <span className="w-4 h-4 rounded-full border border-[#D5AD55] flex items-center justify-center">
                  {demoRadio === '5g' && <span className="w-2 h-2 rounded-full bg-[#D5AD55]" />}
                </span>
                <span className="font-mono-tech text-[12px] text-white">5.8 GHz Band</span>
              </button>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
