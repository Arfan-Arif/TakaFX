import { ExternalLink } from 'lucide-react';
import type { BankRate } from '../types/rates';
import { normalizeDateLabel } from '../utils/formatDate';

interface RatesTableProps {
  banks: BankRate[];
  isLoading: boolean;
}

function formatRate(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return '—';
  return `৳${value.toFixed(2)}`;
}

export function RatesTable({ banks, isLoading }: RatesTableProps) {
  const bestCardRate = banks.reduce<number | null>((min, b) => {
    if (b.cardSettlementRate === null) return min;
    return min === null ? b.cardSettlementRate : Math.min(min, b.cardSettlementRate);
  }, null);

  if (isLoading && banks.length === 0) {
    return (
      <section
        aria-label="Bank USD exchange rates"
        className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl overflow-hidden"
      >
        <div className="divide-y divide-slate-200 dark:divide-slate-800">
          {[0, 1, 2, 3, 4, 5].map((row) => (
            <div
              key={row}
              className="px-6 py-4 grid grid-cols-4 gap-4 items-center animate-pulse"
            >
              <div className="space-y-1.5">
                <div className="h-4 w-28 bg-slate-200 dark:bg-slate-800 rounded" />
                <div className="h-3 w-36 bg-slate-100 dark:bg-slate-800/70 rounded" />
              </div>
              <div className="h-5 w-20 ml-auto bg-slate-200 dark:bg-slate-800 rounded" />
              <div className="h-5 w-32 ml-auto bg-slate-200 dark:bg-slate-800 rounded" />
              <div className="h-4 w-24 ml-auto bg-slate-100 dark:bg-slate-800/70 rounded" />
            </div>
          ))}
        </div>
      </section>
    );
  }

  return (
    <section
      aria-label="Bank USD exchange rates"
      className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl overflow-hidden"
    >
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse min-w-[640px]">
          <thead>
            <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/60 text-xs font-medium text-slate-500 dark:text-slate-400">
              <th scope="col" className="py-3.5 px-6 whitespace-nowrap">
                Bank
              </th>
              <th scope="col" className="py-3.5 px-6 text-right whitespace-nowrap">
                Card Settlement Rate
              </th>
              <th scope="col" className="py-3.5 px-6 text-right whitespace-nowrap">
                Cash Buy / Sell
              </th>
              <th scope="col" className="py-3.5 px-6 text-right whitespace-nowrap">
                Date
              </th>
            </tr>
          </thead>

          <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
            {banks.map((bank) => {
              const hasBankRate =
                bank.cardSettlementRate !== null ||
                bank.cashBuyRate !== null ||
                bank.cashSellRate !== null;
              const isBestCard =
                hasBankRate && bestCardRate !== null && bank.cardSettlementRate === bestCardRate;

              return (
                <tr
                  key={bank.id}
                  className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors duration-150"
                >
                  <td className="py-4 px-6">
                    <div className="flex items-center gap-2">
                      <span className="font-medium text-slate-900 dark:text-slate-100">
                        {bank.name}
                      </span>
                      <a
                        href={bank.officialRateUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={`Open ${bank.name} official exchange rate page`}
                        className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition-colors p-1"
                      >
                        <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                      </a>
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      {bank.fullName}
                    </div>
                  </td>

                  <td className="py-4 px-6 text-right align-middle">
                    <div
                      className={`font-mono text-base font-semibold tabular-nums ${
                        isBestCard
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : hasBankRate
                            ? 'text-slate-900 dark:text-slate-100'
                            : 'text-slate-400 dark:text-slate-500'
                      }`}
                    >
                      {formatRate(bank.cardSettlementRate)}
                    </div>
                    {isBestCard && (
                      <div className="text-xs font-medium text-emerald-700 dark:text-emerald-400 mt-0.5">
                        Lowest rate
                      </div>
                    )}
                  </td>

                  <td className="py-4 px-6 text-right align-middle">
                    <div
                      className={`font-mono text-base font-medium tabular-nums whitespace-nowrap ${
                        hasBankRate
                          ? 'text-slate-900 dark:text-slate-100'
                          : 'text-slate-400 dark:text-slate-500'
                      }`}
                    >
                      {formatRate(bank.cashBuyRate)}{' '}
                      <span className="text-slate-400 font-normal">/</span>{' '}
                      {formatRate(bank.cashSellRate)}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      Buy / Sell
                    </div>
                  </td>

                  <td className="py-4 px-6 text-right align-middle">
                    <div
                      className={`font-mono text-sm tabular-nums whitespace-nowrap ${
                        hasBankRate
                          ? 'text-slate-700 dark:text-slate-300'
                          : 'text-slate-400 dark:text-slate-500'
                      }`}
                    >
                      {hasBankRate ? normalizeDateLabel(bank.effectiveDate) : bank.effectiveDate || 'Not published'}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
