import React from 'react';

interface KshCurrencyProps {
  amount: number;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
  highlightGold?: boolean;
}

/**
 * Financial Metric Formatting per Aura Executive Network System spec:
 * Uses Plus Jakarta Sans with tabular numerals. The currency denomination
 * prefix (KSh) is styled at ~70% font size, matching the baseline of the integer sum.
 */
export const KshCurrency: React.FC<KshCurrencyProps> = ({
  amount,
  size = 'lg',
  className = '',
  highlightGold = false,
}) => {
  const formatted = amount.toLocaleString('en-KE');

  const sizeStyles = {
    sm: {
      prefix: 'text-[11px] font-semibold tracking-[0.04em] mr-1',
      value: 'text-[16px] font-semibold tracking-[-0.01em]',
    },
    md: {
      prefix: 'text-[13px] font-semibold tracking-[0.04em] mr-1',
      value: 'text-[20px] font-semibold tracking-[-0.01em]',
    },
    lg: {
      prefix: 'text-[16px] font-semibold tracking-[0.02em] mr-1.5',
      value: 'text-[28px] font-bold tracking-[-0.02em] leading-[32px]',
    },
    xl: {
      prefix: 'text-[20px] font-semibold tracking-[0.02em] mr-1.5',
      value: 'text-[34px] font-bold tracking-[-0.02em] leading-[40px]',
    },
  }[size];

  return (
    <span
      className={`inline-flex items-baseline font-display tabular-nums ${
        highlightGold ? 'text-[#D5AD55]' : 'text-white'
      } ${className}`}
    >
      <span
        className={`${sizeStyles.prefix} ${
          highlightGold ? 'text-[#D5AD55]/85' : 'text-[#E0E2EC]'
        }`}
      >
        KSh
      </span>
      <span className={sizeStyles.value}>{formatted}</span>
    </span>
  );
};
