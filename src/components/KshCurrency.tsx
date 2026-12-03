export function formatKsh(amount: number) {
  return `KSh ${amount.toLocaleString('en-KE')}`;
}

interface KshCurrencyProps {
  amount: number;
  className?: string;
}

export function KshCurrency({ amount, className = '' }: KshCurrencyProps) {
  return (
    <span className={`font-display tabular-nums ${className}`}>
      {formatKsh(amount)}
    </span>
  );
}
