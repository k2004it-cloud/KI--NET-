import React, { useState } from 'react';
import {
  Check,
  Copy,
  Download,
  KeyRound,
  Plus,
  Search,
  Ticket,
} from 'lucide-react';
import {
  MpesaTransaction,
  PaymentStatus,
  VoucherCodeRecord,
  WifiTierPlan,
} from '../types/aura';
import { KshCurrency } from './KshCurrency';

interface BillingVouchersViewProps {
  transactions: MpesaTransaction[];
  vouchers: VoucherCodeRecord[];
  plans: WifiTierPlan[];
  onCreateVoucher: (voucher: VoucherCodeRecord) => void;
}

export const BillingVouchersView: React.FC<BillingVouchersViewProps> = ({
  transactions,
  vouchers,
  plans,
  onCreateVoucher,
}) => {
  const [statusFilter, setStatusFilter] = useState<'ALL' | PaymentStatus>('ALL');
  const [txSearch, setTxSearch] = useState('');
  const [selectedPlanForVoucher, setSelectedPlanForVoucher] = useState<string>(plans[1].id);
  const [copiedVoucher, setCopiedVoucher] = useState<string | null>(null);

  const filteredTransactions = transactions.filter((tx) => {
    const matchesStatus = statusFilter === 'ALL' || tx.status === statusFilter;
    const matchesSearch =
      tx.receiptCode.toLowerCase().includes(txSearch.toLowerCase()) ||
      tx.subscriberName.toLowerCase().includes(txSearch.toLowerCase()) ||
      tx.phoneNumber.includes(txSearch);
    return matchesStatus && matchesSearch;
  });

  const totalSettledKsh = transactions
    .filter((t) => t.status === 'completed')
    .reduce((acc, item) => acc + item.amountKsh, 0);

  const handleMintVoucher = () => {
    const plan = plans.find((p) => p.id === selectedPlanForVoucher) || plans[1];
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const seg = () =>
      Array.from({ length: 4 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
    const prefix = plan.isVip ? 'AURA' : 'EXEC';
    const newCode = `${prefix}-${seg()}-${seg()}`;

    const newVoucher: VoucherCodeRecord = {
      code: newCode,
      planId: plan.id,
      planName: plan.name,
      valueKsh: plan.priceKsh,
      durationLabel: plan.durationLabel,
      maxDevices: plan.deviceLimit,
      usedDevices: 0,
      createdAt: '2026-11-02 20:57',
      expiresAt: '2026-11-09 20:57',
      status: 'available',
    };

    onCreateVoucher(newVoucher);
  };

  const handleExportCsv = () => {
    const headers = ['Receipt,Subscriber,Phone,Plan,Amount_KSh,Status,Timestamp'];
    const rows = filteredTransactions.map(
      (t) =>
        `${t.receiptCode},"${t.subscriberName}",${t.phoneNumber},"${t.planName}",${t.amountKsh},${t.status},${t.timestamp}`
    );
    const csv = [...headers, ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'aura-mpesa-settlement-ledger.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-[#D5AD55]/20">
        <div>
          <h2 className="font-display text-[24px] font-semibold tracking-[-0.01em] text-white">
            M-Pesa Daraja Ledger & Executive Vouchers
          </h2>
          <p className="text-[14px] text-[#D1C5B2] mt-1">
            Real-time Kenyan Shilling (KSh) fiscal settlement audit and cryptographic access voucher minting.
          </p>
        </div>

        <div className="flex items-center gap-4">
          <div className="px-4 py-2 rounded-xl bg-[#161616] border border-[#D5AD55]/30 flex items-center gap-3">
            <span className="text-[11px] font-semibold tracking-[0.06em] text-[#E0E2EC] uppercase">
              Settled Volume
            </span>
            <KshCurrency amount={totalSettledKsh} size="md" highlightGold />
          </div>
          <button
            type="button"
            onClick={handleExportCsv}
            className="px-4 py-2.5 aura-btn-secondary text-[13px] font-medium flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-4 h-4 text-[#D5AD55]" />
            Export Ledger CSV
          </button>
        </div>
      </div>

      {/* Grid: Left 7 cols M-Pesa Ledger, Right 5 cols Executive Voucher Mint */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* M-Pesa Settlement Table */}
        <div className="lg:col-span-7 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="w-4 h-4 text-[#9A8F7E] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={txSearch}
                onChange={(e) => setTxSearch(e.target.value)}
                placeholder="Search M-Pesa receipt (e.g. SGK94X82QM) or phone..."
                className="w-full aura-input pl-10 text-[13px] h-10"
              />
            </div>

            <div className="flex items-center gap-1 p-1 bg-[#161616] border border-[#D5AD55]/20 rounded-lg">
              {(['ALL', 'completed', 'processing', 'failed'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`px-3 py-1 rounded-md text-[12px] font-semibold capitalize transition-colors whitespace-nowrap shrink-0 ${
                    statusFilter === st
                      ? 'bg-[#D5AD55] text-[#101010]'
                      : 'text-[#E0E2EC] hover:text-white'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
          </div>

          <div className="aura-surface-1 rounded-2xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#D5AD55]/20 bg-[#161616] text-[11px] font-semibold tracking-[0.06em] text-[#9A8F7E] uppercase">
                    <th className="py-3.5 px-4">M-Pesa Receipt</th>
                    <th className="py-3.5 px-4">Subscriber & Handset</th>
                    <th className="py-3.5 px-4">Tier Package</th>
                    <th className="py-3.5 px-4 text-right">Amount</th>
                    <th className="py-3.5 px-4 text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/8 text-[13px]">
                  {filteredTransactions.map((tx) => (
                    <tr key={tx.id} className="hover:bg-[#201F1F] transition-colors">
                      <td className="py-3.5 px-4">
                        <div className="font-mono-tech font-semibold text-[#F3C86D]">
                          {tx.receiptCode}
                        </div>
                        <div className="font-mono-tech text-[11px] text-[#9A8F7E]">
                          {tx.timestamp}
                        </div>
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="font-medium text-white">{tx.subscriberName}</div>
                        <div className="font-mono-tech text-[12px] text-[#D1C5B2]">
                          {tx.phoneNumber}
                        </div>
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="text-[#E0E2EC]">{tx.planName}</div>
                        <div className="text-[11px] text-[#9A8F7E]">{tx.apZone}</div>
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        <KshCurrency amount={tx.amountKsh} size="sm" />
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        {tx.status === 'completed' ? (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[#22C55E]/12 border border-[#22C55E]/30 text-[#4ADE80]">
                            <span className="w-1.5 h-1.5 rounded-full bg-[#4ADE80]" />
                            Completed
                          </span>
                        ) : tx.status === 'processing' ? (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[#D5AD55]/12 border border-[#D5AD55]/35 text-[#D5AD55]">
                            Processing
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[#EF4444]/12 border border-[#EF4444]/30 text-[#F87171]">
                            Failed
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Right 5 Cols: Executive Voucher Generator & Active Batch */}
        <div className="lg:col-span-5 space-y-6">
          <div className="aura-surface-2 rounded-2xl p-6 space-y-5">
            <div>
              <span className="text-[11px] font-semibold tracking-[0.06em] text-[#D5AD55] uppercase">
                Cryptographic Voucher Mint
              </span>
              <h3 className="font-display text-[18px] font-semibold text-white mt-0.5">
                Issue Segmented Access Voucher
              </h3>
              <p className="text-[12px] text-[#D1C5B2] mt-1">
                Generated 12-character codes are immediately valid in the Captive Portal gateway.
              </p>
            </div>

            <div className="space-y-3">
              <label className="block text-[12px] font-semibold text-[#E0E2EC]">
                ASSIGN BANDWIDTH PACKAGE
              </label>
              <select
                value={selectedPlanForVoucher}
                onChange={(e) => setSelectedPlanForVoucher(e.target.value)}
                className="w-full aura-input text-[14px]"
              >
                {plans.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} — KSh {p.priceKsh.toLocaleString('en-KE')} ({p.durationLabel})
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={handleMintVoucher}
                className="w-full h-11 aura-btn-primary text-[14px] flex items-center justify-center gap-2 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                Mint Executive Voucher Code
              </button>
            </div>
          </div>

          {/* Active Vouchers List */}
          <div className="aura-surface-1 rounded-2xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h4 className="font-display text-[16px] font-semibold text-white">
                Issued Corporate Vouchers
              </h4>
              <span className="text-[12px] font-mono-tech text-[#9A8F7E]">
                {vouchers.length} Total
              </span>
            </div>

            <div className="space-y-3">
              {vouchers.map((v) => (
                <div
                  key={v.code}
                  className="p-3.5 rounded-xl bg-[#161616] border border-[#D5AD55]/20 flex items-center justify-between gap-3"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono-tech text-[14px] font-semibold text-[#F3C86D] tracking-wider">
                        {v.code}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard?.writeText(v.code);
                          setCopiedVoucher(v.code);
                          setTimeout(() => setCopiedVoucher(null), 1500);
                        }}
                        className="text-[#9A8F7E] hover:text-white transition-colors"
                        title="Copy voucher code"
                      >
                        {copiedVoucher === v.code ? (
                          <Check className="w-3.5 h-3.5 text-[#4ADE80]" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                    <div className="text-[12px] text-[#D1C5B2] mt-0.5">
                      {v.planName} · {v.durationLabel} · {v.usedDevices}/{v.maxDevices} MACs
                    </div>
                  </div>

                  <div className="text-right shrink-0">
                    <KshCurrency amount={v.valueKsh} size="sm" />
                    <div className="mt-1">
                      {v.status === 'available' ? (
                        <span className="text-[11px] font-mono-tech text-[#4ADE80]">
                          Available
                        </span>
                      ) : (
                        <span className="text-[11px] font-mono-tech text-[#9A8F7E]">
                          Redeemed
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
